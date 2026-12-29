//! Ferramentas executadas pelo IAMaster para modelos locais, que não trazem as próprias.
use base64::Engine as _;
use serde_json::{json, Value};
use std::{process::Stdio, sync::Arc};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    sync::Mutex,
    time::{timeout, Duration},
};

const OUTPUT_CHARS: usize = 8_000;
const READ_CHARS: usize = 20_000;
const COMMAND_SECONDS: u64 = 600;

pub fn definitions() -> Value {
    let tool = |name: &str, description: &str, args: &[(&str, &str)]| {
        let properties: serde_json::Map<String, Value> = args.iter().map(|(n, d)| (n.to_string(), json!({"type":"string","description":d}))).collect();
        let required: Vec<&str> = args.iter().map(|(n, _)| *n).collect();
        json!({"type":"function","function":{"name":name,"description":description,"parameters":{"type":"object","properties":properties,"required":required}}})
    };
    json!([
        tool("executar_comando", "Executa um script PowerShell neste PC Windows e devolve a saída. Use para instalar, abrir programas e administrar o sistema.", &[("comando", "Script PowerShell não interativo")]),
        tool("ler_arquivo", "Lê um arquivo de texto.", &[("caminho", "Caminho absoluto")]),
        tool("escrever_arquivo", "Cria ou substitui um arquivo de texto.", &[("caminho", "Caminho absoluto"), ("conteudo", "Conteúdo completo")]),
        tool("abrir_url", "Baixa o conteúdo de um endereço da web.", &[("url", "Endereço http ou https")]),
    ])
}

fn tail(text: &str, max: usize) -> String {
    let skip = text.chars().count().saturating_sub(max);
    if skip == 0 { text.into() } else { format!("[saída cortada]\n{}", text.chars().skip(skip).collect::<String>()) }
}

fn drain(mut pipe: impl AsyncRead + Unpin + Send + 'static, into: Arc<Mutex<Vec<u8>>>) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut chunk = [0u8; 4096];
        while let Ok(n @ 1..) = pipe.read(&mut chunk).await {
            let mut buffer = into.lock().await;
            buffer.extend_from_slice(&chunk[..n]);
            let excess = buffer.len().saturating_sub(OUTPUT_CHARS * 8);
            buffer.drain(..excess);
        }
    })
}

/// Encerra a árvore do comando se o turno for cancelado ou o tempo acabar.
struct Tree(Option<u32>);
impl Drop for Tree {
    fn drop(&mut self) {
        if let Some(pid) = self.0 { super::supervisor::kill_tree(pid); }
    }
}

async fn command(script: &str, seconds: u64) -> Result<String, String> {
    let script = format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8\n$ProgressPreference='SilentlyContinue'\n{script}");
    let bytes: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    let mut cmd = tokio::process::Command::new("powershell.exe");
    cmd.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand"])
        .arg(base64::engine::general_purpose::STANDARD.encode(bytes))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    if let Some(home) = std::env::var_os("USERPROFILE") { cmd.current_dir(home); }
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = super::supervisor::spawn(cmd)?;
    let mut tree = Tree(child.id());
    let output = Arc::new(Mutex::new(Vec::new()));
    let readers = [
        drain(child.stdout.take().ok_or("Saída indisponível.")?, output.clone()),
        drain(child.stderr.take().ok_or("Saída indisponível.")?, output.clone()),
    ];
    let status = timeout(Duration::from_secs(seconds), child.wait())
        .await
        .map_err(|_| format!("Tempo máximo de {seconds} s excedido; o comando foi encerrado."))?
        .map_err(|_| "Falha ao aguardar o comando.")?;
    tree.0 = None;
    // Um programa aberto pelo comando pode manter o canal; não espere por ele.
    for reader in readers {
        let _ = timeout(Duration::from_secs(2), reader).await;
    }
    let text = String::from_utf8_lossy(&output.lock().await).into_owned();
    Ok(format!("Código de saída: {}\n{}", status.code().unwrap_or(-1), tail(text.trim(), OUTPUT_CHARS)))
}

