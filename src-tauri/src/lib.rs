mod catalog;
mod desktop;
mod harness_tools;
mod core;
use tauri_plugin_updater::UpdaterExt;

// Tauri CLI enables tauri/custom-protocol directly, not the optional app feature.
fn packaged_windows_build() -> bool {
    cfg!(all(windows, not(debug_assertions))) && !tauri::is_dev()
}

#[cfg(all(test, windows, not(debug_assertions), not(dev)))]
#[test]
fn packaged_build_checks_for_updates() {
    assert!(packaged_windows_build());
}

#[tauri::command]
async fn startup_update(app: tauri::AppHandle, progress: tauri::ipc::Channel<String>) -> Result<bool, String> {
    use std::time::Duration;
    if !packaged_windows_build()
        || std::env::var_os("IAMASTER_DATA_DIR").is_some()
        || std::env::args().any(|a| a == "--smoke-test") {
        return Ok(false);
    }
    let updater = app.updater_builder().timeout(Duration::from_secs(120)).build().map_err(|e| e.to_string())?;
    let update = tokio::time::timeout(Duration::from_secs(5), updater.check()).await
        .map_err(|_| "Tempo de consulta excedido")?.map_err(|e| e.to_string())?;
    if let Some(update) = update {
        let _ = progress.send(format!("Baixando IAMaster v{}…", update.version));
        update.download_and_install(|_, _| {}, || { let _ = progress.send("Verificando atualização…".into()); })
            .await.map_err(|e| e.to_string())?;
    }
    Ok(true)
}
pub mod engines;
pub mod higgsfield;
pub mod media;
pub mod model;
pub mod providers;
pub mod router;
pub mod store;
pub mod voice;

use tauri::{Emitter, Manager};

#[tauri::command]
async fn pc_hardware(window: tauri::WebviewWindow) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    read_hardware().await
}

async fn read_hardware()->Result<serde_json::Value,String>{
    let root = std::env::var_os("SystemRoot").ok_or("Windows indisponível.")?;
    let shell = std::path::PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut command = tokio::process::Command::new(shell);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command.kill_on_drop(true).args(["-NoProfile", "-NonInteractive", "-Command", include_str!("hardware.ps1")]);
    let output = tokio::time::timeout(std::time::Duration::from_secs(15), command.output())
        .await.map_err(|_| "Tempo de leitura excedido.")?.map_err(|_| "PowerShell indisponível.")?;
    serde_json::from_slice(&output.stdout).map_err(|_| "Falha na leitura do hardware.".into())
}

/// `path` vazio só consulta; "default" volta à pasta padrão. `active` é a pasta que o Ollama informa usar.
#[tauri::command]
async fn ollama_folder(window: tauri::WebviewWindow, path: String, copy: bool) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    let active = providers::ollama::folder().await;
    let mut info = folder_script(include_str!("ollama_folder.ps1"), &path, active.as_deref(), copy).await?;
    info["active"] = active.into();
    Ok(info)
}

async fn folder_script(script: &str, path: &str, from: Option<&str>, copy: bool) -> Result<serde_json::Value, String> {
    let root = std::env::var_os("SystemRoot").ok_or("Windows indisponível.")?;
    let shell = std::path::PathBuf::from(root).join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut command = tokio::process::Command::new(shell);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command.kill_on_drop(true).args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("IAM_PATH", path).env("IAM_FROM", from.unwrap_or_default()).env("IAM_COPY", if copy { "1" } else { "0" });
    let output = command.output().await.map_err(|_| "PowerShell indisponível.")?;
    let info: serde_json::Value = serde_json::from_slice(&output.stdout).map_err(|_| "Não foi possível ler a pasta dos modelos.")?;
    match info["error"].as_str() { Some(error) => Err(error.into()), None => Ok(info) }
}

