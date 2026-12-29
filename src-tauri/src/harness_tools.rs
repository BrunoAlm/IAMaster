use crate::providers::process::Rpc;
use crate::{core::Handle, model::*};
use serde_json::{json, Value};
use std::time::Duration;
use std::{path::PathBuf, process::Stdio};

fn stdio_command(driver: &str, project: Option<&Entry>) -> Result<tokio::process::Command, String> {
    use tokio::process::Command;
    let mut cmd = match driver {
        "roblox" => {
            let root =
                PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("Pasta local indisponível.")?)
                    .join("Roblox");
            let wrapper = std::fs::read_to_string(root.join("mcp.bat"))
                .map_err(|_| "Instale ou atualize o Roblox Studio.")?;
            let versions = root
                .join("Versions")
                .canonicalize()
                .map_err(|_| "Roblox Studio não encontrado.")?;
            let exe = wrapper
                .split('"')
                .filter(|p| p.ends_with("StudioMCP.exe"))
                .map(PathBuf::from)
                .filter(|p| p.is_absolute())
                .filter_map(|p| p.canonicalize().ok())
                .find(|p| {
                    p.starts_with(&versions) && p.file_name().is_some_and(|n| n == "StudioMCP.exe")
                })
                .ok_or("Servidor do Roblox Studio indisponível.")?;
            Command::new(exe)
        }
        "unity-mcp" => {
            let path = project
                .and_then(|p| p.extra["path"].as_str())
                .ok_or("Defina uma pasta de projeto Unity.")?;
            let path = PathBuf::from(path);
            if !path.is_absolute() || !path.join("ProjectSettings/ProjectVersion.txt").is_file() {
                return Err("Selecione a raiz do projeto Unity aberto.".into());
            }
            let mut c = Command::new("unity");
            c.args([
                "mcp",
                "--no-banner",
                "--no-pager",
                "--non-interactive",
                "--project-path",
            ])
            .arg(path);
            c
        }
        "godot" => {
            let path = PathBuf::from(std::env::var_os("APPDATA").ok_or("Pasta npm indisponível.")?)
                .join("npm/node_modules/@coding-solo/godot-mcp/build/index.js");
            if !path.is_file() {
                return Err(
                    "O servidor @coding-solo/godot-mcp não está instalado na pasta global do npm."
                        .into(),
                );
            }
            let mut c = Command::new("node");
            c.arg(path);
            c
        }
        "github" => {
            let mut c = Command::new("github-mcp-server");
            c.args(["stdio", "--read-only"]);
            c
        }
        _ => return Err("Adaptador desconhecido.".into()),
    };
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}
async fn exchange(rpc: &mut Rpc, id: u64, method: &str, params: Value) -> Result<Value, String> {
    rpc.write(json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))
        .await?;
    for _ in 0..128 {
        let response = rpc.next().await?;
        if response["id"] == id {
            if response.get("error").is_some() {
                return Err(format!(
                    "O servidor recusou {method}. Verifique a versão e as permissões."
                ));
            }
            return Ok(response["result"].clone());
        }
    }
    Err("Muitos eventos sem resposta.".into())
}
async fn stdio(
    driver: &str,
    project: Option<&Entry>,
    tool: &str,
    args: Value,
) -> Result<Value, String> {
    let mut rpc = Rpc::spawn(stdio_command(driver, project)?)
        .map_err(|_| "Servidor não instalado ou indisponível.")?;
    let result=tokio::time::timeout(Duration::from_secs(35),async{
        let init=exchange(&mut rpc,1,"initialize",json!({"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"IAMaster","version":env!("CARGO_PKG_VERSION")}})).await?;
        if !init["protocolVersion"].is_string(){return Err("Inicialização MCP incompleta.".into())}
        rpc.write(json!({"jsonrpc":"2.0","method":"notifications/initialized"})).await?;
        let tools=exchange(&mut rpc,2,"tools/list",json!({})).await?;
        if tool.is_empty(){return Ok(tools)}
        if !tools["tools"].as_array().is_some_and(|arr|arr.iter().any(|t|t["name"]==tool)){return Err("Operação não encontrada.".into())}
        exchange(&mut rpc,3,"tools/call",json!({"name":tool,"arguments":args})).await
    }).await;
    rpc.stop().await;
    result.map_err(|_| {
        "Servidor não respondeu em 35 segundos. Verifique o resultado antes de repetir.".to_string()
    })?
}

fn endpoint(raw: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(raw).map_err(|_| "Endereço MCP inválido.")?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(
            "Use HTTP local em 127.0.0.1 com porta explícita, sem credenciais ou parâmetros."
                .into(),
        );
    }
    Ok(url)
}
async fn rpc(
    client: &reqwest::Client,
    url: &reqwest::Url,
    session: &mut Option<String>,
    body: Value,
) -> Result<Value, String> {
    let mut request = client
        .post(url.clone())
        .header("Accept", "application/json, text/event-stream")
        .header("Content-Type", "application/json");
    if let Some(s) = session.as_ref() {
        request = request.header("Mcp-Session-Id", s);
    }
    if body["method"] != "initialize" {
        request = request.header("MCP-Protocol-Version", "2025-03-26");
    }
    let mut r = request
        .body(body.to_string())
        .send()
        .await
        .map_err(|_| "Servidor MCP local indisponível.")?
        .error_for_status()
        .map_err(|_| "O endpoint recusou a solicitação MCP.")?;
    if let Some(s) = r
        .headers()
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
    {
        *session = Some(s.to_owned());
    }
    if body["id"].is_null() {
        return Ok(Value::Null);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = r.chunk().await.map_err(|_| "Conexão MCP interrompida.")? {
        if bytes.len() + chunk.len() > 1_000_000 {
            return Err("Resposta MCP maior que 1 MB.".into());
        }
        bytes.extend_from_slice(&chunk);
        let parsed: Option<Value> = serde_json::from_slice(&bytes).ok().or_else(|| {
            std::str::from_utf8(&bytes)
                .ok()?
                .lines()
                .filter_map(|s| serde_json::from_str::<Value>(s.strip_prefix("data:")?.trim()).ok())
                .find(|v| v["id"] == body["id"])
        });
        if let Some(v) = parsed.filter(|v| v["id"] == body["id"]) {
            if v.get("error").is_some() {
                return Err(
                    "O servidor MCP retornou erro. Confira o estado antes de repetir.".into(),
                );
            }
            return Ok(v["result"].clone());
        }
    }
    Err("Resposta MCP incompleta.".into())
}
async fn mcp(e: &Entry, tool: &str, args: Value) -> Result<Value, String> {
    let url = endpoint(e.extra["endpoint"].as_str().unwrap_or(""))?;
    let c = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(18))
        .build()
        .map_err(|_| "Falha no cliente local.")?;
    let mut session = None;
    let init=rpc(&c,&url,&mut session,json!({"jsonrpc":"2.0","method":"initialize","id":1,"params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"IAMaster","version":env!("CARGO_PKG_VERSION")}}})).await?;
    if init["protocolVersion"] != "2025-03-26" {
        return Err("O servidor precisa aceitar MCP 2025-03-26.".into());
    }
    rpc(
        &c,
        &url,
        &mut session,
        json!({"jsonrpc":"2.0","method":"notifications/initialized"}),
    )
    .await?;
    let tools = rpc(
        &c,
        &url,
        &mut session,
        json!({"jsonrpc":"2.0","method":"tools/list","id":2,"params":{}}),
    )
    .await?;
    if tool.is_empty() {
        return Ok(tools);
    }
    if !tools["tools"]
        .as_array()
        .is_some_and(|ts| ts.iter().any(|t| t["name"] == tool))
    {
        return Err("Ferramenta ausente.".into());
    }
    rpc(&c,&url,&mut session,json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":tool,"arguments":args}})).await
}

#[tauri::command]
pub async fn harness_tool(
    window: tauri::WebviewWindow,
    core: tauri::State<'_, Handle>,
    id: String,
    project: String,
    revision: u64,
    tool: String,
    args: Value,
) -> Result<Value, String> {
    if window.label() != "main" || !args.is_object() || args.to_string().len() > 24000 {
        return Err("Solicitação de ferramenta inválida.".into());
    }
    let mut reply = core.command(Command::State).await;
    let s: State =
        serde_json::from_value(reply["state"].take()).map_err(|_| "Estado indisponível.")?;
    let p = s
        .entries
        .iter()
        .find(|e| e.id == project && e.kind == "project" && !e.disabled);
    if !project.is_empty() && p.is_none() {
        return Err("Projeto indisponível.".into());
    }
    let e = s
        .entries
        .iter()
        .find(|e| {
            e.kind == "tool"
                && e.id == id
                && e.revision == revision
                && !e.disabled
                && (e.project.is_empty() || e.project == project)
        })
        .ok_or("Ferramenta indisponível ou alterada.")?;
    if s.entries
        .iter()
        .any(|x| (x.base == id && x.project == project) || (x.id == e.base && x.disabled))
    {
        return Err("Verifique as permissões globais e do projeto.".into());
    }
    if let Some(base) = s.entries.iter().find(|b| b.id == e.base) {
        if base.extra["endpoint"] != e.extra["endpoint"]
            || base.extra["driver"] != e.extra["driver"]
            || (!tool.is_empty()
                && !base.extra["allow"]
                    .as_str()
                    .unwrap_or("")
                    .split(',')
                    .any(|s| s.trim() == tool))
        {
            return Err("Operação ou destino não permitido no Harness global.".into());
        }
    }
    if !tool.is_empty()
        && !e.extra["allow"]
            .as_str()
            .unwrap_or("")
            .split(',')
            .any(|name| name.trim() == tool)
    {
        return Err("Operação sem permissão.".into());
    }
    let operation = if tool.is_empty() { "Consulta" } else { &tool };
    let mut event = Entry {
        id: crate::model::id(),
        kind: "tool".into(),
        project,
        origin: id,
        title: format!("{} · {}", e.title, operation),
        revision,
        author: "Execução iniciada".into(),
        updated: now(),
        local_only: true,
        ..Default::default()
    };
    if core
        .command(Command::ToolAudit {
            event: event.clone(),
        })
        .await["ok"]
        != true
    {
        return Err("Não foi possível registrar a chamada. Operação cancelada.".into());
    }
    let result = execute(e, p, tool, args).await;
    event.author = if result.is_err() {
        "Falha ou resultado incerto"
    } else if result.as_ref().is_ok_and(|v| v["isError"] == true) {
        "Erro da ferramenta"
    } else {
        "Resposta recebida"
    }
    .into();
    event.updated = now();
    event.id = crate::model::id();
    if core.command(Command::ToolAudit { event }).await["ok"] != true {
        return Err("A ferramenta foi chamada, mas não foi possível registrar o resultado. Confira o destino antes de repetir.".into());
    }
    result
}
async fn execute(e: &Entry, p: Option<&Entry>, tool: String, args: Value) -> Result<Value, String> {
    let driver = e.extra["driver"].as_str().unwrap_or("mcp");
    if matches!(driver, "roblox" | "unity-mcp" | "godot" | "github") {
        return stdio(driver, p, &tool, args).await;
    }
    if e.extra["driver"] == "unity" || e.extra["driver"] == "git" {
        let mut cmd = if e.extra["driver"] == "unity" {
            let mut cli = tokio::process::Command::new("unity");
            cli.args([
                "status",
                "--format",
                "json",
                "--non-interactive",
                "--no-pager",
            ]);
            cli
        } else {
            let path = p
                .and_then(|p| p.extra["path"].as_str())
                .ok_or("Defina a pasta do projeto.")?;
            if !std::path::Path::new(path).is_absolute() || path.starts_with("\\\\") {
                return Err("Indique uma pasta local absoluta.".into());
            }
            let mut cli = tokio::process::Command::new("git");
            cli.args([
                "--no-optional-locks",
                "-c",
                "core.fsmonitor=false",
                "-C",
                path,
                "status",
                "--short",
                "--branch",
                "--ignore-submodules=all",
            ]);
            cli
        };
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let result = tokio::time::timeout(Duration::from_secs(20), cmd.kill_on_drop(true).output())
            .await
            .map_err(|_| "Tempo de consulta excedido.")?
            .map_err(|_| "CLI indisponível no PATH.")?;
        if !result.status.success() && !(driver == "unity" && !result.stdout.is_empty()) {
            return Err(String::from_utf8_lossy(&result.stderr)
                .chars()
                .take(500)
                .collect());
        }
        return Ok(Value::String(
            String::from_utf8_lossy(&result.stdout)
                .chars()
                .take(32000)
                .collect(),
        ));
    }
    mcp(e, &tool, args).await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    #[ignore = "requires local Roblox Studio MCP installation"]
    async fn installed_roblox_discovery() {
        let reply = stdio("roblox", None, "", json!({})).await.unwrap();
        assert!(reply["tools"]
            .as_array()
            .is_some_and(|tools| !tools.is_empty()));
    }
    #[tokio::test]
    async fn simulated_mcp_session() {
        use std::io::{BufRead, BufReader, Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/mcp", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            for (i, expected) in [
                "initialize",
                "notifications/initialized",
                "tools/list",
                "tools/call",
            ]
            .iter()
            .enumerate()
            {
                let (mut stream, _) = listener.accept().unwrap();
                let mut r = BufReader::new(&stream);
                let mut len = 0;
                let mut session = false;
                loop {
                    let mut line = String::new();
                    assert!(r.read_line(&mut line).unwrap() > 0);
                    if line.trim().is_empty() {
                        break;
                    }
                    let lower = line.to_ascii_lowercase();
                    if let Some(s) = lower.strip_prefix("content-length:") {
                        len = s.trim().parse().unwrap()
                    }
                    if lower.trim() == "mcp-session-id: iamaster" {
                        session = true
                    }
                }
                assert!(i == 0 || session);
                let mut bytes = vec![0; len];
                r.read_exact(&mut bytes).unwrap();
                let request: Value = serde_json::from_slice(&bytes).unwrap();
                assert_eq!(request["method"], *expected);
                let result = match i {
                    0 => json!({"protocolVersion":"2025-03-26"}),
                    2 => json!({"tools":[{"name":"status"}]}),
                    _ => json!({"ok":true}),
                };
                let data = json!({"jsonrpc":"2.0","id":request["id"],"result":result}).to_string();
                write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nMcp-Session-Id: iamaster\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",data.len(),data).unwrap();
            }
        });
        let e = Entry {
            extra: json!({"endpoint":url}),
            ..Default::default()
        };
        assert_eq!(mcp(&e, "status", json!({})).await.unwrap()["ok"], true);
        server.join().unwrap()
    }
    #[test]
    fn local_endpoint_only() {
        assert!(endpoint("http://127.0.0.1:9123/mcp").is_ok());
        for u in [
            "https://example.com/mcp",
            "http://127.0.0.1:8080/mcp?token=x",
            "http://a:b@127.0.0.1:8012/mcp",
        ] {
            assert!(endpoint(u).is_err())
        }
    }
}
