use super::*;
use super::{tool_note, tools};
use serde_json::json;
use std::time::Duration;

const BASE: &str = "http://127.0.0.1:11434/api";
const OFFLINE: &str = "Instale ou abra o Ollama e atualize a conexão (porta 11434).";

fn client(seconds: u64) -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(seconds))
        .build()
        .map_err(|_| OFFLINE.into())
}
pub const CLOSED: &str = "Ollama fechado. O IAMaster abre quando você usar um modelo local.";
/// Aplicativo do Ollama no local de instalação padrão. `ollama serve` ignoraria a pasta definida nele.
fn app() -> Option<PathBuf> {
    let path = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Programs/Ollama/ollama app.exe");
    path.is_file().then_some(path)
}
pub fn installed() -> bool { app().is_some() }
#[cfg(windows)]
fn registry(root: windows::Win32::System::Registry::HKEY, key: &str, name: &str) -> Option<String> {
    use windows::{core::HSTRING, Win32::System::Registry::{RegGetValueW, RRF_RT_REG_SZ}};
    let mut buffer = vec![0u16; 32768];
    let mut bytes = (buffer.len() * 2) as u32;
    // RRF_RT_REG_SZ também aceita REG_EXPAND_SZ, já expandido.
    unsafe { RegGetValueW(root, &HSTRING::from(key), &HSTRING::from(name), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut bytes)) }.ok().ok()?;
    let text = String::from_utf16_lossy(&buffer[..bytes as usize / 2]);
    Some(text.trim_end_matches('\0').to_string()).filter(|s| !s.is_empty())
}
/// Pasta dos modelos configurada agora. A variável herdada pelo IAMaster pode estar desatualizada.
fn models_folder() -> Option<String> {
    #[cfg(windows)]
    {
        use windows::Win32::System::Registry::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        registry(HKEY_CURRENT_USER, "Environment", "OLLAMA_MODELS")
            .or_else(|| registry(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment", "OLLAMA_MODELS"))
    }
    #[cfg(not(windows))]
    None
}
fn launcher(app: PathBuf, folder: Option<String>) -> std::process::Command {
    let mut command = std::process::Command::new(app);
    command.arg("hidden").stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    match folder {
        Some(folder) => command.env("OLLAMA_MODELS", folder),
        None => command.env_remove("OLLAMA_MODELS"),
    };
    command
}
/// Abre o Ollama em segundo plano, só quando um modelo local vai ser usado. Não o fecha depois.
async fn wake() -> Result<(), String> {
    static OPENING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _one = OPENING.lock().await;
    open(BASE, app(), Duration::from_secs(30)).await
}
async fn open(base: &str, app: Option<PathBuf>, wait: Duration) -> Result<(), String> {
    let client = client(4)?;
    let ready = || async { client.get(format!("{base}/version")).send().await.is_ok_and(|r| r.status().is_success()) };
    if ready().await { return Ok(()); }
    let app = app.ok_or("Ollama não encontrado. Instale ou abra o Ollama e tente novamente.")?;
    launcher(app, models_folder())
        .spawn()
        .map_err(|_| "Não foi possível abrir o Ollama. Abra pelo menu Iniciar e tente novamente.")?;
    let limit = tokio::time::Instant::now() + wait;
    while tokio::time::Instant::now() < limit {
        tokio::time::sleep(Duration::from_millis(500)).await;
        if ready().await { return Ok(()); }
    }
    Err("O Ollama não ficou pronto a tempo. Confira o ícone dele perto do relógio e tente novamente.".into())
}
fn local(v: &Value) -> bool {
    v["remote_model"].is_null()
        && v["remote_host"].is_null()
        && v["name"]
            .as_str()
            .is_some_and(|s| !s.is_empty() && !s.to_lowercase().contains("cloud"))
}
pub async fn refresh() -> Result<Snapshot, String> {
    let bytes = client(10)?
        .get(format!("{BASE}/tags"))
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|_| OFFLINE)?
        .bytes()
        .await
        .map_err(|_| OFFLINE)?;
    let data: Value = serde_json::from_slice(&bytes).map_err(|_| OFFLINE)?;
    let models = data["models"]
        .as_array()
        .ok_or(OFFLINE)?
        .iter()
        .filter(|v| local(v))
        .map(|v| {
            let id = v["name"].as_str().unwrap().to_owned();
            Model {
                name: id.clone(),
                id,
                source: "provider".into(),
                input_modalities: vec!["text".into()],
            }
        })
        .collect();
    Ok(Snapshot {
        connected: true,
        identity: Some("127.0.0.1:11434".into()),
        plan: Some("Local".into()),
        models,
        quotas: vec![],
    })
}

/// Libera a memória da placa. Retorna se havia algum modelo carregado.
pub(super) async fn unload() -> bool {
    let loaded = async {
        let bytes = client(5).ok()?.get(format!("{BASE}/ps")).send().await.ok()?.bytes().await.ok()?;
        let data: Value = serde_json::from_slice(&bytes).ok()?;
        Some(data["models"].as_array()?.iter().filter_map(|m| string(&m["name"])).collect::<Vec<_>>())
    }
    .await
    .unwrap_or_default();
    for model in &loaded {
        if let Ok(client) = client(30) {
            let _ = client
                .post(format!("{BASE}/generate"))
                .header("Content-Type", "application/json")
                .body(json!({"model":model,"keep_alive":0}).to_string())
                .send()
                .await;
        }
    }
    !loaded.is_empty()
}

async fn stream(
    path: &str,
    body: Value,
    seconds: u64,
    mut event: impl FnMut(Value) -> Result<bool, String>,
) -> Result<(), String> {
    let mut response = client(seconds)?
        .post(format!("{BASE}/{path}"))
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| OFFLINE)?;
    let mut buf = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Conexão interrompida. Confira o Ollama e tente novamente.")?
    {
        for part in chunk.split_inclusive(|b| *b == b'\n') {
            buf.extend_from_slice(part);
            if buf.len() > 2_000_000 {
                return Err("Resposta excessiva do Ollama.".into());
            }
            if !buf.ends_with(b"\n") {
                continue;
            }
            if handle(&buf, &mut event)? {
                return Ok(());
            }
            buf.clear();
        }
    }
    if !buf.is_empty() && handle(&buf, &mut event)? {
        return Ok(());
    }
    Err("Ollama encerrou a operação sem confirmar.".into())
}
fn handle(
    buf: &[u8],
    event: &mut impl FnMut(Value) -> Result<bool, String>,
) -> Result<bool, String> {
    let v: Value = serde_json::from_slice(buf).map_err(|_| "Resposta inválida do Ollama.")?;
    if let Some(e) = v["error"].as_str() {
        return Err(format!("Ollama: {e}"));
    }
    event(v)
}
fn allowed(id: &str) -> bool {
    let catalog: Vec<Value> = serde_json::from_str(
        include_str!("../../../src/shared/local-models.json").trim_start_matches('\u{feff}'),
    )
    .expect("catálogo local");
    catalog.iter().any(|v| v["id"] == id)
}
/// Pasta que o Ollama usa agora, lida do caminho de um modelo. Sem modelo ou fechado, não há como saber.
pub async fn folder() -> Option<String> {
    let model = refresh().await.ok()?.models.into_iter().next()?.id;
    let reply = client(10).ok()?.post(format!("{BASE}/show")).body(json!({"model":model}).to_string()).send().await.ok()?;
    let data: Value = serde_json::from_slice(&reply.bytes().await.ok()?).ok()?;
    models_dir(data["modelfile"].as_str()?)
}
fn models_dir(modelfile: &str) -> Option<String> {
    modelfile.lines().filter_map(|l| l.strip_prefix("FROM "))
        .find_map(|p| p.trim().trim_matches('"').rsplit_once("\\blobs\\").map(|(dir, _)| dir.to_owned()))
}
#[test]
fn reads_the_folder_in_use() {
    assert_eq!(models_dir("# FROM qwen\n\nFROM D:\\Meus modelos\\blobs\\sha256-1\nTEMPLATE x").as_deref(), Some("D:\\Meus modelos"));
    assert_eq!(models_dir("FROM qwen"), None);
}

