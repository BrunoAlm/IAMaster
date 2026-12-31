//! Cliente oficial do Higgsfield. Só `generate create` gasta créditos, e nada aqui o repete.
use crate::model::{VideoCard, VideoSpace};
use serde::Deserialize;
use serde_json::Value;
/// Linha com que a IA propõe um vídeo.
pub const MARK: &str = "[[higgsfield:";
use std::{collections::BTreeMap, path::{Path, PathBuf}, process::Stdio, sync::OnceLock, time::Duration};

const MAX_VIDEO: u64 = 2 * 1024 * 1024 * 1024;
const SECONDS: fn(u64) -> Duration = Duration::from_secs;

/// Modelos e opções aceitos, os mesmos que a tela mostra. O primeiro valor é o padrão; valor vazio omite a opção.
#[derive(Deserialize)]
struct Model { id: String, name: String, fixed: BTreeMap<String, String>, options: Vec<Choice> }
#[derive(Deserialize)]
struct Choice { flag: String, values: Vec<(String, String)> }
fn models() -> &'static [Model] {
    static MODELS: OnceLock<Vec<Model>> = OnceLock::new();
    MODELS.get_or_init(|| serde_json::from_str(include_str!("../../src/shared/video-models.json")).expect("video-models.json"))
}
pub fn catalog() -> String {
    models().iter().map(|m| format!("{} ({})", m.id, m.name)).collect::<Vec<_>>().join(", ")
}
/// O cliente corta o texto na primeira linha em branco e lê arquivo quando o valor começa com `@`.
pub fn one_line(prompt: &str) -> String {
    prompt.split_whitespace().collect::<Vec<_>>().join(" ").trim_start_matches(['@', '-', ' ']).to_owned()
}
pub fn card(prompt: &str, model: Option<&str>, options: BTreeMap<String, String>) -> Result<VideoCard, String> {
    let prompt = one_line(prompt);
    if prompt.is_empty() { return Err("Descreva a cena do vídeo.".into()); }
    if prompt.chars().count() > 4000 { return Err("Resuma a cena em até 4.000 caracteres.".into()); }
    let model = match model { Some(id) => models().iter().find(|m| m.id == id).ok_or("Modelo de vídeo inválido.")?, None => &models()[0] };
    let mut chosen = BTreeMap::new();
    for o in &model.options {
        let value = options.get(&o.flag).unwrap_or(&o.values[0].0);
        if !o.values.iter().any(|(v, _)| v == value) { return Err("Opção de vídeo inválida.".into()); }
        chosen.insert(o.flag.clone(), value.clone());
    }
    if options.keys().any(|k| !chosen.contains_key(k)) { return Err("Opção de vídeo inválida.".into()); }
    Ok(VideoCard { prompt, model: model.id.clone(), options: chosen, status: "ready".into(), ..Default::default() })
}
/// Argumentos comuns a `cost` e `create`: o preço só vale para exatamente esta lista.
pub fn args(card: &VideoCard) -> Result<Vec<String>, String> {
    let checked = self::card(&card.prompt, Some(&card.model), card.options.clone())?;
    let fixed = &models().iter().find(|m| m.id == checked.model).ok_or("Modelo de vídeo inválido.")?.fixed;
    let mut list = vec![checked.model, "--prompt".into(), checked.prompt];
    for (flag, value) in fixed.iter().chain(&checked.options).filter(|(_, v)| !v.is_empty()) {
        list.extend([format!("--{flag}"), value.clone()]);
    }
    Ok(list)
}