#[cfg(all(test, windows))]
#[tokio::test]
async fn model_folder_copies_without_touching_the_original() {
    // Escopo do processo: o teste não altera a variável do usuário.
    let script = include_str!("ollama_folder.ps1").replace("'User'", "'Process'");
    let root = tempfile::tempdir().unwrap();
    let (from, to) = (root.path().join("atual"), root.path().join("nova pasta ção"));
    std::fs::create_dir_all(from.join("blobs")).unwrap();
    std::fs::write(from.join("blobs/sha256-a"), "modelo").unwrap();
    std::fs::write(from.join("blobs/sha256-b-partial"), "x").unwrap();
    let (source, target) = (from.to_str().unwrap(), to.to_str().unwrap());
    let info = folder_script(&script, target, Some(source), true).await.unwrap();
    let configured = std::path::Path::new(info["configured"].as_str().unwrap());
    assert_eq!(configured.canonicalize().unwrap(), to.canonicalize().unwrap());
    assert_eq!(std::fs::read(to.join("blobs/sha256-a")).unwrap(), b"modelo");
    assert!(!to.join("blobs/sha256-b-partial").exists());
    assert!(from.join("blobs/sha256-a").exists());
    let inside = from.join("dentro");
    assert!(folder_script(&script, inside.to_str().unwrap(), Some(source), true).await.is_err());
    assert!(folder_script(&script, r"\\servidor\pasta", Some(source), false).await.is_err());
}

#[tauri::command]
async fn ollama_download(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    open::that("https://ollama.com/download/windows").map_err(|_| "Abra https://ollama.com/download/windows".into())
}

#[tauri::command]
async fn comfyui_download(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    open::that("https://comfy.org/download").map_err(|_| "Abra https://comfy.org/download".into())
}

#[tauri::command]
async fn ollama_install(window: tauri::WebviewWindow, core: tauri::State<'_, core::Handle>, model: String, guide_run: String, progress: tauri::ipc::Channel<String>) -> Result<(), String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    let mut reply = core.command(model::Command::State).await;
    let state: model::State = serde_json::from_value(reply["state"].take()).map_err(|_| "Estado indisponível.")?;
    if !providers::ollama::guided(&state, &guide_run, &model) {
        return Err("Conclua a orientação com sua assinatura para este modelo.".into());
    }
    providers::ollama::pull(&model, |status| { let _ = progress.send(status); }).await
}

#[tauri::command]
async fn iamaster_media_import(window: tauri::WebviewWindow, core: tauri::State<'_, core::Handle>, request: tauri::ipc::Request<'_>) -> Result<serde_json::Value, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    let header = |key| request.headers().get(key).and_then(|v| v.to_str().ok()).map(str::to_owned).ok_or_else(|| "Metadados de mídia inválidos.".to_string());
    let conversation = header("x-conversation-id")?; model::valid_id(&conversation)?;
    let kind = header("x-media-kind")?; let name = header("x-media-name")?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("A mídia deve ser enviada por canal binário.".into()); };
    if bytes.is_empty() || bytes.len() > media::MAX_AUDIO_BYTES { return Err("Mídia vazia ou com tamanho excessivo.".into()); }
    if kind == "voice" {
        // Finalized utterance of the active voice session; the core decides whether it may be sent.
        let session = header("x-voice-session")?; model::valid_id(&session)?;
        let speech_end_at = request.headers().get("x-voice-speech-end").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<i64>().ok());
        let review = request.headers().get("x-voice-review").is_some_and(|v| v.as_bytes() == b"1");
        let _ = name;
        return Ok(core.import_voice(session, conversation, speech_end_at, review, bytes.clone()).await);
    }
    Ok(core.import_media(conversation, kind, name, bytes.clone()).await)
}

#[tauri::command]
async fn iamaster_media_read(window: tauri::WebviewWindow, core: tauri::State<'_, core::Handle>, id: String, thumbnail: bool) -> Result<tauri::ipc::Response, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    model::valid_id(&id)?;
    core.read_media(id, thumbnail).await.map(tauri::ipc::Response::new)
}