pub async fn pull(model: &str, progress: impl Fn(String)) -> Result<(), String> {
    if !allowed(model) {
        crate::catalog::ollama_size(model.to_owned()).await?;
    }
    wake().await?;
    stream("pull", json!({"model":model,"stream":true}), 14400, |v| {
        let status = v["status"].as_str().unwrap_or_default();
        if let Some(total) = v["total"].as_u64().filter(|t| *t > 0) {
            progress(format!(
                "Baixando camada · {}%",
                v["completed"]
                    .as_u64()
                    .unwrap_or_default()
                    .saturating_mul(100)
                    / total
            ));
        } else {
            progress(
                match status {
                    "success" => "Concluído",
                    "verifying sha256 digest" => "Verificando arquivos",
                    _ => "Preparando arquivos",
                }
                .into(),
            )
        }
        Ok(status == "success")
    })
    .await
}

pub fn guided(state: &State, run_id: &str, model: &str) -> bool {
    let prefix = format!("Instalação guiada de {model} via Ollama ");
    let mut messages = state
        .messages
        .iter()
        .filter(|m| m.run_id.as_deref() == Some(run_id));
    state.runs.iter().any(|r| {
        r.id == run_id
            && r.status == "completed"
            && state.accounts.iter().any(|a| {
                Some(&a.id) == r.account_id.as_ref()
                    && matches!(a.provider, Provider::Claude | Provider::Codex)
            })
    }) && messages
        .clone()
        .any(|m| m.role == "user" && m.text.starts_with(&prefix))
        && messages.any(|m| m.role == "assistant" && !m.text.trim().is_empty())
}