pub fn executable() -> Result<PathBuf, String> {
    if cfg!(test) { return Err("Testes não usam a conta real.".into()); }
    if let Some(path) = std::env::var_os("IAMASTER_HIGGSFIELD_BIN").map(PathBuf::from) {
        return if path.is_absolute() && path.is_file() && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")) { Ok(path) }
            else { Err("IAMASTER_HIGGSFIELD_BIN precisa apontar para o executável oficial (.exe).".into()) };
    }
    // O npm instala um atalho .cmd, que estraga aspas. O `hf` do PATH costuma ser de outro programa.
    let npm = std::env::var_os("APPDATA").map(|p| PathBuf::from(p).join("npm"));
    let path = std::env::var_os("PATH").unwrap_or_default();
    npm.into_iter().chain(std::env::split_paths(&path))
        .map(|p| p.join("node_modules/@higgsfield/cli/vendor/hf.exe")).find(|p| p.is_file())
        .ok_or_else(|| "O programa oficial do Higgsfield não está instalado neste PC.".into())
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fail {
    pub text: String,
    pub needs: Option<&'static str>,
    /// O pedido pode ter chegado ao servidor.
    pub unsure: bool,
}
impl Fail {
    fn new(text: impl Into<String>, unsure: bool) -> Self { Self { text: text.into(), needs: None, unsure } }
}
/// Só mensagens que garantem a recusa contam como "não enviado". O resto fica em dúvida.
fn refused(output: &str) -> Fail {
    let low = output.to_lowercase();
    let has = |list: &[&str]| list.iter().any(|t| low.contains(t));
    if has(&["not authenticated", "session expired", "http 401"]) {
        return Fail { text: "Entre na sua conta do Higgsfield para continuar.".into(), needs: Some("login"), unsure: false };
    }
    if has(&["http 402", "insufficient credit", "not enough credit"]) {
        return Fail::new("Sua conta não tem créditos ou plano para este vídeo.", false);
    }
    // O IAMaster sempre informa o espaço: esta resposta indica um programa que ignora a variável.
    if has(&["no workspace selected"]) {
        return Fail::new("O programa do Higgsfield não aceitou o espaço escolhido e nada foi gerado. Atualize-o com npm install -g @higgsfield/cli.", false);
    }
    let detail: String = output.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(240).collect();
    let sure = has(&["unknown model", "unknown params", "unknown flag", "http 400", "http 403", "http 404", "http 422", "http 429"]);
    Fail::new(if detail.is_empty() { "O Higgsfield não respondeu.".into() } else { format!("Resposta do Higgsfield: {detail}") }, !sure)
}
/// `space` define quem paga só nesta execução. A seleção do programa não é alterada.
async fn run(exe: &Path, args: &[&str], space: Option<&str>, limit: Duration) -> Result<String, Fail> {
    let mut command = tokio::process::Command::new(exe);
    // Com a entrada aberta, o cliente pode esperar para sempre.
    command.args(args).kill_on_drop(true).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(space) = space { command.env("HIGGSFIELD_WORKSPACE_ID", space); }
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let child = crate::providers::supervisor::spawn(command).map_err(|_| Fail::new("Não foi possível abrir o programa do Higgsfield.", false))?;
    let out = tokio::time::timeout(limit, child.wait_with_output()).await
        .map_err(|_| Fail::new("O Higgsfield demorou demais para responder.", true))?
        .map_err(|_| Fail::new("O programa do Higgsfield parou de responder.", true))?;
    let text = |b: &[u8]| String::from_utf8_lossy(b).trim().to_owned();
    if out.status.success() { Ok(text(&out.stdout)) } else { Err(refused(&format!("{} {}", text(&out.stderr), text(&out.stdout)))) }
}
async fn json(exe: &Path, args: &[&str], space: Option<&str>, limit: Duration) -> Result<Value, Fail> {
    serde_json::from_str(&run(exe, args, space, limit).await?).map_err(|_| Fail::new("Não entendi a resposta do Higgsfield.", true))
}
fn generate<'a>(verb: &'a str, args: &'a [String]) -> Vec<&'a str> {
    ["generate", verb].into_iter().chain(args.iter().map(String::as_str)).chain(["--json"]).collect()
}

/// O formato do preço não é documentado. Aceita só valores que não se contradizem.
fn price(v: &Value) -> Option<f64> {
    fn collect(v: &Value, named: bool, found: &mut Vec<f64>) {
        match v {
            Value::Object(map) => for (k, v) in map {
                collect(v, matches!(k.as_str(), "cost" | "credits" | "credit_cost" | "credits_cost" | "cost_credits" | "total" | "total_cost" | "total_credits" | "estimated_credits" | "estimated_cost" | "price"), found);
            },
            Value::Array(list) => list.iter().for_each(|v| collect(v, named, found)),
            _ if named => found.extend(v.as_f64().or_else(|| v.as_str()?.trim().parse().ok())),
            _ => {}
        }
    }
    let mut found = vec![];
    collect(v, v.is_number(), &mut found);
    let first = *found.first()?;
    (first.is_finite() && first >= 0.0 && found.iter().all(|n| *n == first)).then_some(first)
}
pub async fn cost(exe: &Path, args: &[String], space: &str) -> Result<f64, Fail> {
    let reply = json(exe, &generate("cost", args), Some(space), SECONDS(60)).await?;
    price(&reply).ok_or_else(|| Fail::new("Não consegui ler o preço. Por segurança, a geração fica bloqueada.", false))
}

fn safe_id(id: &str) -> Option<String> {
    (!id.is_empty() && id.len() <= 100 && !id.starts_with('-') && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))).then(|| id.to_owned())
}
fn job_id(v: &Value) -> Option<String> { safe_id(v.as_str().or_else(|| v["id"].as_str()).or_else(|| v["job_id"].as_str())?) }
/// A resposta pode vir como lista, objeto único ou lista dentro de um campo.
fn items(v: &Value) -> Vec<&Value> {
    match v {
        Value::Array(list) => list.iter().collect(),
        _ => ["ids", "job_ids", "jobs", "items", "data", "workspaces"].iter().find_map(|k| v[*k].as_array()).map_or_else(|| vec![v], |l| l.iter().collect()),
    }
}
/// Um item ilegível invalida a lista: escondê-lo poderia fazer parecer que só existe um espaço.
fn read_spaces(v: &Value) -> Option<Vec<VideoSpace>> {
    items(v).into_iter().map(|w| {
        let text = |keys: &[&str]| keys.iter().find_map(|k| w[*k].as_str()).map(|s| one_line(s).chars().take(80).collect::<String>()).filter(|s| !s.is_empty());
        let number = |v: &Value| v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|n: &f64| n.is_finite());
        Some(VideoSpace {
            id: safe_id(w["id"].as_str().or_else(|| w["workspace_id"].as_str())?)?,
            name: text(&["name", "title"]), plan: text(&["plan_type", "plan", "plan_name"]),
            credits: ["credits", "credit_balance", "balance"].iter().find_map(|k| number(&w[*k])),
            selected: w["is_selected"].as_bool().or_else(|| w["selected"].as_bool()).unwrap_or(false),
        })
    }).collect()
}
/// Espaços da conta. É também o que revela a falta de login: sem espaço, o programa reclama dele primeiro.
async fn spaces(exe: &Path) -> Result<Vec<VideoSpace>, Fail> {
    let list = match run(exe, &["workspace", "list", "--json"], None, SECONDS(60)).await {
        // Sem login, a lista falha como se fosse rede e só a dica cita o login.
        Err(f) if f.text.to_lowercase().contains("auth login") => return Err(Fail { text: "Entre na sua conta do Higgsfield para continuar. Se já entrou, confira a internet.".into(), needs: Some("login"), unsure: false }),
        other => other?,
    };
    serde_json::from_str(&list).ok().as_ref().and_then(read_spaces)
        .ok_or_else(|| Fail::new("Não entendi a lista de espaços do Higgsfield. Por segurança, a geração fica bloqueada.", false))
}
#[derive(Debug, PartialEq)]
pub struct Quote { pub spaces: Vec<VideoSpace>, pub space: Option<String>, pub price: Result<f64, Fail> }
/// Confere o espaço e consulta o preço nele. Com mais de um espaço, quem escolhe é a pessoa.
pub async fn quote(exe: &Path, args: &[String], wanted: Option<&str>) -> Quote {
    let ask = |text: &str| Err(Fail { text: text.into(), needs: Some("space"), unsure: false });
    let spaces = match spaces(exe).await { Ok(list) => list, Err(f) => return Quote { spaces: vec![], space: wanted.map(str::to_owned), price: Err(f) } };
    let space = match (wanted, spaces.as_slice()) {
        (Some(id), list) => list.iter().find(|s| s.id == id),
        (None, [only]) => Some(only),
        _ => None,
    }.map(|s| s.id.clone());
    let price = match &space {
        Some(id) => cost(exe, args, id).await,
        None if spaces.is_empty() => Err(Fail::new("Sua conta do Higgsfield não mostrou nenhum espaço de trabalho.", false)),
        None if wanted.is_some() => ask("O espaço escolhido não aparece mais na sua conta. Escolha outro."),
        None => ask("Escolha o espaço que vai pagar este vídeo."),
    };
    Quote { spaces, space, price }
}

