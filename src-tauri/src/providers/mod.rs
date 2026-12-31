pub(crate) mod ollama;
mod claude;
mod codex;
mod comfyui;
pub mod process;
pub(crate) mod supervisor;
mod tools;

use crate::model::*;
use serde_json::Value;
use std::{path::PathBuf, sync::Arc};
use tokio::sync::{mpsc, Mutex};
use tokio_util::sync::CancellationToken;

pub const USAGE_LIMIT: &str = "Cota de uso esgotada. Progresso preservado.";
pub struct Snapshot {
    pub connected: bool,
    pub identity: Option<String>,
    pub plan: Option<String>,
    pub models: Vec<Model>,
    pub quotas: Vec<Quota>,
}
pub enum Update {
    #[cfg(test)]
    SearchObserved,
    Session(String),
    Model(String),
    Text(String),
    Quotas(Vec<Quota>),
    ImageProgress,
    Generated(Vec<u8>),
    ImageError(String),
}
/// `Context` descreve o PC e as ferramentas do IAMaster; só vai a modelos que podem usá-las.
pub enum TurnPart { Text(String), Context(String), Image { path: PathBuf, mime: String } }
/// Nenhuma mensagem foi enviada ao modelo quando este erro aparece.
pub const CHROME_OFF: &str = "O Chrome não respondeu, e nada foi enviado. Abra o Chrome e use na extensão do Claude a mesma conta claude.ai desta conta do IAMaster. Ou desligue o Vídeo pelo Flow no menu da conversa.";
pub struct Turn {
    /// Liga o Claude in Chrome neste turno.
    pub chrome: bool,
    pub model: String,
    pub parts: Vec<TurnPart>,
    pub local_history: Vec<Message>,
    pub generate_image: bool,
    /// Preferências do ComfyUI; presentes apenas na geração local.
    pub image: Option<ImageSettings>,
    pub web: bool,
    pub binding: Option<Binding>,
    pub updates: mpsc::Sender<Update>,
    pub cancel: CancellationToken,
}
impl Turn {
    pub async fn emit(&self, event: Update) -> Result<(), String> {
        tokio::select! {
            biased;
            _ = self.cancel.cancelled() => Err("Resposta cancelada.".into()),
            r = self.updates.send(event) => r.map_err(|_| "Aplicativo encerrando.".into())
        }
    }
    pub async fn report_model(&self, model: &str) -> Result<(), String> {
        self.emit(Update::Model(model.to_string())).await?;
        if model != self.model {
            return Err(
                "O cliente reportou um modelo diferente do fixado. Execução interrompida.".into(),
            );
        }
        Ok(())
    }
}
pub struct Client {
    pub provider: Provider,
    pub profile: PathBuf,
    pub codex: Mutex<Option<process::Rpc>>,
    pub login: Mutex<Option<tokio::process::Child>>,
}
impl Client {
    pub fn new(provider: Provider, profile: PathBuf) -> Arc<Self> {
        Arc::new(Self {
            provider,
            profile,
            codex: Mutex::new(None),
            login: Mutex::new(None),
        })
    }
    pub async fn refresh(&self, port: Option<u16>) -> Result<Snapshot, String> {
        match self.provider {
            Provider::Ollama => ollama::refresh().await,
            Provider::Comfyui => comfyui::refresh(port).await,
            Provider::Codex => self.codex_refresh().await,
            Provider::Claude => self.claude_refresh().await,
        }
    }
    pub async fn login(&self) -> Result<Option<String>, String> {
        match self.provider {
            Provider::Ollama => Err("O Ollama não exige login.".into()),
            Provider::Comfyui => Err("O ComfyUI não exige login.".into()),
            Provider::Codex => self.codex_login().await.map(Some),
            Provider::Claude => self.claude_login().await.map(|_| None),
        }
    }
    pub async fn cancel_login(&self) {
        if let Some(mut child) = self.login.lock().await.take() {
            let _ = child.kill().await;
        }
        if let Some(mut rpc) = self.codex.lock().await.take() {
            rpc.stop().await;
        }
    }
    pub async fn finish_login(&self) {
        if let Some(mut child) = self.login.lock().await.take() {
            let _ = child.kill().await;
        }
    }
    pub async fn logout(&self) -> Result<(), String> {
        match self.provider {
            Provider::Ollama | Provider::Comfyui => Ok(()),
            Provider::Codex => self.codex_logout().await,
            Provider::Claude => {
                let (ok, _) =
                    process::capture(&self.provider, &self.profile, &["auth", "logout"]).await?;
                if ok {
                    Ok(())
                } else {
                    Err("Claude não confirmou o logout.".into())
                }
            }
        }
    }
    pub async fn turn(&self, turn: Turn) -> Result<(), String> {
        match self.provider {
            Provider::Ollama => ollama::chat(turn).await,
            Provider::Comfyui => comfyui::generate(turn).await,
            Provider::Codex => self.codex_turn(turn).await,
            Provider::Claude => self.claude_turn(turn).await,
        }
    }
}
/// Registro de ferramenta na conversa. O bloco cercado não é narrado pela voz.
fn tool_note(name: &str, detail: &str) -> String {
    let mut detail: String = detail.replace("```", "'''").chars().take(400).collect();
    if detail.chars().count() == 400 { detail.push('…'); }
    format!("\n```ferramenta\n{name}: {detail}\n```\n")
}
fn string(v: &Value) -> Option<String> {
    v.as_str().map(str::to_owned)
}
