//! Cartões de vídeo na conversa. Um clique gera uma vez; depois disso, só consultas.
use super::*;
use crate::higgsfield::{self, Fail, Quote, Sent, Stop};
use std::path::{Path, PathBuf};

pub enum VideoEvent {
    /// Opções e espaço da consulta: uma resposta atrasada não serve para outra escolha.
    Priced(Vec<String>, Option<String>, Quote),
    Sent(Result<Sent, Fail>),
    Found(Result<Option<String>, Fail>),
    Finished(Result<PathBuf, Stop>),
}
/// Troca a linha `[[higgsfield:{...}]]` da resposta por um cartão. Devolve se há cartão.
pub(super) fn attach(answer: &mut Message) -> bool {
    #[derive(serde::Deserialize)]
    struct Request { pedido: String, modelo: Option<String> }
    let text = answer.text.trim_end().to_owned();
    let (body, last) = text.rsplit_once('\n').unwrap_or(("", &text));
    let Some(raw) = last.trim().strip_prefix(higgsfield::MARK) else { return false };
    let card = raw.strip_suffix("]]").and_then(|raw| serde_json::from_str::<Request>(raw).ok())
        .and_then(|r| higgsfield::card(&r.pedido, r.modelo.as_deref(), Default::default()).ok());
    let note = if card.is_some() { "Escolha as opções e confira o preço antes de gerar." } else { "Não consegui montar o cartão do vídeo. Escreva a cena com @Vídeo Higgsfield e envie." };
    answer.text = if body.trim().is_empty() || card.is_none() { format!("{}\n{note}", body.trim()).trim().to_owned() } else { body.trim().to_owned() };
    answer.video = card.map(Box::new);
    answer.video.is_some()
}