#[derive(Debug, PartialEq)]
pub enum Sent { Jobs(Vec<String>), PriceChanged(f64) }
/// Confere o preço de novo e envia uma única vez.
pub async fn create(exe: &Path, args: &[String], space: &str, agreed: f64) -> Result<Sent, Fail> {
    let now = cost(exe, args, space).await.map_err(|f| Fail { unsure: false, ..f })?;
    if now != agreed { return Ok(Sent::PriceChanged(now)); }
    let reply = json(exe, &generate("create", args), Some(space), SECONDS(180)).await?;
    let jobs: Vec<_> = items(&reply).into_iter().filter_map(job_id).collect();
    if jobs.is_empty() { Err(Fail::new("O Higgsfield respondeu sem o número do pedido.", true)) } else { Ok(Sent::Jobs(jobs)) }
}
/// Procura na conta um pedido cuja resposta se perdeu. Não gera nada.
pub async fn find(exe: &Path, prompt: &str, known: &[String], space: Option<&str>) -> Result<Option<String>, Fail> {
    let list = json(exe, &["generate", "list", "--json", "--video", "--size", "100"], space, SECONDS(60)).await?;
    if !list.is_array() && items(&list) == [&list] { return Err(Fail::new("Não entendi a lista de pedidos do Higgsfield.", true)); }
    Ok(items(&list).into_iter().filter(|j| j["params"]["prompt"].as_str().is_some_and(|p| one_line(p) == prompt))
        .filter_map(job_id).find(|id| !known.contains(id)))
}

