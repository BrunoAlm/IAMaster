use super::{process, string, tool_note, Client, Snapshot, Turn, TurnPart, Update};
use base64::Engine as _;
use crate::model::*;
use serde_json::{json, Value};
use tokio::time::{timeout, Duration};

pub fn chat_config() -> Value {
    json!({
        "web_search":"disabled", "approval_policy":"never", "sandbox_mode":"danger-full-access",
        "features.shell_tool":true, "features.code_mode":false, "features.code_mode_host":false,
        "features.image_generation":false,"features.memories":false,"features.goals":false,
        "features.shell_snapshot":false,"features.tool_suggest":false,
        "cli_auth_credentials_store":"file", "forced_login_method":"chatgpt"
    })
}
pub fn quotas(data: &Value) -> Vec<Quota> {
    let buckets: Vec<&Value> = if let Some(map) = data["rateLimitsByLimitId"].as_object() {
        map.values().collect()
    } else if data["rateLimits"].is_object() {
        vec![&data["rateLimits"]]
    } else {
        vec![]
    };
    buckets
        .into_iter()
        .flat_map(|bucket| {
            ["primary", "secondary"]
                .into_iter()
                .filter_map(move |window| {
                    let q = &bucket[window];
                    q.is_object().then(|| Quota {
                        bucket: bucket["limitId"].as_str().unwrap_or("codex").into(),
                        window: q["windowDurationMins"]
                            .as_i64()
                            .map(|m| format!("{m} min"))
                            .unwrap_or(window.into()),
                        used_percent: q["usedPercent"].as_f64(),
                        resets_at: q["resetsAt"].as_i64().map(|n| n * 1000),
                        observed_at: now(),
                        source: "Codex App Server".into(),
                        blocked: false,
                    })
                })
        })
        .collect()
}