impl Core {
    fn video(&self, id: &str) -> Option<(Message, VideoCard)> {
        let message = self.store.state().ok()?.messages.into_iter().find(|m| m.id == id)?;
        let card = *message.video.clone()?;
        Some((message, card))
    }
    fn save_video(&self, mut message: Message, card: VideoCard) -> Result<(), String> {
        message.video = Some(Box::new(card));
        self.store.save_message(&message)
    }
    fn video_task(&self, id: &str, work: impl std::future::Future<Output = VideoEvent> + Send + 'static) {
        let (tx, id) = (self.tx.clone(), id.to_owned());
        self.runtime.spawn(async move { let event = work.await; let _ = tx.send(Event::Video(id, event)).await; });
    }
    pub(super) fn create_video(&mut self, conversation: &str, prompt: &str) -> Result<String, String> {
        valid_id(conversation)?;
        self.idle(conversation)?;
        let mut c = self.store.conversation(conversation)?;
        let card = higgsfield::card(prompt, None, Default::default())?;
        let at = now();
        let message = |role: &str, text: &str, created_at: i64, video| Message {
            id: id(), conversation_id: c.id.clone(), role: role.into(), text: text.into(), created_at, run_id: None, media_ids: vec![], speech: None, google_flow: None, video,
        };
        let user = message("user", prompt.trim(), at, None);
        let answer = message("assistant", "Escolha as opções e confira o preço antes de gerar.", at + 1, Some(Box::new(card)));
        if c.draft.trim() == prompt.trim() { c.draft.clear(); }
        if c.title == "Nova conversa" { c.title = prompt.trim().chars().take(60).collect(); }
        c.updated_at = at;
        self.store.transaction(|| { self.store.save_message(&user)?; self.store.save_message(&answer)?; self.store.save_chat(&c) })?;
        self.price_video(&answer.id, None, None)?;
        Ok(c.id)
    }
    /// Consulta o preço. Não gasta créditos. Trocar qualquer opção ou o espaço apaga o preço anterior.
    pub(super) fn price_video(&mut self, id: &str, choice: Option<(String, std::collections::BTreeMap<String, String>)>, space: Option<String>) -> Result<(), String> {
        let (message, old) = self.video(id).ok_or("Cartão de vídeo não encontrado.")?;
        if !["ready", "pricing", "failed", "missing"].contains(&old.status.as_str()) { return Err("Este vídeo já foi pedido.".into()); }
        let (model, options) = choice.unwrap_or((old.model, old.options));
        let mut card = higgsfield::card(&old.prompt, Some(&model), options)?;
        card.past = old.past;
        card.past.extend(old.job);
        if space.as_ref().is_some_and(|s| !old.spaces.iter().any(|known| &known.id == s)) { return Err("Espaço do Higgsfield inválido.".into()); }
        card.space_picked = space.is_some() || old.space_picked;
        card.space = space.or(old.space);
        card.spaces = old.spaces;
        if card.space.is_none() {
            // A última escolha da pessoa vale para os cartões novos, enquanto o espaço existir.
            card.space = self.store.state()?.messages.into_iter().filter(|m| m.video.as_ref().is_some_and(|v| v.space_picked))
                .max_by_key(|m| m.created_at).and_then(|m| m.video?.space);
        }
        card.status = "pricing".into();
        let wanted = card.space.clone();
        let args = higgsfield::args(&card)?;
        self.save_video(message, card)?;
        self.video_task(id, async move {
            let result = match higgsfield::executable() {
                Ok(exe) => higgsfield::quote(&exe, &args, wanted.as_deref()).await,
                Err(text) => Quote { spaces: vec![], space: wanted.clone(), price: Err(Fail { text, needs: Some("install"), unsure: false }) },
            };
            VideoEvent::Priced(args, wanted, result)
        });
        Ok(())
    }
    /// O único caminho que gasta créditos: exige o preço e o espaço que estavam no cartão.
    pub(super) fn generate_video(&mut self, id: &str, agreed: f64, space: &str) -> Result<(), String> {
        let (message, mut card) = self.video(id).ok_or("Cartão de vídeo não encontrado.")?;
        if card.status != "ready" { return Err("Este vídeo já foi pedido.".into()); }
        if card.cost != Some(agreed) { return Err("O preço mudou. Confira o valor e clique de novo.".into()); }
        if card.space.as_deref() != Some(space) || !card.spaces.iter().any(|s| s.id == space) { return Err("O espaço mudou. Confira qual vai pagar e clique de novo.".into()); }
        let space = space.to_owned();
        let args = higgsfield::args(&card)?;
        // Gravado antes do envio: se o IAMaster fechar agora, o pedido fica em dúvida e não se repete.
        card.status = "sending".into();
        card.error = None;
        self.save_video(message, card)?;
        self.video_task(id, async move {
            VideoEvent::Sent(match higgsfield::executable() {
                Ok(exe) => higgsfield::create(&exe, &args, &space, agreed).await,
                Err(text) => Err(Fail { text, needs: Some("install"), unsure: false }),
            })
        });
        Ok(())
    }
    /// Só consulta: procura um pedido em dúvida ou volta a acompanhar um que já existe.
    pub(super) fn check_video(&mut self, id: &str) -> Result<(), String> {
        let (message, mut card) = self.video(id).ok_or("Cartão de vídeo não encontrado.")?;
        match card.status.as_str() {
            "generating" if card.error.is_some() => { card.error = None; self.save_video(message, card)?; self.watch_video(id); }
            "uncertain" => {
                card.status = "checking".into();
                card.error = None;
                let (prompt, space) = (card.prompt.clone(), card.space.clone());
                let known: Vec<String> = self.store.state()?.messages.into_iter().filter_map(|m| m.video).flat_map(|v| v.past.into_iter().chain(v.job)).collect();
                self.save_video(message, card)?;
                self.video_task(id, async move {
                    VideoEvent::Found(match higgsfield::executable() {
                        Ok(exe) => higgsfield::find(&exe, &prompt, &known, space.as_deref()).await,
                        Err(text) => Err(Fail { text, needs: Some("install"), unsure: true }),
                    })
                });
            }
            _ => return Err("Não há pedido para conferir.".into()),
        }
        Ok(())
    }
    fn watch_video(&self, id: &str) {
        let Some((job, space)) = self.video(id).and_then(|(_, card)| Some((card.job?, card.space))) else { return };
        let folder = self.videos.join("Higgsfield");
        self.video_task(id, async move {
            VideoEvent::Finished(match higgsfield::executable() {
                Ok(exe) => higgsfield::finish(&exe, &job, &folder, space.as_deref()).await,
                Err(text) => Err(Stop::Later(text)),
            })
        });
    }
    /// Conversa apagada ou resposta atrasada não é falha do núcleo.
    pub(super) fn video_event(&mut self, id: &str, event: VideoEvent) -> Result<(), String> {
        let Some((message, mut card)) = self.video(id) else { return Ok(()) };
        let mut watch = false;
        let fail = |card: &mut VideoCard, f: Fail| { card.error = Some(f.text); card.needs = f.needs.map(str::to_owned); };
        match (card.status.as_str(), event) {
            ("pricing", VideoEvent::Priced(args, wanted, quote)) if higgsfield::args(&card).as_ref() == Ok(&args) && wanted == card.space => {
                card.status = "ready".into();
                if quote.space.is_none() { card.space_picked = false; }
                card.space = quote.space;
                card.spaces = quote.spaces;
                match quote.price { Ok(cost) => card.cost = Some(cost), Err(f) => fail(&mut card, f) }
            }
            ("sending", VideoEvent::Sent(result)) => match result {
                Ok(Sent::Jobs(jobs)) => {
                    if jobs.len() > 1 { card.note = Some(format!("O Higgsfield criou {} vídeos. Aqui aparece o primeiro; os outros estão na sua conta.", jobs.len())); }
                    card.past.extend(jobs.iter().skip(1).cloned());
                    card.job = jobs.into_iter().next();
                    card.status = "generating".into();
                    watch = true;
                }
                Ok(Sent::PriceChanged(cost)) => {
                    card.status = "ready".into();
                    card.cost = Some(cost);
                    card.error = Some("O preço mudou e nada foi gerado. Confira o novo valor.".into());
                }
                Err(f) => {
                    card.status = if f.unsure { "uncertain" } else { "ready" }.into();
                    card.cost = None;
                    fail(&mut card, f);
                }
            },
            ("checking", VideoEvent::Found(result)) => match result {
                Ok(Some(job)) => { card.job = Some(job); card.status = "generating".into(); watch = true; }
                Ok(None) => { card.status = "missing".into(); }
                Err(f) => { card.status = "uncertain".into(); fail(&mut card, f); }
            },
            ("generating", VideoEvent::Finished(result)) => match result {
                Ok(file) => { card.status = "completed".into(); card.file = Some(file.to_string_lossy().into_owned()); }
                Err(Stop::Failed(text)) => { card.status = "failed".into(); card.error = Some(text); }
                Err(Stop::Later(text)) => card.error = Some(text),
            },
            _ => return Ok(()),
        }
        self.save_video(message, card)?;
        if watch { self.watch_video(id); }
        Ok(())
    }
    /// Ao abrir: retoma pelo número do pedido. O que estava sendo enviado fica em dúvida.
    pub(super) fn resume_videos(&mut self) -> Result<(), String> {
        for message in self.store.state()?.messages {
            let Some(mut card) = message.video.clone().map(|v| *v) else { continue };
            match card.status.as_str() {
                "pricing" => card.status = "ready".into(),
                "sending" | "checking" => card.status = "uncertain".into(),
                "generating" => card.error = None,
                _ => continue,
            }
            let (id, watch) = (message.id.clone(), card.status == "generating");
            self.save_video(message, card)?;
            if watch { self.watch_video(&id); }
        }
        Ok(())
    }
    /// Só o arquivo que o próprio núcleo anotou no cartão.
    pub(super) fn video_file(&self, id: &str) -> Result<PathBuf, String> {
        self.video(id).and_then(|(_, card)| card.file).map(PathBuf::from).filter(|p| Path::is_absolute(p)).ok_or("Vídeo não encontrado nesta conversa.".into())
    }
}