#[derive(Debug, PartialEq)]
pub enum Stop { Failed(String), Later(String) }
/// Espera, consulta o resultado e baixa. Pode ser chamado de novo sem custo.
pub async fn finish(exe: &Path, job: &str, folder: &Path, space: Option<&str>) -> Result<PathBuf, Stop> {
    let later = |f: Fail| Stop::Later(f.text);
    let _ = run(exe, &["generate", "wait", job, "--json", "--wait-timeout", "30m", "--wait-interval", "5s"], space, SECONDS(31 * 60)).await;
    let reply = json(exe, &["generate", "get", job, "--json"], space, SECONDS(60)).await.map_err(later)?;
    let found = items(&reply).into_iter().find(|v| job_id(v).as_deref() == Some(job)).ok_or_else(|| Stop::Later("O Higgsfield não mostrou este pedido.".into()))?;
    let status = found["status"].as_str().unwrap_or_default().to_lowercase();
    if ["failed", "error", "canceled", "cancelled", "nsfw", "rejected"].contains(&status.as_str()) {
        return Err(Stop::Failed(format!("O Higgsfield não concluiu este vídeo ({status}). Confira na sua conta se os créditos voltaram.")));
    }
    if status != "completed" { return Err(Stop::Later("O vídeo ainda está sendo gerado no Higgsfield.".into())); }
    let url = found["result_url"].as_str().ok_or_else(|| Stop::Later("O vídeo ficou pronto, mas o Higgsfield não enviou o endereço dele.".into()))?;
    download(url, folder, job, true).await.map_err(Stop::Later)
}
async fn download(url: &str, folder: &Path, job: &str, https: bool) -> Result<PathBuf, String> {
    use futures_util::StreamExt;
    use tokio::io::AsyncWriteExt;
    let broken = |_| "O vídeo ficou pronto, mas o download não terminou.".to_string();
    let disk = |_| "Não foi possível salvar o vídeo neste PC. Confira o espaço em disco.".to_string();
    let client = reqwest::Client::builder().https_only(https).connect_timeout(SECONDS(20)).read_timeout(SECONDS(60)).build().map_err(broken)?;
    let reply = client.get(url).send().await.and_then(|r| r.error_for_status()).map_err(broken)?;
    let kind = reply.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or_default().to_lowercase();
    if kind.starts_with("text/") || kind.contains("json") { return Err("O Higgsfield enviou uma página no lugar do vídeo.".into()); }
    let total = reply.content_length();
    if total.is_some_and(|n| n > MAX_VIDEO) { return Err("O vídeo é grande demais para baixar.".into()); }
    tokio::fs::create_dir_all(folder).await.map_err(disk)?;
    let ext = if kind.contains("webm") { "webm" } else { "mp4" };
    let (partial, done) = (folder.join(format!("{job}.part")), folder.join(format!("{job}.{ext}")));
    let mut file = tokio::fs::File::create(&partial).await.map_err(disk)?;
    let (mut stream, mut size) = (reply.bytes_stream(), 0u64);
    let result = async {
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(broken)?;
            size += chunk.len() as u64;
            if size > MAX_VIDEO { return Err("O vídeo é grande demais para baixar.".to_string()); }
            file.write_all(&chunk).await.map_err(disk)?;
        }
        if size == 0 || total.is_some_and(|n| n != size) { return Err("O vídeo ficou pronto, mas o download veio incompleto.".into()); }
        file.sync_all().await.map_err(disk)
    }.await;
    drop(file);
    if let Err(e) = result { let _ = tokio::fs::remove_file(&partial).await; return Err(e); }
    tokio::fs::rename(&partial, &done).await.map_err(disk)?;
    Ok(done)
}
/// Abre o login oficial no navegador. A senha nunca passa pelo IAMaster.
pub async fn login() -> Result<(), String> {
    run(&executable()?, &["auth", "login"], None, SECONDS(600)).await.map(drop).map_err(|_| "O login não foi concluído. Tente de novo.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_known_models_and_options_reach_the_client() {
        let c = card("  @praia\n\nao \"pôr do sol\"  ", None, BTreeMap::new()).unwrap();
        assert_eq!(args(&c).unwrap(), ["kling3_0", "--prompt", "praia ao \"pôr do sol\"", "--aspect_ratio", "16:9", "--duration", "5", "--mode", "std", "--sound", "on"]);
        let c = card("x", Some("seedance_2_5"), [("draft".into(), "".into())].into()).unwrap();
        assert_eq!(args(&c).unwrap(), ["seedance_2_5", "--prompt", "x", "--mode", "t2v", "--aspect_ratio", "16:9", "--duration", "5", "--resolution", "720p"]);
        assert!(card("x", Some("outro"), BTreeMap::new()).is_err());
        assert!(card("x", None, [("duration".into(), "500".into())].into()).is_err());
        assert!(card("x", None, [("wait".into(), "1".into())].into()).is_err());
        assert!(card(" \n ", None, BTreeMap::new()).is_err());
        let mut tampered = c; tampered.options.insert("image".into(), "C:\\a.png".into());
        assert!(args(&tampered).is_err());
    }
    #[test]
    fn unreadable_or_conflicting_price_blocks() {
        for (v, expected) in [(json!({"cost": 7.5}), Some(7.5)), (json!({"data": {"credits": "15"}}), Some(15.0)), (json!([{"total": 8}]), Some(8.0)), (json!(3), Some(3.0)),
            (json!({"cost": 7.5, "credits": 270}), None), (json!({"message": "ok"}), None), (json!({"cost": -1}), None), (json!({"duration": 5}), None)] {
            assert_eq!(price(&v), expected, "{v}");
        }
    }
    #[test]
    fn only_a_clear_refusal_counts_as_not_sent() {
        for t in ["Error: Session expired", "Higgsfield API error (HTTP 402)", "Error: Unknown params: x", "Higgsfield API error (HTTP 422)"] { assert!(!refused(t).unsure, "{t}"); }
        for t in ["Higgsfield API error (HTTP 503)", "request failed (no response received)", ""] { assert!(refused(t).unsure, "{t}"); }
        assert_eq!(refused("Not authenticated").needs, Some("login"));
    }
    /// `examples/fake_higgsfield.rs`, compilado por `cargo test`. Nunca a conta real.
    fn fake() -> PathBuf {
        // A pasta dos testes muda conforme a versão do Cargo.
        std::env::current_exe().unwrap().ancestors().map(|p| p.join("examples").join("fake_higgsfield.exe")).find(|p| p.is_file()).expect("Compile antes: cargo build --example fake_higgsfield")
    }
    fn list(prompt: &str) -> Vec<String> { args(&card(prompt, None, BTreeMap::new()).unwrap()).unwrap() }

    #[cfg(windows)]
    #[tokio::test]
    async fn client_answers_are_handled_without_a_second_create() {
        let exe = fake();
        assert_eq!(cost(&exe, &list("ok \"aspas\" ação"), "ws-1").await, Ok(7.5));
        assert_eq!(create(&exe, &list("ok"), "ws-1", 7.5).await, Ok(Sent::Jobs(vec!["job-1".into()])));
        assert_eq!(create(&exe, &list("ok"), "ws-1", 5.0).await, Ok(Sent::PriceChanged(7.5)));
        assert_eq!(create(&exe, &list("sessao"), "ws-1", 7.5).await.unwrap_err().needs, Some("login"));
        assert!(!create(&exe, &list("credito"), "ws-1", 7.5).await.unwrap_err().unsure);
        assert!(create(&exe, &list("queda"), "ws-1", 7.5).await.unwrap_err().unsure);
        assert!(create(&exe, &list("quebrada"), "ws-1", 7.5).await.unwrap_err().unsure);
        assert!(run(&exe, &["generate", "create", "kling3_0", "--prompt", "lenta"], Some("ws-1"), Duration::from_millis(300)).await.unwrap_err().unsure);
        assert_eq!(find(&exe, "queda", &[], Some("ws-1")).await, Ok(Some("job-achado".into())));
        assert_eq!(find(&exe, "queda", &["job-achado".into()], Some("ws-1")).await, Ok(None));
        let folder = tempfile::tempdir().unwrap();
        assert!(matches!(finish(&exe, "job-falhou", folder.path(), Some("ws-1")).await, Err(Stop::Failed(_))));
        assert!(matches!(finish(&exe, "job-andando", folder.path(), Some("ws-1")).await, Err(Stop::Later(_))));
        // O endereço falso é http: o download recusa.
        assert!(matches!(finish(&exe, "job-1", folder.path(), Some("ws-1")).await, Err(Stop::Later(_))));
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 0);
    }
    #[cfg(windows)]
    #[tokio::test]
    async fn the_person_chooses_who_pays() {
        let folder = tempfile::tempdir().unwrap();
        let exe = folder.path().join("hf.exe");
        std::fs::copy(fake(), &exe).unwrap();
        let account = |text: &str| std::fs::write(folder.path().join("spaces.json"), text).unwrap();
        let args = list("ok");
        // Sem login atrás do erro de espaço.
        account("login");
        assert_eq!(quote(&exe, &args, None).await.price.unwrap_err().needs, Some("login"));
        assert_eq!(quote(&exe, &args, Some("ws-1")).await.space.as_deref(), Some("ws-1"));
        account(r#"[{"id":"ws-1","name":null,"plan_type":"starter","credits":280,"is_selected":false,"user_role":"owner"}]"#);
        let one = quote(&exe, &args, None).await;
        assert_eq!((one.space.as_deref(), &one.price), (Some("ws-1"), &Ok(7.5)));
        assert_eq!(one.spaces, [VideoSpace { id: "ws-1".into(), name: None, plan: Some("starter".into()), credits: Some(280.0), selected: false }]);
        // Vários: nem o selecionado no programa é usado sem escolha.
        account(r#"{"workspaces":[{"id":"ws-1","name":"Meu"},{"id":"ws-2","name":"Time","is_selected":true}]}"#);
        let many = quote(&exe, &args, None).await;
        assert!(many.space.is_none() && many.spaces[1].selected && many.price.unwrap_err().needs == Some("space"));
        assert_eq!(quote(&exe, &args, Some("ws-2")).await.price, Ok(7.5));
        // Sumiu: não troca sozinho, mesmo restando um só.
        account(r#"[{"id":"ws-1"}]"#);
        let gone = quote(&exe, &args, Some("ws-2")).await;
        assert!(gone.space.is_none() && gone.price.unwrap_err().needs == Some("space"));
        assert!(!create(&exe, &args, "ws-2", 7.5).await.unwrap_err().unsure);
        for odd in ["[]", "{}", r#"[{"id":"ws-1"},{"nome":"sem id"}]"#, r#"[{"id":"--x"}]"#, "oi"] {
            account(odd);
            let q = quote(&exe, &args, None).await;
            assert!(q.space.is_none() && q.price.is_err(), "{odd}");
        }
    }
    #[tokio::test]
    async fn incomplete_download_leaves_no_video() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/v", server.local_addr().unwrap());
        tokio::spawn(async move {
            for (kind, size, body) in [("video/mp4", 5, "video"), ("video/mp4", 9, "video"), ("text/html", 5, "erro!")] {
                let (mut socket, _) = server.accept().await.unwrap();
                let _ = socket.read(&mut [0; 2048]).await;
                let _ = socket.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {size}\r\nConnection: close\r\n\r\n{body}").as_bytes()).await;
            }
        });
        let folder = tempfile::tempdir().unwrap();
        let file = download(&url, folder.path(), "job-1", false).await.unwrap();
        assert_eq!(std::fs::read(&file).unwrap(), b"video");
        assert!(download(&url, folder.path(), "job-2", false).await.is_err());
        assert!(download(&url, folder.path(), "job-3", false).await.is_err());
        assert!(download(&url, folder.path(), "job-4", true).await.is_err());
        assert_eq!(std::fs::read_dir(folder.path()).unwrap().count(), 1);
    }
}
