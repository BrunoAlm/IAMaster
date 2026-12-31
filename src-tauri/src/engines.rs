use crate::{media::{digest, safe_relative}, model::*};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::{fs::{self, File}, io::Write, path::{Path, PathBuf}, process::Stdio};
use tokio::{process::Command, sync::mpsc, time::{timeout, Duration}};
use tokio_util::sync::CancellationToken;

async fn acquire(cancel: &CancellationToken) -> Result<tokio::sync::OwnedSemaphorePermit, String> {
    static SLOT: std::sync::OnceLock<std::sync::Arc<tokio::sync::Semaphore>> = std::sync::OnceLock::new();
    let slot = SLOT.get_or_init(|| std::sync::Arc::new(tokio::sync::Semaphore::new(1))).clone();
    tokio::select! { biased; _ = cancel.cancelled() => Err("Operação local cancelada.".into()), permit = slot.acquire_owned() => permit.map_err(|_| "Fila local encerrada.".into()) }
}

pub const STT_VERSION: &str = "whisper-b5907-base";
pub const TTS_VERSION: &str = "piper-sherpa-1.12.20-faber-int8";
/// Piper voices (pt-BR, int8) published by sherpa-onnx. Faber ships with the "tts" component; each
/// other voice is its own optional component, downloaded and verified only when the user picks it.
pub struct Voice { pub id: &'static str, pub key: &'static str, pub label: &'static str, url: &'static str, bytes: u64, sha256: &'static str }
pub const VOICES: &[Voice] = &[
    Voice { id: "faber-pt-BR", key: "faber", label: "Faber · qualidade média", url: "", bytes: 0, sha256: "" },
    Voice { id: "jeff-pt-BR", key: "jeff", label: "Jeff · qualidade média", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-jeff-medium-int8.tar.bz2", bytes: 21211448, sha256: "21a8883f9662c784dd5653fd9d5cb9aaae2551c70e16854e81ff4a9c96470e6a" },
    Voice { id: "cadu-pt-BR", key: "cadu", label: "Cadu · qualidade média", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-cadu-medium-int8.tar.bz2", bytes: 21135464, sha256: "78f1caf0a74cc6cb8dedaff87affd232ee653d5b0394d4cf4d2e97ecbfa5ff3d" },
    Voice { id: "miro-pt-BR", key: "miro", label: "Miro · qualidade alta", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-miro-high-int8.tar.bz2", bytes: 21341456, sha256: "d6bea7c3e4176feb2fd470958fa9c72cbc4b9ed5ff29d1f7b1c935733ce2c08b" },
    Voice { id: "dii-pt-BR", key: "dii", label: "Dii · qualidade alta", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-dii-high-int8.tar.bz2", bytes: 21117576, sha256: "8a5b0195eff80a0240f18a3f1d528d4bef08f1b702126cee858d700365fc4111" },
    Voice { id: "edresson-pt-BR", key: "edresson", label: "Edresson · qualidade baixa", url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-edresson-low-int8.tar.bz2", bytes: 21198064, sha256: "9ec0b016cfab3778263406970b3ee0e2e30860b05046fa1e5cb6460edb7f8251" },
];
pub fn voice(id: &str) -> Option<&'static Voice> { VOICES.iter().find(|v| v.id == id) }
/// Component id of an optional voice ("voice-jeff"); Faber has none, it is part of "tts".
fn voice_component(engine: &str) -> Option<&'static Voice> { engine.strip_prefix("voice-").and_then(|k| VOICES.iter().find(|v| v.key == k && !v.url.is_empty())) }
pub fn known_component(engine: &str) -> bool { engine == "stt" || engine == "tts" || voice_component(engine).is_some() }
/// Directory holding the voice model: the "tts" component for Faber, its own component otherwise.
fn voice_root(root: &Path, id: &str) -> Result<PathBuf, String> {
    let v = voice(id).ok_or("Voz inválida.")?;
    Ok(if v.url.is_empty() { engine_root(root, "tts") } else { engine_root(root, &format!("voice-{}", v.key)) })
}
pub fn voice_installed(root: &Path, id: &str) -> bool { voice_root(root, id).is_ok_and(|d| d.join("installed.json").is_file()) && engine_root(root, "tts").join("installed.json").is_file() }

struct Artifact { url: &'static str, bytes: u64, sha256: &'static str, format: &'static str, name: &'static str }
fn artifacts(engine: &str) -> Result<Vec<Artifact>, String> {
    match engine {
        "stt" => Ok(vec![
            Artifact { url: "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip", bytes: 9168428, sha256: "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b", format: "zip", name: "whisper" },
            Artifact { url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin", bytes: 147951465, sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe", format: "raw", name: "ggml-base.bin" },
        ]),
        "tts" => Ok(vec![
            Artifact { url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.20/sherpa-onnx-v1.12.20-win-x64-shared.tar.bz2", bytes: 26662986, sha256: "2aa9c11f13d6a20308afedcaa8c04a678a1aaebc206b7609e4df7d7910582f56", format: "bz2", name: "sherpa" },
            Artifact { url: "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pt_BR-faber-medium-int8.tar.bz2", bytes: 21336772, sha256: "dbc8b1d7d729fd417ea78a350ed35696c928770ac93513d3f507bd4e88eee3fd", format: "bz2", name: "faber" },
        ]),
        other => match voice_component(other) {
            Some(v) => Ok(vec![Artifact { url: v.url, bytes: v.bytes, sha256: v.sha256, format: "bz2", name: v.key }]),
            None => Err("Componente local inválido.".into()),
        },
    }
}
fn version(engine: &str) -> String {
    match engine { "stt" => STT_VERSION.into(), "tts" => TTS_VERSION.into(), other => format!("{other}-int8") }
}
pub fn engine_root(root: &Path, engine: &str) -> PathBuf { root.join("engines").join(version(engine)) }
pub fn statuses(root: &Path) -> Vec<EngineStatus> {
    let mut list: Vec<EngineStatus> = ["stt", "tts"].into_iter().map(|id| EngineStatus { id: id.into(), name: if id == "stt" { "Transcrição pt-BR · Whisper base" } else { "Voz pt-BR · Piper Faber" }.into(),
        installed: engine_root(root, id).join("installed.json").is_file(), download_bytes: artifacts(id).map(|a| a.iter().map(|a| a.bytes).sum()).unwrap_or(0) }).collect();
    list.extend(VOICES.iter().filter(|v| !v.url.is_empty()).map(|v| { let id = format!("voice-{}", v.key);
        EngineStatus { installed: engine_root(root, &id).join("installed.json").is_file(), name: format!("Voz {}", v.label), id, download_bytes: v.bytes } }));
    list
}
/// Removes an optional voice. Faber and the base components stay; they are removed by reinstalling.
pub fn remove_voice(root: &Path, engine: &str) -> Result<(), String> {
    voice_component(engine).ok_or("Só vozes adicionais podem ser removidas.")?;
    let dir = engine_root(root, engine);
    if dir.exists() { fs::remove_dir_all(&dir).map_err(|_| "Não foi possível remover a voz. Feche a leitura em andamento e tente novamente.")?; }
    Ok(())
}

/// Threads for the local engines: the machine's parallelism, capped so the window stays responsive.
fn threads() -> usize { std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).clamp(1, 8) }

pub async fn install(root: PathBuf, engine: String, cancel: CancellationToken, progress: mpsc::Sender<(u64, u64)>) -> Result<(), String> {
    let _slot = acquire(&cancel).await?;
    let files = artifacts(&engine)?;
    let engines = root.join("engines"); fs::create_dir_all(&engines).map_err(|_| "Não foi possível preparar os componentes locais.")?;
    let staging = engines.join(format!(".install-{}", id())); fs::create_dir(&staging).map_err(|_| "Não foi possível preparar o download.")?;
    let result = async {
        let client = reqwest::Client::builder().https_only(true).connect_timeout(Duration::from_secs(20)).timeout(Duration::from_secs(1800)).build().map_err(|_| "Não foi possível preparar o download.")?;
        let total = files.iter().map(|a| a.bytes).sum(); let mut completed = 0u64;
        for file in files {
            let download = staging.join(format!("{}.download", file.name));
            let response = tokio::select! { _ = cancel.cancelled() => return Err("Download cancelado.".into()), r = client.get(file.url).send() => r.map_err(|_| "Falha no download do componente local.")?.error_for_status().map_err(|_| "Componente indisponível no servidor oficial.")? };
            let mut stream = response.bytes_stream(); let mut output = File::create(&download).map_err(|_| "Não foi possível gravar o download.")?;
            let mut hash = Sha256::new(); let mut received = 0u64; let mut last = std::time::Instant::now();
            loop {
                let chunk = tokio::select! { _ = cancel.cancelled() => return Err("Download cancelado.".into()), chunk = stream.next() => chunk };
                let Some(chunk) = chunk else { break; }; let chunk = chunk.map_err(|_| "O download foi interrompido. Tente novamente.")?;
                received += chunk.len() as u64; if received > file.bytes { return Err("O download excedeu o tamanho esperado.".into()); }
                output.write_all(&chunk).map_err(|_| "Espaço insuficiente ou falha ao gravar o download.")?; hash.update(&chunk);
                if last.elapsed() > Duration::from_millis(200) { let _ = progress.send((completed + received, total)).await; last = std::time::Instant::now(); }
            }
            output.sync_all().map_err(|_| "Não foi possível concluir o download.")?; drop(output);
            if received != file.bytes || format!("{:x}", hash.finalize()) != file.sha256 { return Err("O componente recebido não passou na verificação de integridade. Nada foi instalado.".into()); }
            if cancel.is_cancelled() { return Err("Download cancelado.".into()); }
            let source = download.clone(); let target = staging.clone(); let format = file.format; let name = file.name; let token = cancel.clone();
            tokio::task::spawn_blocking(move || -> Result<(), String> {
                if format == "raw" { fs::rename(source, target.join(name)).map_err(|_| "Não foi possível concluir o modelo local.".into()) }
                else { extract(&source, &target, format, &token)?; fs::remove_file(source).map_err(|_| "Não foi possível finalizar o componente local.".into()) }
            }).await.map_err(|_| "Falha ao extrair o componente local.")??;
            completed += file.bytes; let _ = progress.send((completed, total)).await;
        }
        if engine == "stt" { find_file(&staging, |n| n == "whisper-cli.exe")?; find_file(&staging, |n| n == "ggml-base.bin")?; }
        else { if engine == "tts" { find_file(&staging, |n| n == "sherpa-onnx-offline-tts.exe")?; } find_file(&staging, |n| n.ends_with(".onnx"))?; find_file(&staging, |n| n == "tokens.txt")?; find_file(&staging, |n| n == "phontab")?; }
        if cancel.is_cancelled() { return Err("Instalação cancelada.".into()); }
        fs::write(staging.join("installed.json"), serde_json::to_vec(&serde_json::json!({"version":version(&engine),"installedAt":now()})).map_err(|_| "Registro local inválido.")?).map_err(|_| "Não foi possível registrar o componente local.")?;
        let destination = engine_root(&root, &engine);
        if destination.exists() { fs::rename(&destination, engines.join(format!("backup-{}", id()))).map_err(|_| "Não foi possível preservar o componente anterior.")?; }
        fs::rename(&staging, destination).map_err(|_| "Não foi possível instalar o componente local.")?;
        Ok(())
    }.await;
    if staging.starts_with(&engines) && staging.file_name().is_some_and(|n| n.to_string_lossy().starts_with(".install-")) { let _ = fs::remove_dir_all(&staging); }
    result
}
fn extract(source: &Path, destination: &Path, format: &str, cancel: &CancellationToken) -> Result<(), String> {
    let mut expanded = 0u64;
    if format == "zip" {
        let mut archive = zip::ZipArchive::new(File::open(source).map_err(|_| "Arquivo de instalação ausente.")?).map_err(|_| "Pacote ZIP inválido.")?;
        if archive.len() > 30_000 { return Err("Pacote contém arquivos demais.".into()); }
        for index in 0..archive.len() {
            if cancel.is_cancelled() { return Err("Instalação cancelada.".into()); }
            let mut entry = archive.by_index(index).map_err(|_| "Entrada ZIP inválida.")?;
            let relative = entry.enclosed_name().ok_or("Pacote contém um caminho inválido.")?.to_path_buf();
            if !safe_relative(&relative) || entry.unix_mode().is_some_and(|mode| mode & 0o170000 == 0o120000) { return Err("Links e caminhos externos não são aceitos no pacote.".into()); }
            expanded = expanded.checked_add(entry.size()).ok_or("Pacote excessivo.")?; if expanded > 750 * 1024 * 1024 { return Err("Pacote descompactado excedeu o limite.".into()); }
            let path = destination.join(relative);
            if entry.is_dir() { fs::create_dir_all(path).map_err(|_| "Falha ao extrair pasta.")?; }
            else { fs::create_dir_all(path.parent().ok_or("Caminho inválido.")?).map_err(|_| "Falha ao extrair pasta.")?; let mut out = File::create(path).map_err(|_| "Falha ao extrair arquivo.")?; std::io::copy(&mut entry, &mut out).map_err(|_| "Falha ao extrair pacote.")?; }
        }
    } else {
        let mut archive = tar::Archive::new(bzip2::read::BzDecoder::new(File::open(source).map_err(|_| "Arquivo de instalação ausente.")?));
        for (index, entry) in archive.entries().map_err(|_| "Pacote TAR inválido.")?.enumerate() {
            if cancel.is_cancelled() { return Err("Instalação cancelada.".into()); }
            if index >= 30_000 { return Err("Pacote contém arquivos demais.".into()); }
            let mut entry = entry.map_err(|_| "Entrada TAR inválida.")?; let path = entry.path().map_err(|_| "Caminho TAR inválido.")?.into_owned();
            if !safe_relative(&path) || !(entry.header().entry_type().is_file() || entry.header().entry_type().is_dir()) { return Err("Links e caminhos externos não são aceitos no pacote.".into()); }
            expanded = expanded.checked_add(entry.size()).ok_or("Pacote excessivo.")?; if expanded > 750 * 1024 * 1024 { return Err("Pacote descompactado excedeu o limite.".into()); }
            entry.unpack_in(destination).map_err(|_| "Falha ao extrair o pacote.")?;
        }
    }
    Ok(())
}
pub fn find_file(root: &Path, predicate: impl Fn(&str) -> bool + Copy) -> Result<PathBuf, String> {
    let mut pending = vec![root.to_path_buf()]; let mut seen = 0;
    while let Some(dir) = pending.pop() {
        for entry in fs::read_dir(dir).map_err(|_| "Componente local ausente ou incompleto.")? {
            let entry = entry.map_err(|_| "Componente local ilegível.")?; seen += 1; if seen > 30_000 { return Err("Componente local inválido.".into()); }
            let ty = entry.file_type().map_err(|_| "Componente local inválido.")?;
            if ty.is_symlink() { continue; }
            if ty.is_dir() { pending.push(entry.path()); }
            else if predicate(&entry.file_name().to_string_lossy()) { return Ok(entry.path()); }
        }
    }
    Err("Componente local incompleto. Abra Configurações e instale novamente.".into())
}

async fn run_engine(executable: &Path, args: &[String], cancel: &CancellationToken) -> Result<(), String> {
    let mut cmd = Command::new(executable);
    cmd.args(args).current_dir(executable.parent().ok_or("Executável local inválido.")?).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)] cmd.creation_flags(0x08000000);
    let mut process = crate::providers::supervisor::spawn(cmd)?;
    let result = tokio::select! {
        biased;
        _ = cancel.cancelled() => Err("Processamento local cancelado.".into()),
        r = timeout(Duration::from_secs(900), process.wait()) => match r { Ok(Ok(status)) if status.success() => Ok(()), _ => Err("O motor local não concluiu. O texto e a gravação foram preservados.".into()) }
    };
    let _ = process.kill().await; result
}
pub async fn transcribe(root: &Path, input: &Path, cancel: &CancellationToken) -> Result<String, String> {
    let _slot = acquire(cancel).await?;
    let installed = engine_root(root, "stt"); let exe = find_file(&installed, |n| n == "whisper-cli.exe")?; let model = find_file(&installed, |n| n == "ggml-base.bin")?;
    let wav = hound::WavReader::open(input).map_err(|_| "Gravação inválida.")?;
    if wav.spec().sample_rate != 16_000 { return Err("A transcrição exige a gravação mono a 16 kHz.".into()); }
    if !wav.into_samples::<i16>().any(|s| s.is_ok_and(|v| v.unsigned_abs() > 100)) { return Err("Não foi detectada fala. Ouça a gravação ou grave novamente.".into()); }
    let work = root.join("runtime").join(format!("transcript-{}", id()));
    fs::create_dir_all(work.parent().ok_or("Diretório inválido.")?).map_err(|_| "Não foi possível preparar a transcrição.")?;
    let args = vec!["-m".into(), model.to_string_lossy().into(), "-f".into(), input.to_string_lossy().into(), "-l".into(), "pt".into(), "-t".into(), threads().to_string(), "-ng".into(), "-nt".into(), "-otxt".into(), "-of".into(), work.to_string_lossy().into()];
    let result = run_engine(&exe, &args, cancel).await;
    let output = work.with_extension("txt");
    let text = result.and_then(|_| fs::read_to_string(&output).map_err(|_| "A transcrição não produziu texto.".into())); let _ = fs::remove_file(output);
    let text = text?.trim().to_string();
    if text.is_empty() || ["[BLANK_AUDIO]", "[SILENCE]", "(silêncio)"].contains(&text.as_str()) { return Err("Não foi reconhecida fala. A gravação foi preservada.".into()); }
    Ok(text)
}

pub fn readable_text(markdown: &str) -> (String, bool) {
    let mut in_code = false; let mut omitted = false; let mut result = String::new();
    for line in markdown.lines() {
        if line.trim_start().starts_with("```") { in_code = !in_code; omitted = true; continue; }
        if in_code { continue; }
        if ["[[criar-pasta:", crate::higgsfield::MARK, "[[flow"].iter().any(|m| line.trim_start().starts_with(m)) { omitted = true; continue; }
        let mut text = line.trim_start_matches(['#', '>', '-', '*', ' ']).replace(['*', '`'], "");
        // Retain link labels; do not speak raw URL destinations.
        while let Some(start) = text.find("](") { if let Some(end) = text[start + 2..].find(')') { omitted = true; text.replace_range(start..start + end + 3, ""); } else { break; } }
        text = text.replace(['[', ']'], "");
        let words = text.split_whitespace().filter(|w| { let keep = !w.starts_with("https://") && !w.starts_with("http://"); if !keep { omitted = true; } keep }).collect::<Vec<_>>().join(" ");
        if !words.is_empty() { result.push_str(&words); result.push('\n'); }
    }
    (result.trim().into(), omitted)
}
pub async fn synthesize(root: &Path, text: &str, speed: f32, voice: &str, cancel: &CancellationToken) -> Result<Vec<u8>, String> {
    let _slot = acquire(cancel).await?;
    let installed = engine_root(root, "tts"); let exe = find_file(&installed, |n| n == "sherpa-onnx-offline-tts.exe")?;
    if !voice_installed(root, voice) { return Err("Esta voz ainda não foi baixada. Abra Configurações e baixe a voz escolhida.".into()); }
    let model_dir = voice_root(root, voice)?;
    let model = find_file(&model_dir, |n| n.ends_with(".onnx"))?; let tokens = find_file(&model_dir, |n| n == "tokens.txt")?; let phonemes = find_file(&model_dir, |n| n == "phontab")?;
    let work = root.join("runtime").join(format!("speech-{}", id())); fs::create_dir_all(&work).map_err(|_| "Não foi possível preparar a voz.")?;
    let result = async {
        let mut chunks = Vec::new(); let mut chunk = String::new();
        for word in text.split_whitespace() { if chunk.len() + word.len() > 1000 && !chunk.is_empty() { chunks.push(std::mem::take(&mut chunk)); } chunk.push_str(word); chunk.push(' '); }
        if !chunk.is_empty() { chunks.push(chunk); }
        if chunks.is_empty() || chunks.len() > 80 { return Err("Resposta sem texto narrável ou longa demais para a leitura local.".into()); }
        let mut samples = Vec::new(); let mut sample_rate = 0;
        for (index, chunk) in chunks.iter().enumerate() {
            if cancel.is_cancelled() { return Err("Síntese cancelada.".into()); }
            let output = work.join(format!("{index}.wav"));
            let args = vec![format!("--vits-model={}", model.display()), format!("--vits-tokens={}", tokens.display()), format!("--vits-data-dir={}", phonemes.parent().ok_or("Dados de voz inválidos.")?.display()), format!("--num-threads={}", threads().min(4)), "--provider=cpu".into(), format!("--vits-length-scale={}", 1.0 / speed), format!("--output-filename={}", output.display()), chunk.clone()];
            run_engine(&exe, &args, cancel).await?;
            let wav = hound::WavReader::open(&output).map_err(|_| "O motor de voz não produziu um áudio válido.")?;
            let spec = wav.spec();
            if spec.channels != 1 || spec.bits_per_sample != 16 || (sample_rate != 0 && sample_rate != spec.sample_rate) { return Err("Formato de áudio do motor incompatível.".into()); }
            sample_rate = spec.sample_rate;
            for sample in wav.into_samples::<i16>() { samples.push(sample.map_err(|_| "Áudio de voz inválido.")?); if samples.len() > 16_000_000 { return Err("A voz produzida excedeu o limite local.".into()); } }
        }
        let mut output = std::io::Cursor::new(Vec::new());
        { let mut writer = hound::WavWriter::new(&mut output, hound::WavSpec { channels: 1, sample_rate, bits_per_sample: 16, sample_format: hound::SampleFormat::Int }).map_err(|_| "Não foi possível preparar o áudio final.")?; for sample in samples { writer.write_sample(sample).map_err(|_| "Não foi possível gravar a voz.")?; } writer.finalize().map_err(|_| "Não foi possível concluir a voz.")?; }
        Ok(output.into_inner())
    }.await;
    if work.starts_with(root.join("runtime")) { let _ = fs::remove_dir_all(&work); }
    result
}
pub fn speech_hash(text: &str, speed: f32, voice: &str) -> String { digest(format!("{TTS_VERSION}\n{voice}\n{speed}\n{text}").as_bytes()) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn archive_cannot_extract_outside_the_component_directory() {
        let dir = tempfile::tempdir().unwrap(); let source = dir.path().join("malicious.zip"); let destination = dir.path().join("safe"); fs::create_dir(&destination).unwrap();
        { let mut writer = zip::ZipWriter::new(File::create(&source).unwrap()); writer.start_file("../escaped.txt", zip::write::SimpleFileOptions::default()).unwrap(); writer.write_all(b"fixture").unwrap(); writer.finish().unwrap(); }
        assert!(extract(&source, &destination, "zip", &CancellationToken::new()).is_err());
        assert!(!dir.path().join("escaped.txt").exists());
    }
    #[test]
    fn optional_voices_are_separate_verified_components() {
        assert!(known_component("voice-jeff") && known_component("tts") && known_component("stt"));
        assert!(!known_component("voice-faber") && !known_component("voice-../x") && !known_component("voice-"));
        let jeff = artifacts("voice-jeff").unwrap();
        assert_eq!(jeff.len(), 1); assert_eq!(jeff[0].sha256.len(), 64); assert!(jeff[0].url.starts_with("https://github.com/k2-fsa/"));
        assert!(VOICES.iter().filter(|v| !v.url.is_empty()).all(|v| v.sha256.len() == 64 && v.bytes > 0));
        let dir = tempfile::tempdir().unwrap();
        let ids: Vec<_> = statuses(dir.path()).into_iter().map(|e| e.id).collect();
        assert_eq!(ids, ["stt", "tts", "voice-jeff", "voice-cadu", "voice-miro", "voice-dii", "voice-edresson"]);
        // A voice without the base engine cannot speak, and Faber is never removable.
        fs::create_dir_all(engine_root(dir.path(), "voice-jeff")).unwrap(); fs::write(engine_root(dir.path(), "voice-jeff").join("installed.json"), "{}").unwrap();
        assert!(!voice_installed(dir.path(), "jeff-pt-BR"));
        assert!(remove_voice(dir.path(), "tts").is_err()); assert!(remove_voice(dir.path(), "voice-jeff").is_ok());
        assert!(!engine_root(dir.path(), "voice-jeff").exists()); assert!(engine_root(dir.path(), "voice-jeff").starts_with(dir.path().join("engines")));
    }
    #[test]
    fn speech_omits_code_and_urls_while_preserving_the_answer_text() {
        let (text, omitted) = readable_text("# Resposta\nOlá, **mundo**. Veja [a referência](https://example.org).\n```rust\nsegredo_de_teste();\n```\nContinue.");
        assert!(omitted); assert!(text.contains("Olá, mundo.")); assert!(text.contains("a referência")); assert!(text.contains("Continue.")); assert!(!text.contains("https://")); assert!(!text.contains("segredo_de_teste"));
        assert_ne!(speech_hash(&text, 1.0, "faber-pt-BR"), speech_hash(&text, 1.3, "faber-pt-BR"));
    }
}
