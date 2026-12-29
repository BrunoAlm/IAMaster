use crate::model::*;
use image::{ImageFormat, ImageReader};
use sha2::{Digest, Sha256};
use std::{fs::{self, File, OpenOptions}, io::{Cursor, Read, Write}, path::{Component, Path, PathBuf}};

pub const MAX_IMAGE_BYTES: usize = 12 * 1024 * 1024;
pub const MAX_AUDIO_BYTES: usize = 32 * 1024 * 1024;
pub const MAX_IMAGES: usize = 4;
pub const MAX_PIXELS: u64 = 16_000_000;

#[derive(Clone)]
pub struct MediaStore { root: PathBuf }
impl MediaStore {
    pub fn new(data: &Path) -> Result<Self, String> {
        let root = data.join("media");
        fs::create_dir_all(&root).map_err(|_| "Não foi possível preparar as mídias locais.")?;
        Ok(Self { root: fs::canonicalize(root).map_err(|_| "Diretório de mídias indisponível.")? })
    }
    pub fn import(&self, bytes: &[u8], kind: &str, name: &str, origin: &str) -> Result<MediaAsset, String> {
        let mut asset = MediaAsset { id: id(), kind: kind.into(), mime: String::new(), extension: String::new(),
            name: Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or("Mídia").chars().filter(|c| !c.is_control()).take(120).collect(),
            bytes: bytes.len() as u64, sha256: digest(bytes), width: None, height: None, duration_ms: None,
            origin: origin.into(), transcript: None, transcription_error: None, created_at: now() };
        let thumbnail = match kind {
            "image" => {
                if bytes.is_empty() || bytes.len() > MAX_IMAGE_BYTES { return Err("Cada imagem deve ter no máximo 12 MiB.".into()); }
                let format = image::guess_format(bytes).map_err(|_| "Imagem inválida. Use PNG, JPEG ou WebP estático.")?;
                let (mime, extension) = match format { ImageFormat::Png => ("image/png", "png"), ImageFormat::Jpeg => ("image/jpeg", "jpg"), ImageFormat::WebP => ("image/webp", "webp"), _ => return Err("Use PNG, JPEG ou WebP estático. SVG e GIF não são aceitos.".into()) };
                if format == ImageFormat::WebP && image::codecs::webp::WebPDecoder::new(Cursor::new(bytes)).map_err(|_| "WebP inválido.")?.has_animation() { return Err("Imagens animadas não são aceitas.".into()); }
                if format == ImageFormat::Png && animated_png(bytes)? { return Err("Imagens animadas não são aceitas.".into()); }
                let mut reader = ImageReader::with_format(Cursor::new(bytes), format);
                let mut limits = image::Limits::default(); limits.max_image_width = Some(8192); limits.max_image_height = Some(8192); limits.max_alloc = Some(80 * 1024 * 1024); reader.limits(limits);
                let decoded = reader.decode().map_err(|_| "Imagem inválida ou com dimensões excessivas.")?;
                if u64::from(decoded.width()) * u64::from(decoded.height()) > MAX_PIXELS { return Err("A imagem deve ter no máximo 16 megapixels.".into()); }
                asset.width = Some(decoded.width()); asset.height = Some(decoded.height()); asset.mime = mime.into(); asset.extension = extension.into();
                let mut thumb = Cursor::new(Vec::new()); decoded.thumbnail(360, 240).write_to(&mut thumb, ImageFormat::Png).map_err(|_| "Não foi possível criar a miniatura.")?;
                Some(thumb.into_inner())
            }
            "audio" => {
                if bytes.is_empty() || bytes.len() > MAX_AUDIO_BYTES { return Err("Áudio excede o limite local de 32 MiB.".into()); }
                let wav = hound::WavReader::new(Cursor::new(bytes)).map_err(|_| "Gravação WAV inválida.")?;
                let spec = wav.spec();
                if spec.channels != 1 || spec.bits_per_sample != 16 || spec.sample_format != hound::SampleFormat::Int || !(8_000..=48_000).contains(&spec.sample_rate) { return Err("O áudio precisa ser WAV PCM mono de 16 bits.".into()); }
                let duration = u64::from(wav.duration()) * 1000 / u64::from(spec.sample_rate);
                let max = if origin == "speech" { 30 * 60_000 } else { 300_000 };
                if duration == 0 || duration > max { return Err("Gravação inválida. O limite do microfone é de cinco minutos.".into()); }
                if wav.into_samples::<i16>().any(|sample| sample.is_err()) { return Err("Áudio truncado ou inválido.".into()); }
                asset.mime = "audio/wav".into(); asset.extension = "wav".into(); asset.duration_ms = Some(duration);
                None
            }
            "file" if origin=="library" && !bytes.is_empty() && bytes.len()<=MAX_AUDIO_BYTES => {
                asset.extension="bin".into();
                asset.mime="application/octet-stream".into();
                None
            }
            _ => return Err("Tipo de mídia inválido.".into()),
        };
        let path = self.path(&asset)?;
        atomic_file(&path, bytes)?;
        if let Some(thumb) = thumbnail {
            if let Err(error) = atomic_file(&self.root.join(format!("{}.thumb.png", asset.id)), &thumb) { let _ = fs::remove_file(path); return Err(error); }
        }
        Ok(asset)
    }
    pub fn path(&self, asset: &MediaAsset) -> Result<PathBuf, String> {
        valid_id(&asset.id)?;
        if !["png", "jpg", "webp", "wav", "bin"].contains(&asset.extension.as_str()) { return Err("Referência de mídia inválida.".into()); }
        Ok(self.root.join(format!("{}.{}", asset.id, asset.extension)))
    }
    pub fn read(&self, asset: &MediaAsset, thumbnail: bool) -> Result<Vec<u8>, String> {
        let path = if thumbnail && asset.kind == "image" { valid_id(&asset.id)?; self.root.join(format!("{}.thumb.png", asset.id)) } else { self.path(asset)? };
        let canonical = fs::canonicalize(&path).map_err(|_| "Mídia ausente. O restante da conversa foi preservado.")?;
        if !canonical.starts_with(&self.root) { return Err("Referência de mídia fora do diretório local.".into()); }
        let mut bytes = Vec::new();
        File::open(canonical).map_err(|_| "Não foi possível abrir a mídia.")?.take(MAX_AUDIO_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|_| "Não foi possível ler a mídia.")?;
        if bytes.len() > MAX_AUDIO_BYTES { return Err("Mídia excede o limite permitido.".into()); }
        Ok(bytes)
    }
    pub fn remove(&self, asset: &MediaAsset) -> Result<(), String> {
        for path in [self.path(asset)?, self.root.join(format!("{}.thumb.png", asset.id))] {
            match fs::remove_file(path) { Ok(()) => {}, Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}, Err(_) => return Err("Não foi possível remover uma mídia sem referências.".into()) }
        }
        Ok(())
    }
    pub fn save_dialog(&self, asset: &MediaAsset) -> Result<(), String> {
        if asset.kind=="file" {
            if let Some(path)=rfd::FileDialog::new().set_file_name(&asset.name).save_file(){
                fs::write(path,self.read(asset,false)?).map_err(|_|"Não foi possível exportar o arquivo.")?;
            }
            return Ok(())
        }
        let path = rfd::FileDialog::new().set_file_name(format!("{}.{}", asset.id, asset.extension)).add_filter("Mídia", &[&asset.extension]).save_file();
        if let Some(path) = path { fs::write(path, self.read(asset, false)?).map_err(|_| "Não foi possível salvar a mídia.")?; }
        Ok(())
    }
    pub fn copy_image(&self, asset: &MediaAsset) -> Result<(), String> {
        if asset.kind != "image" { return Err("Somente imagens podem ser copiadas para a área de transferência.".into()); }
        let img = image::load_from_memory(&self.read(asset, false)?).map_err(|_| "Imagem inválida.")?.to_rgba8();
        let data = arboard::ImageData { width: img.width() as usize, height: img.height() as usize, bytes: std::borrow::Cow::Owned(img.into_raw()) };
        arboard::Clipboard::new().and_then(|mut clipboard| clipboard.set_image(data)).map_err(|_| "Não foi possível copiar a imagem.".into())
    }
}
pub fn digest(bytes: &[u8]) -> String { format!("{:x}", Sha256::digest(bytes)) }
pub fn atomic_file(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = path.parent().ok_or("Caminho de mídia inválido.")?;
    let temp = parent.join(format!(".{}.partial", id()));
    let result = (|| -> Result<(), String> {
        let mut file = OpenOptions::new().create_new(true).write(true).open(&temp).map_err(|_| "Não foi possível gravar a mídia.")?;
        file.write_all(bytes).and_then(|_| file.sync_all()).map_err(|_| "Não foi possível concluir a mídia.")?;
        fs::rename(&temp, path).map_err(|_| "Não foi possível concluir a mídia.".to_string())
    })();
    if result.is_err() { let _ = fs::remove_file(temp); }
    result
}
fn animated_png(bytes: &[u8]) -> Result<bool, String> {
    let mut offset = 8usize;
    while offset.checked_add(12).is_some_and(|end| end <= bytes.len()) {
        let size = u32::from_be_bytes(bytes[offset..offset + 4].try_into().map_err(|_| "PNG inválido.")?) as usize;
        if &bytes[offset + 4..offset + 8] == b"acTL" { return Ok(true); }
        offset = offset.checked_add(size).and_then(|n| n.checked_add(12)).ok_or("PNG inválido.")?;
        if offset > bytes.len() { return Err("PNG truncado.".into()); }
    }
    Ok(false)
}

