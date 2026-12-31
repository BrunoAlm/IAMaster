use crate::model::Provider;
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    path::{Path, PathBuf},
    process::Stdio,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
    process::{Child, ChildStdin, ChildStdout, Command},
    time::{timeout, Duration},
};

pub fn executable(provider: &Provider) -> Result<PathBuf, String> {
    let name = format!("{}.exe", provider.name());
    if let Some(path) = std::env::var_os(format!("IAMASTER_{}_BIN", provider.name().to_uppercase()))
    {
        let path = PathBuf::from(path);
        if path.is_absolute()
            && path.is_file()
            && path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            return Ok(path);
        }
        return Err(
            "O caminho configurado precisa apontar para o executável nativo oficial (.exe).".into(),
        );
    }
    let mut candidates = Vec::new();
    if let Some(path) = std::env::var_os("PATH") {
        candidates.extend(std::env::split_paths(&path).map(|p| p.join(&name)));
    }
    if let Some(profile) = std::env::var_os("USERPROFILE") {
        candidates.push(PathBuf::from(profile).join(".local/bin").join(&name));
    }
    if *provider == Provider::Codex {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            let root = PathBuf::from(appdata).join("npm/node_modules/@openai/codex");
            let mut vendors = vec![root.join("vendor")];
            if let Ok(entries) = std::fs::read_dir(root.join("node_modules/@openai")) {
                vendors.extend(
                    entries
                        .flatten()
                        .filter(|e| e.file_name().to_string_lossy().starts_with("codex-win32-"))
                        .map(|e| e.path().join("vendor")),
                );
            }
            for vendor in vendors {
                if let Ok(entries) = std::fs::read_dir(vendor) {
                    for entry in entries.flatten() {
                        candidates.push(entry.path().join("bin").join(&name));
                        candidates.push(entry.path().join("codex").join(&name));
                    }
                }
            }
        }
    }
    candidates.into_iter().find(|p| p.is_file()).ok_or_else(|| {
        format!(
            "Cliente {} não encontrado. Instale o cliente oficial ou configure IAMASTER_{}_BIN.",
            provider.name(),
            provider.name().to_uppercase()
        )
    })
}

pub fn command(
    provider: &Provider,
    profile: &Path,
    args: &[String],
    visible: bool,
) -> Result<Command, String> {
    let workspace = profile.join("workspace");
    std::fs::create_dir_all(&workspace)
        .map_err(|_| "Não foi possível preparar o perfil isolado.")?;
    let mut cmd = Command::new(executable(provider)?);
    cmd.args(args).current_dir(workspace).kill_on_drop(true);
    for (key, _) in std::env::vars_os() {
        let upper = key.to_string_lossy().to_uppercase();
        if ["OPENAI_", "ANTHROPIC_", "CODEX_", "CLAUDE_", "ELECTRON_"]
            .iter()
            .any(|p| upper.starts_with(p))
        {
            cmd.env_remove(key);
        }
    }
    cmd.env(
        if *provider == Provider::Codex {
            "CODEX_HOME"
        } else {
            "CLAUDE_CONFIG_DIR"
        },
        profile,
    );
    if *provider == Provider::Claude {
        cmd.env("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1")
            .env("CLAUDE_CODE_DISABLE_AUTO_MEMORY", "1");
    }
    #[cfg(windows)]
    cmd.creation_flags(if visible { 0x00000010 } else { 0x08000000 });
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    Ok(cmd)
}

// A line is bounded before allocating the full provider event, including malformed/no-newline output.
pub async fn read_json(reader: &mut (impl tokio::io::AsyncBufRead + Unpin)) -> Result<Value, String> {
    let mut bytes = Vec::new();
    let count = reader
        .take(20_000_001)
        .read_until(b'\n', &mut bytes)
        .await
        .map_err(|_| "Canal do cliente encerrado.")?;
    if count == 0 {
        return Err(
            "Cliente encerrou sem confirmar a operação. Resultado incerto; não reenviado.".into(),
        );
    }
    if count > 20_000_000 {
        return Err("Evento excedeu o limite de tamanho.".into());
    }
    serde_json::from_slice(&bytes).map_err(|_| "Protocolo JSON do cliente incompatível.".into())
}