impl Client {
    async fn connect_codex(&self) -> Result<process::Rpc, String> {
        std::fs::create_dir_all(&self.profile)
            .map_err(|_| "Não foi possível preparar o perfil Codex.")?;
        // Fresh application-owned profiles only. Never read/copy the default account's auth files.
        // The file is created once, so MCP servers and skills configured in it are preserved.
        let config = self.profile.join("config.toml");
        if !config.exists() {
            std::fs::write(config, "cli_auth_credentials_store = \"file\"\nforced_login_method = \"chatgpt\"\n")
                .map_err(|_| "Não foi possível configurar o perfil Codex.")?;
        }
        let mut args = Vec::new();
        for (key, value) in chat_config().as_object().ok_or("Configuração inválida.")? {
            // Search permission belongs to each conversation, never to the shared process.
            if matches!(key.as_str(), "web_search" | "features.code_mode_host") { continue; }
            args.extend(["-c".to_string(), format!("{key}={value}")]);
        }
        args.push("app-server".into());
        let mut rpc = process::Rpc::spawn(process::command(
            &self.provider,
            &self.profile,
            &args,
            false,
        )?)?;
        rpc.call("initialize", json!({"clientInfo":{"name":"iamaster","title":"IAMaster","version":env!("CARGO_PKG_VERSION")},"capabilities":{"experimentalApi":false}})).await?;
        rpc.write(json!({"method":"initialized","params":{}}))
            .await?;
        Ok(rpc)
    }
    pub async fn codex_refresh(&self) -> Result<Snapshot, String> {
        let mut guard = self.codex.lock().await;
        if guard.is_none() {
            *guard = Some(self.connect_codex().await?);
        }
        let rpc = guard.as_mut().ok_or("Cliente indisponível.")?;
        let result = async {
            rpc.clear_events();
            let data = rpc
                .call("account/read", json!({"refreshToken":false}))
                .await?;
            let a = &data["account"];
            if a["type"] != "chatgpt" {
                return Ok(Snapshot {
                    connected: false,
                    identity: None,
                    plan: None,
                    models: vec![],
                    quotas: vec![],
                });
            }
            let mut models = Vec::new();
            let mut cursor = Value::Null;
            for _ in 0..100 {
                let page = rpc
                    .call("model/list", json!({"cursor":cursor,"limit":100}))
                    .await?;
                if let Some(list) = page["data"].as_array() {
                    for m in list {
                        if m["hidden"] == true {
                            continue;
                        }
                        if let Some(id) = m["model"].as_str() {
                            models.push(Model {
                                id: id.into(),
                                name: m["displayName"].as_str().unwrap_or(id).into(),
                                source: "provider".into(),
                                    input_modalities: m["inputModalities"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_owned)).collect()).unwrap_or_default(),
                            });
                        }
                    }
                }
                cursor = page["nextCursor"].clone();
                if cursor.is_null() {
                    break;
                }
            }
            let limits = rpc
                .call("account/rateLimits/read", json!({}))
                .await
                .map(|v| quotas(&v))
                .unwrap_or_default();
            Ok(Snapshot {
                connected: true,
                identity: string(&a["email"]),
                plan: string(&a["planType"]),
                models,
                quotas: limits,
            })
        }
        .await;
        if result.is_err() {
            *guard = None;
        }
        result
    }
    pub async fn codex_login(&self) -> Result<String, String> {
        let mut guard = self.codex.lock().await;
        if guard.is_none() {
            *guard = Some(self.connect_codex().await?);
        }
        let result = guard
            .as_mut()
            .ok_or("Cliente indisponível.")?
            .call("account/login/start", json!({"type":"chatgpt"}))
            .await?;
        let url = result["authUrl"]
            .as_str()
            .ok_or("Codex não retornou o link de login.")?;
        if !url.starts_with("https://auth.openai.com/") {
            *guard = None;
            return Err("Endereço de login inesperado; atualize o conector.".into());
        }
        Ok(url.to_string())
    }
    pub async fn codex_logout(&self) -> Result<(), String> {
        let mut guard = self.codex.lock().await;
        if guard.is_none() {
            *guard = Some(self.connect_codex().await?);
        }
        guard
            .as_mut()
            .ok_or("Cliente indisponível.")?
            .call("account/logout", json!({}))
            .await?;
        *guard = None;
        Ok(())
    }
    pub async fn codex_turn(&self, turn: Turn) -> Result<(), String> {
        let mut guard = self.codex.lock().await;
        if guard.is_none() {
            *guard = Some(self.connect_codex().await?);
        }
        let rpc = guard.as_mut().ok_or("Cliente indisponível.")?;
        let execute = async {
            rpc.clear_events();
            let mut config = chat_config(); config["features.image_generation"] = json!(turn.generate_image);
            if turn.web {
                // Recent Codex clients route even hosted web searches through this dispatcher.
                config["features.code_mode_host"] = json!(true);
                config["web_search"] = json!("live");
            }
            let instructions = if turn.generate_image { "Gere a imagem solicitada com a ferramenta oficial de geração de imagens. Você também pode usar terminal, arquivos e demais ferramentas quando o pedido exigir." } else { "Você é um assistente do IAMaster com acesso total a este PC Windows: terminal, arquivos, web e demais ferramentas. Execute o pedido você mesmo." };
            let cwd = std::env::var_os("USERPROFILE").map(std::path::PathBuf::from).unwrap_or_else(|| self.profile.join("workspace"));
            let mut options = json!({"model":turn.model,"cwd":cwd,"sandbox":"danger-full-access","approvalPolicy":"never","config":config,"baseInstructions":instructions});
            let method = if let Some(b) = &turn.binding {
                options["threadId"] = json!(b.session_id);
                "thread/resume"
            } else {
                "thread/start"
            };
            let started = rpc.call(method, options).await?;
            if let Some(model) = started["model"].as_str() {
                turn.report_model(model).await?;
            }
            let thread = started["thread"]["id"]
                .as_str()
                .ok_or("Cliente não informou a sessão.")?
                .to_string();
            turn.emit(Update::Session(thread.clone())).await?;
            let input: Vec<_> = turn.parts.iter().map(|p| match p { TurnPart::Text(text) | TurnPart::Context(text) => json!({"type":"text","text":text,"text_elements":[]}), TurnPart::Image { path, .. } => json!({"type":"localImage","path":path}) }).collect();
            let start = rpc.call("turn/start", json!({"threadId":thread,"model":turn.model,"input":input})).await?;
            let turn_id = start["turn"]["id"]
                .as_str()
                .ok_or("Cliente não informou a execução.")?
                .to_string();
            let mut generated = std::collections::HashSet::new();
            loop {
                let e = rpc.next().await?;
                let p = &e["params"];
                let method = e["method"].as_str().unwrap_or("");
                if method == "account/rateLimits/updated" {
                    turn.emit(Update::Quotas(quotas(p))).await?;
                    continue;
                }
                if p["threadId"] != thread {
                    continue;
                }
                if p["turnId"].is_string() && p["turnId"] != turn_id {
                    continue;
                }
                match method {
                    "item/started" | "item/completed" => {
                        let item = &p["item"]; let kind = item["type"].as_str().unwrap_or("");
                        if method == "item/started" {
                            if let Some(note) = item_note(item) { turn.emit(Update::Text(note)).await?; }
                        }
                        #[cfg(test)]
                        if kind=="webSearch" && method=="item/completed" {turn.emit(Update::SearchObserved).await?;}
                        if kind=="webSearch" && !turn.web { return Err("Pesquisa web desativada.".into()); }
                        if kind == "imageGeneration" {
                            if !turn.generate_image { return Err("O cliente tentou gerar uma imagem sem uma solicitação explícita.".into()); }
                            if method == "item/started" { turn.emit(Update::ImageProgress).await?; }
                            else if let Some(id) = item["id"].as_str() {
                                if generated.insert(id.to_string()) {
                                    if generated.len() > crate::media::MAX_IMAGES { return Err("O cliente retornou imagens em excesso.".into()); }
                                    match generated_image(&self.profile, item) { Ok(bytes) => turn.emit(Update::Generated(bytes)).await?, Err(error) => turn.emit(Update::ImageError(error)).await? }
                                }
                            }
                        }
                    }
                    "item/agentMessage/delta" => {
                        if let Some(delta) = p["delta"].as_str() {
                            turn.emit(Update::Text(delta.into())).await?;
                        }
                    }
                    "turn/completed" if p["turn"]["id"] == turn_id => {
                        return if p["turn"]["status"] == "completed" {
                            Ok(())
                        } else if p["turn"]["error"]["codexErrorInfo"] == "usageLimitExceeded" {
                            Err(super::USAGE_LIMIT.into())
                        } else {
                            Err("Codex não concluiu. Texto parcial preservado.".into())
                        };
                    }
                    "error" if p["willRetry"] != true => {
                        if p["error"]["codexErrorInfo"] == "usageLimitExceeded" {
                            return Err(super::USAGE_LIMIT.into());
                        }
                        return Err("Falha no Codex. Verifique conexão e autenticação.".into())
                    }
                    _ => {}
                }
            }
        };
        let result = tokio::select! {
            biased;
            _ = turn.cancel.cancelled() => Err("Resposta cancelada.".into()),
            result = timeout(Duration::from_secs(3600), execute) => result.unwrap_or(Err("Tempo máximo excedido. Resultado incerto; não reenviado.".into()))
        };
        // Dropping the connection kills the isolated process on uncertain/cancelled turns.
        if result.is_err() {
            if let Some(rpc) = guard.as_mut() { rpc.stop().await; }
            *guard = None;
        }
        result
    }
}