pub fn export_conversation(store: &MediaStore, state: &State, chat_id: &str) -> Result<(), String> {
    let chat = state.conversations.iter().find(|c| c.id == chat_id).ok_or("Conversa não encontrada.")?;
    let Some(parent) = rfd::FileDialog::new().set_title("Escolher pasta para exportar a conversa").pick_folder() else { return Ok(()); };
    let destination = parent.join(format!("IAMaster-{}", id())); fs::create_dir(&destination).map_err(|_| "Não foi possível criar a pasta de exportação.")?;
    let media_dir = destination.join("media"); fs::create_dir(&media_dir).map_err(|_| "Não foi possível criar a pasta de mídias.")?;
    let messages: Vec<_> = state.messages.iter().filter(|m| m.conversation_id == chat_id).collect();
    let mut ids = std::collections::HashSet::new();
    for m in &messages { ids.extend(m.media_ids.iter().cloned()); if let Some(s) = &m.speech { ids.insert(s.media_id.clone()); } }
    let mut exported = Vec::new(); let mut missing = Vec::new();
    for id in ids {
        if let Some(a) = state.media.iter().find(|a| a.id == id) {
            match store.read(a, false) {
                Ok(bytes) => { fs::write(media_dir.join(format!("{}.{}", a.id, a.extension)), bytes).map_err(|_| "Falha ao exportar a mídia.")?; exported.push(a); }
                Err(_) => missing.push(id),
            }
        } else { missing.push(id); }
    }
    let mut md = format!("# {}\n\n", chat.title.replace(['\r', '\n'], " "));
    for m in &messages {
        md.push_str(&format!("## {}\n\n{}\n\n", if m.role == "user" { "Você" } else { "Assistente" }, m.text));
        for id in m.media_ids.iter().chain(m.speech.iter().map(|s| &s.media_id)) {
            if let Some(a) = exported.iter().find(|a| &a.id == id) {
                md.push_str(&format!("{}[{}](media/{}.{})\n\n", if a.kind == "image" { "!" } else { "" }, if a.kind == "image" { "Imagem" } else { "Áudio local" }, a.id, a.extension));
            } else { md.push_str("Mídia ausente; conteúdo textual preservado.\n\n"); }
        }
    }
    let report = serde_json::json!({"formatVersion":2,"title":chat.title,"provider":chat.provider,"model":chat.model,"messages":messages,"media":exported,"missingMedia":missing,
        "runs":state.runs.iter().filter(|r| r.conversation_id == chat_id).collect::<Vec<_>>()});
    fs::write(destination.join("conversation.md"), md).map_err(|_| "Falha ao exportar Markdown.")?;
    fs::write(destination.join("conversation.json"), serde_json::to_vec_pretty(&report).map_err(|_| "Falha ao preparar a exportação.")?).map_err(|_| "Falha ao exportar JSON.")?;
    Ok(())
}

pub fn safe_relative(path: &Path) -> bool {
    !path.as_os_str().is_empty() && path.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}