/// Vídeo de um cartão desta conversa, para tocar no chat.
#[tauri::command]
async fn video_read(window: tauri::WebviewWindow, core: tauri::State<'_, core::Handle>, id: String) -> Result<tauri::ipc::Response, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    model::valid_id(&id)?;
    let path = match core.video_file(id.clone()).await { Ok(path) => path, Err(_) => core.flow_file(id).await? };
    let gone = |_| "O vídeo não está mais nesta pasta.".to_string();
    if tokio::fs::metadata(&path).await.map_err(gone)?.len() > 400 * 1024 * 1024 { return Err("Vídeo grande demais para tocar aqui. Abra pela pasta.".into()); }
    tokio::fs::read(&path).await.map(tauri::ipc::Response::new).map_err(gone)
}

#[tauri::command]
async fn higgsfield_login(window: tauri::WebviewWindow) -> Result<(), String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    higgsfield::login().await
}

#[tauri::command]
async fn harness_pick_folder(window: tauri::WebviewWindow) -> Result<Option<String>, String> {
    if window.label() != "main" { return Err("Janela não autorizada.".into()); }
    tokio::task::spawn_blocking(|| rfd::FileDialog::new().set_title("Escolher pasta").pick_folder().map(|p|p.to_string_lossy().into_owned()))
        .await.map_err(|_| "Não foi possível abrir o seletor de pastas.".to_string())
}

#[tauri::command]
async fn iamaster_command(
    window: tauri::WebviewWindow,
    core: tauri::State<'_, core::Handle>,
    command: model::Command,
) -> Result<serde_json::Value, String> {
    if window.label() != "main" {
        return Err("Janela não autorizada.".into());
    }
    Ok(core.command(command).await)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let root = match std::env::var_os("IAMASTER_DATA_DIR") {
                Some(path) => {
                    let path = std::path::PathBuf::from(path);
                    if !path.is_absolute() {
                        return Err("IAMASTER_DATA_DIR deve ser um caminho absoluto.".into());
                    }
                    path
                }
                None => app.path().app_local_data_dir()?,
            };
            let handle = app.handle().clone();
            // Com dados separados (testes), os vídeos também ficam separados.
            let videos = match std::env::var_os("IAMASTER_DATA_DIR") {
                Some(_) => root.join("videos"),
                None => app.path().video_dir().unwrap_or_else(|_| root.join("videos")).join("IAMaster"),
            };
            // O Chrome salva sempre na pasta real do usuário; daqui só se lê.
            let downloads = std::env::var_os("IAMASTER_DOWNLOADS_DIR").map(std::path::PathBuf::from)
                .or_else(|| app.path().download_dir().ok()).unwrap_or_else(|| root.join("downloads"));
            app.manage(core::start(root, downloads, videos, move || {
                let _ = handle.emit_to("main", "iamaster:change", ());
            })?);
            if !cfg!(debug_assertions) || !std::env::args().any(|a| a == "--smoke-test") {
                app.get_webview_window("main").ok_or("Janela principal ausente.")?.show()?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![startup_update, video_read, higgsfield_login, harness_pick_folder, harness_tools::harness_tool, catalog::community_models, catalog::open_model_page, catalog::ollama_catalog, catalog::ollama_size, pc_hardware, ollama_install, ollama_folder, ollama_download, comfyui_download, iamaster_command, iamaster_media_import, iamaster_media_read])
        .build(tauri::generate_context!())
        .expect("Não foi possível iniciar IAMaster")
        .run(|handle, event| {
            if let tauri::RunEvent::ExitRequested { .. } = event {
                // Às vezes o encerramento trava depois que a janela some e o processo ficava preso, sem janela.
                #[cfg(windows)]
                std::thread::spawn(|| {
                    use windows::Win32::System::Threading::{GetCurrentProcess, TerminateProcess};
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    let _ = unsafe { TerminateProcess(GetCurrentProcess(), 0) };
                });
                if let Some(core) = handle.try_state::<core::Handle>() {
                    let _ = core.tx.try_send(core::Event::Stop);
                }
            }
        });
}