fn item_note(item: &Value) -> Option<String> {
    let text = |key: &str| item[key].as_str().unwrap_or_default().to_owned();
    let (name, detail) = match item["type"].as_str()? {
        "commandExecution" => ("Terminal", text("command")),
        "fileChange" => ("Arquivos", item["changes"].as_array().into_iter().flatten().filter_map(|c| c["path"].as_str()).collect::<Vec<_>>().join(", ")),
        "mcpToolCall" => ("MCP", format!("{} · {}", text("server"), text("tool"))),
        "dynamicToolCall" => ("Ferramenta", text("tool")),
        "collabAgentToolCall" => ("Subagente", text("tool")),
        "computerUse" => ("Computador", String::new()),
        "imageView" => ("Imagem", text("path")),
        _ => return None,
    };
    Some(tool_note(name, &detail))
}

fn generated_image(profile: &std::path::Path, item: &Value) -> Result<Vec<u8>, String> {
    if !item["failure"].is_null() || item["status"] == "failed" { return Err("O provedor não concluiu a geração. O texto foi preservado; não houve nova tentativa automática.".into()); }
    if let Some(result) = item["result"].as_str() {
        let data = result.strip_prefix("data:image/png;base64,").or_else(|| result.strip_prefix("data:image/jpeg;base64,")).or_else(|| result.strip_prefix("data:image/webp;base64,")).unwrap_or(result);
        if data.len() <= crate::media::MAX_IMAGE_BYTES * 4 / 3 + 4 { if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) { if !bytes.is_empty() { return Ok(bytes); } } }
    }
    if let Some(path) = item["savedPath"].as_str() {
        let path = std::fs::canonicalize(path).map_err(|_| "O arquivo de imagem informado pelo provedor não foi encontrado.")?;
        let allowed = [profile.join("workspace"), profile.join("generated_images")].iter().filter_map(|p| std::fs::canonicalize(p).ok()).any(|root| path.starts_with(root));
        if !allowed { return Err("O arquivo de imagem está fora da área permitida deste perfil. O restante da conversa foi preservado.".into()); }
        let mut bytes = Vec::new(); use std::io::Read;
        std::fs::File::open(path).map_err(|_| "Não foi possível abrir a imagem gerada.")?.take(crate::media::MAX_IMAGE_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Não foi possível obter a imagem gerada.")?;
        if bytes.len() <= crate::media::MAX_IMAGE_BYTES { return Ok(bytes); }
    }
    Err("O cliente retornou uma referência de imagem sem arquivo recuperável nesta integração. O resultado é incerto; não foi gerado novamente.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn codex_runs_with_full_access_and_no_prompts() {
        let config = chat_config();
        assert_eq!(config["sandbox_mode"], "danger-full-access");
        assert_eq!(config["approval_policy"], "never");
        assert_eq!(config["features.shell_tool"], true);
        assert!(config.get("mcp_servers").is_none());
    }
    #[test]
    fn tool_items_are_shown() {
        assert!(item_note(&json!({"type":"commandExecution","command":"winget list"})).unwrap().contains("Terminal: winget list"));
        assert!(item_note(&json!({"type":"agentMessage"})).is_none());
    }
}