const MAX_ROUNDS: usize = 20;

fn no_tool_support(error: &str) -> bool {
    error.contains("does not support tools")
}

/// Uma resposta do modelo: texto transmitido e ferramentas pedidas.
async fn round(turn: &Turn, messages: &[Value], use_tools: bool) -> Result<(String, Vec<Value>), String> {
    let mut body = json!({"model":turn.model,"messages":messages,"stream":true});
    if use_tools { body["tools"] = tools::definitions(); }
    let (tx, mut rx) = mpsc::unbounded_channel();
    let request = stream("chat", body, 600, move |v| {
        tx.send(v.clone()).map_err(|_| "Chat encerrado.")?;
        Ok(v["done"] == true)
    });
    let receive = async {
        let mut reported = false;
        let mut content = String::new();
        let mut calls = Vec::new();
        while let Some(v) = rx.recv().await {
            let id = v["model"].as_str().ok_or("Ollama não confirmou o modelo.")?;
            if !reported || id != turn.model {
                turn.report_model(id).await?;
                reported = true;
            }
            if let Some(s) = v["message"]["content"].as_str().filter(|s| !s.is_empty()) {
                turn.emit(Update::Text(s.into())).await?;
                content.push_str(s);
            }
            calls.extend(v["message"]["tool_calls"].as_array().into_iter().flatten().cloned());
        }
        Ok::<_, String>((content, calls))
    };
    let (_, result) = tokio::try_join!(request, receive)?;
    Ok(result)
}

