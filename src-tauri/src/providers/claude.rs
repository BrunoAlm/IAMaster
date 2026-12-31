use super::{process, string, tool_note, Client, Snapshot, Turn, TurnPart, Update};
use base64::Engine as _;
use crate::model::*;
use serde_json::{json, Value};
use std::process::Stdio;
use tokio::{
    io::{AsyncWriteExt, BufReader},
    time::{timeout, Duration},
};

pub fn quotas(e: &Value) -> Vec<Quota> {
    let info = &e["rate_limit_info"];
    if !info.is_object() {
        return vec![];
    }
    vec![Quota {
        bucket: info["rateLimitType"].as_str().unwrap_or("claude").into(),
        window: info["rateLimitType"]
            .as_str()
            .unwrap_or("Não informada")
            .into(),
        used_percent: info["utilization"].as_f64().map(|p| p * 100.0),
        resets_at: info["resetsAt"].as_i64().map(|t| t * 1000),
        observed_at: now(),
        source: "Claude Code rate_limit_event".into(),
        blocked: info["status"] == "rejected",
    }]
}
/// Full model IDs, as the client reports them during a turn; aliases such as "default" are folded.
pub fn models(list: &Value) -> Vec<Model> {
    let mut models: Vec<Model> = Vec::new();
    for entry in list.as_array().into_iter().flatten() {
        let Some(id) = entry["resolvedModel"].as_str().filter(|id| id.starts_with("claude-")) else { continue };
        let label = entry["displayName"].as_str().filter(|n| !n.starts_with("Default"));
        if let Some(existing) = models.iter_mut().find(|m| m.id == id) {
            if let (Some(label), true) = (label, existing.name == id) { existing.name = format!("{label} · {id}"); }
            continue;
        }
        let name = label.map(|l| format!("{l} · {id}")).unwrap_or_else(|| id.to_string());
        models.push(Model { id: id.into(), name, source: "provider".into(), input_modalities: vec!["text".into(), "image".into()] });
    }
    models
}
/// Todas as ferramentas nativas, sem confirmação; skills e MCP vêm do perfil da conta.
fn turn_args() -> Vec<String> {
    [
        "--print", "--verbose", "--output-format", "stream-json", "--input-format", "stream-json",
        "--include-partial-messages", "--tools", "default", "--dangerously-skip-permissions",
        "--setting-sources", "user", "--settings", "{\"forceLoginMethod\":\"claudeai\"}",
    ]
    .into_iter()
    .map(str::to_string)
    .collect()
}
/// Pergunta à extensão do Chrome se ela responde, antes de enviar qualquer mensagem ao modelo.
async fn chrome_ready(input: &mut (impl AsyncWriteExt + Unpin), output: &mut (impl tokio::io::AsyncBufRead + Unpin)) -> Result<bool, String> {
    let calls = std::iter::once(json!({"subtype":"initialize"})).chain(std::iter::repeat_n(
        json!({"subtype":"mcp_call","tool":"mcp__claude-in-chrome__tabs_context_mcp","arguments":{"createIfEmpty":false}}), 8));
    for (n, request) in calls.enumerate() {
        // A extensão leva alguns segundos para se ligar ao cliente recém-aberto.
        if n > 1 { tokio::time::sleep(Duration::from_millis(if cfg!(test) { 1 } else { 2000 })).await; }
        let key = format!("iamaster-chrome-{n}");
        let mut line = serde_json::to_vec(&json!({"type":"control_request","request_id":key,"request":request})).map_err(|_| "Requisição inválida.")?;
        line.push(b'\n');
        input.write_all(&line).await.map_err(|_| "Canal Claude encerrado.")?;
        let answer = loop {
            let e = process::read_json(output).await?;
            if e["type"] == "control_response" && e["response"]["request_id"] == key.as_str() { break e; }
        };
        let answer = &answer["response"];
        if n > 0 && answer["subtype"] == "success" && answer["response"]["isError"] != true
            && answer["response"]["content"].as_array().is_some_and(|c| !c.is_empty())
            && !answer["response"]["content"].to_string().contains("not connected") { return Ok(true); }
    }
    Ok(false)
}
fn tool_detail(input: &Value) -> String {
    ["command", "file_path", "query", "url", "description", "pattern"]
        .iter()
        .find_map(|key| input[key].as_str().map(str::to_owned))
        .unwrap_or_else(|| input.to_string())
}
impl Client {
    pub async fn claude_refresh(&self) -> Result<Snapshot, String> {
        let (_, data) =
            process::capture(&self.provider, &self.profile, &["auth", "status", "--json"]).await?;
        if !data.is_object() {
            return Err("Resposta de autenticação Claude incompatível.".into());
        }
        // Confirm the official client actually honored the isolated profile when it reports it.
        if let Some(path) = data["configDirectory"].as_str() {
            let actual =
                std::fs::canonicalize(path).map_err(|_| "Perfil Claude não verificável.")?;
            let expected =
                std::fs::canonicalize(&self.profile).map_err(|_| "Perfil Claude ausente.")?;
            if actual != expected {
                return Err("Claude ignorou o perfil isolado; conexão bloqueada.".into());
            }
        }
        let connected = data["loggedIn"] == true && data["authMethod"] == "claude.ai";
        // The catalog is optional: a failure keeps the connection and the manual models.
        let models = if connected { self.claude_models().await.unwrap_or_default() } else { vec![] };
        Ok(Snapshot {
            connected,
            identity: string(&data["email"]),
            plan: string(&data["subscriptionType"]),
            models,
            quotas: vec![],
        })
    }
    /// Reads the models the official client offers to this profile through the stream-json
    /// `initialize` control request. No prompt is sent and no model is called.
    pub async fn claude_models(&self) -> Result<Vec<Model>, String> {
        let args: Vec<String> = [
            "--print", "--verbose", "--input-format", "stream-json", "--output-format", "stream-json",
            "--tools", "", "--strict-mcp-config", "--mcp-config", "{\"mcpServers\":{}}", "--disable-slash-commands",
            "--setting-sources", "", "--settings", "{\"disableAllHooks\":true,\"enabledPlugins\":{},\"forceLoginMethod\":\"claudeai\"}",
        ].into_iter().map(str::to_string).collect();
        let mut child = super::supervisor::spawn(process::command(&self.provider, &self.profile, &args, false)?)?;
        let mut input = child.stdin.take().ok_or("Entrada Claude ausente.")?;
        let mut output = BufReader::new(child.stdout.take().ok_or("Saída Claude ausente.")?);
        let request = async {
            let mut line = serde_json::to_vec(&json!({"type":"control_request","request_id":"iamaster-models","request":{"subtype":"initialize"}})).map_err(|_| "Requisição inválida.")?;
            line.push(b'\n');
            input.write_all(&line).await.map_err(|_| "Canal Claude encerrado.")?;
            loop {
                let e = process::read_json(&mut output).await?;
                if e["type"] == "control_response" && e["response"]["request_id"] == "iamaster-models" {
                    if e["response"]["subtype"] != "success" { return Err("Claude não informou os modelos.".to_string()); }
                    return Ok(models(&e["response"]["response"]["models"]));
                }
            }
        };
        let result = timeout(Duration::from_secs(20), request).await.unwrap_or(Err("Claude não informou os modelos a tempo.".into()));
        drop(input);
        let _ = child.kill().await;
        result
    }
    pub async fn claude_login(&self) -> Result<(), String> {
        let mut cmd = process::command(
            &self.provider,
            &self.profile,
            &["auth".into(), "login".into(), "--claudeai".into()],
            true,
        )?;
        // The official CLI owns its interactive console and OAuth credentials.
        cmd.stdin(Stdio::inherit())
            .stdout(Stdio::inherit())
            .stderr(Stdio::inherit());
        *self.login.lock().await = Some(super::supervisor::spawn(cmd)?);
        Ok(())
    }
    pub async fn claude_turn(&self, turn: Turn) -> Result<(), String> {
        let session = turn
            .binding
            .as_ref()
            .map(|b| b.session_id.clone())
            .unwrap_or_else(id);
        let mut args = turn_args();
        if turn.chrome { args.push("--chrome".into()); }
        args.extend([
            "--model".into(),
            turn.model.clone(),
            if turn.binding.is_some() {
                "--resume".into()
            } else {
                "--session-id".into()
            },
            session.clone(),
        ]);
        let mut child = super::supervisor::spawn(process::command(
            &self.provider,
            &self.profile,
            &args,
            false,
        )?)?;
        let mut input = child.stdin.take().ok_or("Entrada Claude ausente.")?;
        let mut output = BufReader::new(child.stdout.take().ok_or("Saída Claude ausente.")?);
        let execute = async {
            if turn.chrome && !timeout(Duration::from_secs(30), chrome_ready(&mut input, &mut output)).await.unwrap_or(Ok(false))? { return Err(super::CHROME_OFF.into()); }
            let mut content = Vec::new();
            for part in &turn.parts {
                match part {
                    TurnPart::Text(text) | TurnPart::Context(text) => content.push(json!({"type":"text","text":text})),
                    TurnPart::Image { path, mime } => {
                        let path = path.clone();
                        let data = tokio::task::spawn_blocking(move || {
                            use std::io::Read;
                            let mut bytes = Vec::new(); std::fs::File::open(path).map_err(|_| "Imagem anexada não encontrada.")?.take(crate::media::MAX_IMAGE_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Não foi possível ler a imagem anexada.")?;
                            if bytes.len() > crate::media::MAX_IMAGE_BYTES { return Err("Imagem excede o limite permitido.".to_string()); }
                            Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
                        }).await.map_err(|_| "Não foi possível preparar a imagem.")??;
                        content.push(json!({"type":"image","source":{"type":"base64","media_type":mime,"data":data}}));
                    }
                }
            }
            let mut bytes = serde_json::to_vec(&json!({"type":"user","message":{"role":"user","content":content}})).map_err(|_| "Mensagem inválida.")?;
            bytes.push(b'\n');
            input
                .write_all(&bytes)
                .await
                .map_err(|_| "Canal Claude encerrado.")?;
            input
                .shutdown()
                .await
                .map_err(|_| "Canal Claude encerrado.")?;
            let mut streamed = false;
            let mut initialized = false;
            loop {
                let e = process::read_json(&mut output).await?;
                // Eventos internos de subagentes podem usar outro modelo e não são a resposta.
                if e["parent_tool_use_id"].is_string() { continue; }
                match e["type"].as_str().unwrap_or("") {
                    "system" if e["subtype"] == "init" => {
                        initialized = true;
                        turn.emit(Update::Session(
                            e["session_id"].as_str().unwrap_or(&session).into(),
                        ))
                        .await?;
                        if let Some(model) = e["model"].as_str() {
                            turn.report_model(model).await?;
                        }
                    }
                    "stream_event"
                        if initialized
                            && e["event"]["type"] == "content_block_delta"
                            && e["event"]["delta"]["type"] == "text_delta" =>
                    {
                        if let Some(delta) = e["event"]["delta"]["text"].as_str() {
                            streamed = true;
                            turn.emit(Update::Text(delta.into())).await?;
                        }
                    }
                    "stream_event" if initialized && e["event"]["type"]=="message_start" => {streamed=false;}
                    "assistant" if initialized => {
                        if let Some(model) = e["message"]["model"].as_str() {
                            turn.report_model(model).await?;
                        }
                        if let Some(blocks) = e["message"]["content"].as_array() {
                            for b in blocks {
                                #[cfg(test)]
                                if b["type"] == "tool_use" && b["name"]=="WebSearch" {turn.emit(Update::SearchObserved).await?;}
                                if b["type"] == "tool_use" {
                                    turn.emit(Update::Text(tool_note(b["name"].as_str().unwrap_or("ferramenta"), &tool_detail(&b["input"])))).await?;
                                }
                                if !streamed && b["type"] == "text" {
                                    if let Some(t) = b["text"].as_str() {
                                        turn.emit(Update::Text(t.into())).await?;
                                    }
                                }
                            }
                        }
                    }
                    "rate_limit_event" => turn.emit(Update::Quotas(quotas(&e))).await?,
                    "result" => {
                        return if initialized && e["is_error"] != true && e["subtype"] == "success"
                        {
                            Ok(())
                        } else {
                            Err("Claude não concluiu. Verifique login, modelo e limites.".into())
                        }
                    }
                    _ => {}
                }
            }
        };
        let result = tokio::select! {
            biased;
            _ = turn.cancel.cancelled() => Err("Resposta cancelada.".into()),
            result = timeout(Duration::from_secs(3600), execute) => result.unwrap_or(Err("Claude excedeu o tempo máximo. Resultado incerto; não reenviado.".into()))
        };
        if result.is_err() {
            if let Some(pid) = child.id() { super::supervisor::kill_tree(pid); }
        }
        let _ = child.kill().await;
        result
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn turns_expose_all_native_tools_without_prompts() {
        let args = super::turn_args();
        assert!(args.windows(2).any(|w| w == ["--tools", "default"]));
        assert!(args.contains(&"--dangerously-skip-permissions".to_string()));
        for blocked in ["--restricted", "--safe-mode", "--strict-mcp-config", "--disable-slash-commands"] {
            assert!(!args.contains(&blocked.to_string()), "{blocked}");
        }
    }
    #[test]
    fn initialize_models_become_full_ids_without_duplicate_aliases() {
        // Shape reported by Claude Code 2.1.353 to the stream-json initialize request.
        let list = serde_json::json!([
            {"value":"default","resolvedModel":"claude-opus-5-5","displayName":"Default (recommended)"},
            {"value":"opus","resolvedModel":"claude-opus-5-5","displayName":"Opus"},
            {"value":"sonnet","resolvedModel":"claude-sonnet-5-5","displayName":"Sonnet"},
            {"value":"custom","displayName":"Sem ID completo"},
            {"value":"x","resolvedModel":"../../auth","displayName":"Inválido"}
        ]);
        let models = super::models(&list);
        assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), vec!["claude-opus-5-5", "claude-sonnet-5-5"]);
        assert_eq!(models[0].name, "Opus · claude-opus-5-5");
        assert_eq!(models[1].name, "Sonnet · claude-sonnet-5-5");
        assert!(models.iter().all(|m| m.source == "provider" && m.input_modalities.contains(&"image".to_string())));
    }