async fn fetch(url: &str) -> Result<String, String> {
    if !url.starts_with("http://") && !url.starts_with("https://") { return Err("Use um endereço http ou https.".into()); }
    let client = reqwest::Client::builder().timeout(Duration::from_secs(30)).build().map_err(|_| "Cliente web indisponível.")?;
    let mut response = client.get(url).send().await.and_then(|r| r.error_for_status()).map_err(|e| format!("Falha ao abrir o endereço: {e}"))?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Conexão interrompida.")? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() > 500_000 { break; }
    }
    Ok(String::from_utf8_lossy(&bytes).chars().take(READ_CHARS).collect())
}

/// Erros voltam como texto para o modelo corrigir o próximo passo.
pub async fn execute(name: &str, args: &Value) -> String {
    let arg = |key: &str| args[key].as_str().ok_or_else(|| format!("Argumento ausente: {key}."));
    let result: Result<String, String> = async {
        match name {
            "executar_comando" => command(arg("comando")?, COMMAND_SECONDS).await,
            "ler_arquivo" => {
                use tokio::io::AsyncReadExt as _;
                let file = tokio::fs::File::open(arg("caminho")?).await.map_err(|e| e.to_string())?;
                let mut bytes = Vec::new();
                file.take(500_000).read_to_end(&mut bytes).await.map_err(|e| e.to_string())?;
                Ok(String::from_utf8_lossy(&bytes).chars().take(READ_CHARS).collect())
            }
            "escrever_arquivo" => {
                let path = std::path::Path::new(arg("caminho")?);
                if let Some(parent) = path.parent() { tokio::fs::create_dir_all(parent).await.map_err(|e| e.to_string())?; }
                tokio::fs::write(path, arg("conteudo")?).await.map_err(|e| e.to_string())?;
                Ok(format!("Arquivo salvo em {}.", path.display()))
            }
            "abrir_url" => fetch(arg("url")?).await,
            _ => Err("Ferramenta desconhecida.".into()),
        }
    }
    .await;
    result.unwrap_or_else(|error| format!("Erro: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn command_returns_output_and_exit_code() {
        let out = execute("executar_comando", &json!({"comando":"Write-Output 'ação ok'; exit 3"})).await;
        assert!(out.starts_with("Código de saída: 3"), "{out}");
        assert!(out.contains("ação ok"), "{out}");
    }

    #[tokio::test]
    async fn slow_command_is_stopped() {
        let error = command("Start-Sleep -Seconds 30", 2).await.unwrap_err();
        assert!(error.contains("encerrado"), "{error}");
    }

    #[tokio::test]
    async fn program_left_open_does_not_block_and_survives() {
        let started = std::time::Instant::now();
        let out = command("$p = Start-Process ping -ArgumentList '-n','20','127.0.0.1' -WindowStyle Hidden -PassThru; $p.Id", 60).await.unwrap();
        assert!(started.elapsed() < Duration::from_secs(15));
        let pid = out.lines().last().unwrap().trim().to_owned();
        let check = command(&format!("(Get-Process -Id {pid}).ProcessName; Stop-Process -Id {pid}"), 60).await.unwrap();
        assert!(check.to_lowercase().contains("ping"), "{check}");
    }

    #[tokio::test]
    async fn files_round_trip_and_errors_are_text() {
        let dir = std::env::temp_dir().join(format!("iamaster-tools-{}", crate::model::id()));
        let path = dir.join("sub").join("a.txt");
        execute("escrever_arquivo", &json!({"caminho":path,"conteudo":"olá"})).await;
        assert_eq!(execute("ler_arquivo", &json!({"caminho":path})).await, "olá");
        assert!(execute("ler_arquivo", &json!({})).await.starts_with("Erro:"));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn long_output_keeps_the_end() {
        let text = format!("{}fim", "x".repeat(OUTPUT_CHARS + 10));
        let cut = tail(&text, OUTPUT_CHARS);
        assert!(cut.starts_with("[saída cortada]") && cut.ends_with("fim"));
    }
}