/// O contexto do PC vai como mensagem de sistema: colado no pedido, modelos pequenos respondiam a ele.
/// Sem ferramentas ele seria falso e atrasaria a resposta, então vão só o histórico e o pedido.
fn conversation(turn: &Turn, use_tools: bool) -> Result<Vec<Value>, String> {
    let mut messages = Vec::new();
    let mut prompt = Vec::new();
    for part in &turn.parts {
        match part {
            TurnPart::Text(s) => prompt.push(s.as_str()),
            TurnPart::Context(s) => if use_tools { messages.push(json!({"role":"system","content":s})) },
            TurnPart::Image { .. } => return Err("O chat local aceita apenas texto.".into()),
        }
    }
    messages.extend(turn.local_history.iter().map(|m| json!({"role":m.role,"content":m.text})));
    messages.push(json!({"role":"user","content":prompt.join("\n\n")}));
    Ok(messages)
}
pub async fn chat(turn: Turn) -> Result<(), String> {
    let run = async {
        wake().await?;
        if !refresh().await?.models.iter().any(|m| m.id == turn.model) {
            return Err("Modelo local indisponível. Atualize a conexão.".into());
        }
        let mut messages = conversation(&turn, true)?;
        turn.emit(Update::Session(String::new())).await?;
        let mut use_tools = true;
        let mut answered = false;
        for _ in 0..MAX_ROUNDS {
            let (content, calls) = match round(&turn, &messages, use_tools).await {
                Err(error) if use_tools && no_tool_support(&error) => {
                    use_tools = false;
                    messages = conversation(&turn, false)?;
                    continue;
                }
                other => other?,
            };
            answered |= !content.is_empty() || !calls.is_empty();
            if calls.is_empty() {
                return if answered { Ok(()) } else { Err("O modelo não retornou texto.".into()) };
            }
            messages.push(json!({"role":"assistant","content":content,"tool_calls":calls}));
            for call in &calls {
                let name = call["function"]["name"].as_str().unwrap_or_default();
                let args = &call["function"]["arguments"];
                let detail = ["comando", "caminho", "url"].iter().find_map(|k| args[k].as_str()).unwrap_or_default();
                turn.emit(Update::Text(tool_note(name, detail))).await?;
                let output = tools::execute(name, args).await;
                messages.push(json!({"role":"tool","tool_name":name,"content":output}));
            }
        }
        turn.emit(Update::Text("\n_Limite de rodadas de ferramentas atingido._".into())).await?;
        Ok(())
    };
    tokio::select! {_=turn.cancel.cancelled()=>Err("Resposta cancelada.".into()),r=run=>r}
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn catalog_only() {
        assert!(allowed("mistral:7b"));
        assert!(!allowed("other:latest"));
    }
    #[test]
    fn detects_models_without_tools() {
        assert!(no_tool_support("Ollama: registry.ollama.ai/library/gemma3:4b does not support tools"));
        assert!(!no_tool_support("Ollama: model not found"));
    }
    #[test]
    fn only_models_with_tools_receive_the_pc_context() {
        let (updates, _rx) = mpsc::channel(1);
        let history = |role: &str, text: &str| Message {
            id: "m".into(), conversation_id: "c".into(), role: role.into(), text: text.into(), created_at: 0,
            run_id: None, media_ids: vec![], speech: None, video: None, google_flow: None,
        };
        let turn = Turn { chrome: false,
            model: "x".into(), generate_image: false, image: None, web: false, binding: None, updates, cancel: Default::default(),
            parts: vec![TurnPart::Context("PC".into()), TurnPart::Text("Pedido".into())],
            local_history: vec![history("user", "Antes"), history("assistant", "Resposta")],
        };
        let plain = conversation(&turn, false).unwrap();
        assert_eq!(plain, vec![json!({"role":"user","content":"Antes"}), json!({"role":"assistant","content":"Resposta"}), json!({"role":"user","content":"Pedido"})]);
        let full = conversation(&turn, true).unwrap();
        assert_eq!(full[0], json!({"role":"system","content":"PC"}));
        assert_eq!(full[1..], plain[..]);
    }
    #[tokio::test]
    async fn opens_only_when_closed_and_explains_failures() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            use std::io::{Read, Write};
            let (mut socket, _) = listener.accept().unwrap();
            let _ = socket.read(&mut [0; 1024]);
            socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}").unwrap();
        });
        // Já aberto: não procura nem executa o aplicativo.
        assert!(open(&base, None, Duration::ZERO).await.is_ok());
        server.join().unwrap();
        assert!(open(&base, None, Duration::ZERO).await.unwrap_err().contains("não encontrado"));
        let missing = Some(PathBuf::from("Z:/nao-existe/ollama app.exe"));
        assert!(open(&base, missing, Duration::ZERO).await.unwrap_err().contains("menu Iniciar"));
    }
    #[test]
    fn opens_with_the_current_models_folder() {
        let folder = |value: Option<&str>| {
            let command = launcher("ollama app.exe".into(), value.map(Into::into));
            let found = command.get_envs().find(|(name, _)| *name == "OLLAMA_MODELS").map(|(_, v)| v.map(|v| v.to_os_string()));
            found
        };
        assert_eq!(folder(Some(r"D:\Modelos")), Some(Some(r"D:\Modelos".into())));
        // Sem pasta configurada, a variável herdada é removida.
        assert_eq!(folder(None), Some(None));
    }
    #[cfg(windows)]
    #[test]
    fn reads_text_from_the_registry() {
        use windows::Win32::System::Registry::HKEY_LOCAL_MACHINE;
        let key = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        assert!(registry(HKEY_LOCAL_MACHINE, key, "SystemRoot").unwrap().to_lowercase().contains("windows"));
        assert!(registry(HKEY_LOCAL_MACHINE, key, "IAMasterInexistente").is_none());
    }
    #[test]
    fn skip_remote() {
        assert!(local(&json!({"name":"qwen2.5:7b"})));
        assert!(!local(&json!({"name":"x:cloud"})));
        assert!(!local(&json!({"name":"alias","remote_model":"x"})));
    }
}