pub struct Rpc {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    sequence: u64,
    backlog: VecDeque<Value>,
}
impl Rpc {
    pub fn spawn(cmd: Command) -> Result<Self, String> {
        let mut child = super::supervisor::spawn(cmd)?;
        let input = child.stdin.take().ok_or("Canal de entrada indisponível.")?;
        let output = BufReader::new(child.stdout.take().ok_or("Canal de saída indisponível.")?);
        Ok(Self {
            child,
            input,
            output,
            sequence: 0,
            backlog: VecDeque::new(),
        })
    }
    pub async fn write(&mut self, value: Value) -> Result<(), String> {
        let mut bytes = serde_json::to_vec(&value).map_err(|_| "Mensagem inválida.")?;
        bytes.push(b'\n');
        self.input
            .write_all(&bytes)
            .await
            .map_err(|_| "Conexão com o cliente encerrada.".into())
    }
    async fn receive(&mut self) -> Result<Value, String> {
        loop {
            let message = read_json(&mut self.output).await?;
            if message.get("method").is_some() && message.get("id").is_some() {
                self.write(json!({"id":message["id"],"error":{"code":-32601,"message":"IAMaster does not allow host tools or approvals."}})).await?;
                continue;
            }
            return Ok(message);
        }
    }
    pub async fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.sequence += 1;
        let id = self.sequence;
        self.write(json!({"id":id,"method":method,"params":params}))
            .await?;
        timeout(Duration::from_secs(30), async {
            loop {
                let message = self.receive().await?;
                if message["id"].as_u64() == Some(id) {
                    if message.get("error").is_some() { return Err("Cliente recusou a operação. Verifique login, modelo e compatibilidade.".into()); }
                    return Ok(message["result"].clone());
                }
                if message.get("method").is_some() {
                    if self.backlog.len() >= 256 { return Err("Fila de eventos do cliente excedeu o limite.".into()); }
                    self.backlog.push_back(message);
                }
            }
        }).await.map_err(|_| "Cliente não respondeu a tempo. Resultado incerto; não reenviado.".to_string())?
    }
    pub async fn next(&mut self) -> Result<Value, String> {
        if let Some(event) = self.backlog.pop_front() {
            return Ok(event);
        }
        self.receive().await
    }
    pub fn clear_events(&mut self) {
        self.backlog.clear();
    }
    pub async fn stop(&mut self) {
        if let Some(pid) = self.child.id() { super::supervisor::kill_tree(pid); }
        let _ = self.child.kill().await;
    }
}

pub async fn capture(
    provider: &Provider,
    profile: &Path,
    args: &[&str],
) -> Result<(bool, Value), String> {
    let args: Vec<_> = args.iter().map(|s| s.to_string()).collect();
    let mut child = super::supervisor::spawn(command(provider, profile, &args, false)?)?;
    child.stdin.take();
    let mut output = child.stdout.take().ok_or("Canal de saída indisponível.")?;
    let operation = async {
        let mut bytes = Vec::new();
        (&mut output)
            .take(2_000_001)
            .read_to_end(&mut bytes)
            .await
            .map_err(|_| "Falha ao consultar cliente.")?;
        if bytes.len() > 2_000_000 {
            return Err("Resposta do cliente excedeu o limite.".into());
        }
        let status = child
            .wait()
            .await
            .map_err(|_| "Falha ao aguardar cliente.")?;
        let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        Ok((status.success(), value))
    };
    timeout(Duration::from_secs(25), operation)
        .await
        .map_err(|_| "Tempo excedido ao consultar cliente.".to_string())?
}