    #[tokio::test]
    async fn chrome_is_checked_before_any_message() {
        use tokio::io::AsyncBufReadExt;
        use super::*;
        for (reply, expected) in [("Tab Context", true), ("Browser extension is not connected.", false)] {
            let (ours, theirs) = tokio::io::duplex(65536);
            let (read, mut write) = tokio::io::split(ours);
            let server = tokio::spawn(async move {
                let (read, mut write) = tokio::io::split(theirs);
                let mut lines = BufReader::new(read).lines();
                let mut kinds = vec![];
                while let Ok(Some(line)) = lines.next_line().await {
                    let e: Value = serde_json::from_str(&line).unwrap();
                    kinds.push(e["type"].as_str().unwrap().to_owned());
                    let answer = json!({"type":"control_response","response":{"subtype":"success","request_id":e["request_id"],"response":{"content":[{"type":"text","text":reply}]}}});
                    write.write_all(format!("{answer}\n").as_bytes()).await.unwrap();
                }
                kinds
            });
            let mut read = BufReader::new(read);
            assert_eq!(chrome_ready(&mut write, &mut read).await.unwrap(), expected);
            write.shutdown().await.unwrap();
            let kinds = server.await.unwrap();
            assert!(kinds.len() >= 2 && kinds.iter().all(|k| k == "control_request"));
        }
    }
}
