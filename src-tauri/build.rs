fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["startup_update", "video_read", "higgsfield_login", "harness_pick_folder", "harness_tool", "community_models", "open_model_page", "ollama_catalog", "ollama_size", "pc_hardware", "ollama_download", "ollama_install", "ollama_folder", "comfyui_download", "iamaster_command", "iamaster_media_import", "iamaster_media_read"])),
    )
    .expect("Não foi possível gerar as permissões do IAMaster");
}
