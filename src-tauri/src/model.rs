use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Codex,
    Claude,
    Ollama,
    /// Somente geração de imagens; não conversa.
    Comfyui,
}
impl Provider {
    pub fn name(&self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
            Self::Ollama => "ollama",
            Self::Comfyui => "comfyui",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    pub source: String,
    #[serde(default)]
    pub input_modalities: Vec<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quota {
    pub bucket: String,
    pub window: String,
    pub used_percent: Option<f64>,
    pub resets_at: Option<i64>,
    pub observed_at: i64,
    pub source: String,
    #[serde(default)]
    pub blocked: bool,
}
impl Quota {
    pub fn exhausted(&self, at: i64) -> bool {
        (self.blocked || self.used_percent.is_some_and(|p| p >= 100.0))
            && self.resets_at.is_none_or(|t| t > at)
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Account {
    pub id: String,
    pub provider: Provider,
    pub name: String,
    pub identity: Option<String>,
    pub plan: Option<String>,
    pub connected: bool,
    pub paused: bool,
    pub priority: i32,
    pub group: Option<String>,
    pub models: Vec<Model>,
    pub quotas: Vec<Quota>,
    pub problem: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<ImageSettings>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct ImageSettings {
    /// Ausente: procura nas portas padrão.
    pub port: Option<u16>,
    /// Vazio: usa o primeiro modelo disponível.
    pub checkpoint: String,
    /// auto | sd15 | sdxl
    pub family: String,
    /// square | portrait | landscape
    pub format: String,
    pub negative: String,
    /// Zero: valor recomendado.
    pub steps: u32,
    pub cfg: f64,
}
impl Default for ImageSettings {
    fn default() -> Self {
        Self { port: None, checkpoint: String::new(), family: "auto".into(), format: "square".into(), negative: String::new(), steps: 0, cfg: 0.0 }
    }
}
impl ImageSettings {
    pub fn validate(&self) -> Result<(), String> {
        text(&self.checkpoint, 400, true)?;
        text(&self.negative, 4_000, true)?;
        if self.port == Some(0) { return Err("Informe uma porta entre 1 e 65535.".into()); }
        if !["auto", "sd15", "sdxl"].contains(&self.family.as_str()) || !["square", "portrait", "landscape"].contains(&self.format.as_str()) {
            return Err("Tipo ou formato de imagem inválido.".into());
        }
        if self.steps > 100 || !(0.0..=30.0).contains(&self.cfg) { return Err("Use até 100 passos e CFG de 0 a 30.".into()); }
        Ok(())
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Binding {
    pub account_id: String,
    pub provider: Provider,
    pub model: String,
    pub session_id: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FallbackTarget {
    pub account_id: String,
    pub model: String,
    pub identity: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Relay {
    // In-memory evidence for this turn only. Never accept it from a client.
    #[serde(skip)]
    pub spent: std::collections::HashMap<String, Vec<Quota>>,
    #[serde(default)]
    pub transcripts: bool,
    #[serde(default)]
    pub images: bool,
    pub margin: u8,
    pub targets: Vec<FallbackTarget>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conversation {
    #[serde(default)]
    pub workspace: Workspace,
    #[serde(default)]
    pub relay: Option<Relay>,
    pub id: String,
    pub title: String,
    pub draft: String,
    pub provider: Provider,
    pub model: String,
    pub account_id: Option<String>,
    pub binding: Option<Binding>,
    pub updated_at: i64,
    #[serde(default)]
    pub draft_media: Vec<String>,
    #[serde(default)]
    pub auto_read: bool,
    #[serde(default)]
    pub brainstorm: bool,
    #[serde(default)]
    pub last_folder: Option<String>,
    /// Permite que o modelo principal delegue partes ao Ollama deste PC.
    #[serde(default = "enabled")]
    pub local_help: bool,
    /// O Claude desta conversa pode usar o Chrome para preparar vídeos no Flow.
    #[serde(default)]
    pub google_flow: bool,
    /// Etapas montadas pelo usuário nesta conversa.
    #[serde(default)]
    pub flow: Option<Flow>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flow {
    pub goal: String, pub folder: String, pub steps: Vec<FlowStep>,
    /// Correções permitidas e já usadas.
    pub limit: u8, pub corrections: u8,
    pub at: usize,
    /// running | done | stopped | cancelled | interrupted
    pub status: String,
    pub notice: Option<String>,
    pub problems: Vec<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlowStep {
    pub account_id: String, pub identity: Option<String>, pub model: String,
    /// create | execute | review
    pub role: String, pub task: String,
    /// Última execução e última execução concluída.
    pub run: Option<String>, pub answer: Option<String>,
}
/// Decisão do usuário sobre a etapa parada: repetir, considerar concluída ou devolver para correção.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FlowAction { Repeat, Accept, Return }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewFlow { pub goal: String, pub folder: String, pub limit: u8, pub steps: Vec<NewFlowStep> }
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NewFlowStep { pub account_id: String, pub model: String, pub role: String, pub task: String }
fn enabled() -> bool { true }
impl Conversation {
    pub fn new() -> Self {
        Self {
            id: id(),
            title: "Nova conversa".into(),
            workspace: Workspace::default(),
            relay: None,
            draft: String::new(),
            provider: Provider::Codex,
            model: String::new(),
            account_id: None,
            binding: None,
            updated_at: now(),
            draft_media: vec![],
            auto_read: false,
            brainstorm: false,
            last_folder: None,
            local_help: true,
            google_flow: false,
            flow: None,
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub text: String,
    pub created_at: i64,
    pub run_id: Option<String>,
    #[serde(default)]
    pub media_ids: Vec<String>,
    #[serde(default)]
    pub speech: Option<SpeechOutput>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video: Option<Box<VideoCard>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub google_flow: Option<Box<GoogleFlowCard>>,
}
/// Pedido de vídeo no Higgsfield. `cost` só vale para o modelo e as opções gravados aqui.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VideoCard {
    pub prompt: String,
    pub model: String,
    pub options: std::collections::BTreeMap<String, String>,
    /// ready, pricing, sending, uncertain, checking, missing, generating, completed ou failed.
    pub status: String,
    pub cost: Option<f64>,
    pub job: Option<String>,
    /// Pedidos anteriores deste cartão.
    pub past: Vec<String>,
    pub file: Option<String>,
    pub error: Option<String>,
    pub note: Option<String>,
    /// "install", "login" ou "space".
    pub needs: Option<String>,
    /// Espaço do Higgsfield que paga. O preço só vale para ele, e o pedido continua nele até o fim.
    pub space: Option<String>,
    /// A pessoa escolheu este espaço. Vale como sugestão para os próximos cartões.
    pub space_picked: bool,
    pub spaces: Vec<VideoSpace>,
}
/// Espaço de trabalho da conta do Higgsfield.
#[derive(Clone, Debug, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct VideoSpace {
    pub id: String,
    pub name: Option<String>,
    pub plan: Option<String>,
    pub credits: Option<f64>,
    /// Selecionado no programa do Higgsfield, fora do IAMaster.
    pub selected: bool,
}
/// Vídeo preparado no Google Flow, à espera do clique do usuário.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GoogleFlowCard {
    pub scene: String,
    pub model: String,
    pub duration: String,
    pub resolution: String,
    pub credits: f64,
    pub page: Option<String>,
    /// ready, generating, uncertain, stopped, missing ou completed.
    pub status: String,
    /// Autorização de uso único; some no clique.
    pub code: Option<String>,
    pub run: Option<String>,
    pub sent: bool,
    pub approved_at: i64,
    pub download: Option<String>,
    pub file: Option<String>,
    pub note: Option<String>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Run {
    #[serde(default)]
    pub context: ContextLog,
    #[serde(default)]
    pub preparing_handoff: bool,
    #[serde(default)]
    pub checkpoint: Option<String>,
    #[serde(default)]
    pub handoffs: Vec<String>,
    pub id: String,
    pub conversation_id: String,
    pub account_id: Option<String>,
    pub model: String,
    pub reported_model: Option<String>,
    pub status: String,
    pub error: Option<String>,
    pub created_at: i64,
    #[serde(default)]
    pub generate_image: bool,
    #[serde(default)]
    pub image_status: Option<String>,
    /// Gerada no ComfyUI deste PC. Fica fora do histórico enviado aos modelos de conversa.
    #[serde(default)]
    pub local_image: bool,
    /// Enviada pelo usuário direto ao Ollama, sem passar pelo modelo da conversa.
    #[serde(default)]
    pub local_helper: bool,
    /// Etapa de um fluxo. Não altera a sessão, a conta nem o modelo da conversa.
    #[serde(default)]
    pub step: bool,
}
impl Run {
    pub fn active(&self) -> bool {
        self.status == "queued" || self.status == "running"
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginAttempt {
    pub account_id: String,
    pub provider: Provider,
    pub phase: String,
    pub started_at: i64,
    pub expires_at: i64,
    pub can_copy_link: bool,
}
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    #[serde(default)]
    pub entries: Vec<Entry>,
    #[serde(default)]
    pub revisions: Vec<Entry>,
    pub accounts: Vec<Account>,
    pub conversations: Vec<Conversation>,
    pub messages: Vec<Message>,
    pub runs: Vec<Run>,
    pub login: Option<LoginAttempt>,
    #[serde(default)]
    pub media: Vec<MediaAsset>,
    #[serde(default)]
    pub engines: Vec<EngineStatus>,
    #[serde(default)]
    pub jobs: Vec<MediaJob>,
    #[serde(default)]
    pub preview_speech: Option<String>,
    #[serde(default)]
    pub voice_sessions: Vec<VoiceSession>,
    #[serde(default)]
    pub diagnostics: Option<Diagnostics>,
}

/// Times are epoch milliseconds measured by the app. Absent values were not observed.
#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTiming {
    pub speech_end_at: Option<i64>, pub received_at: Option<i64>, pub transcribed_at: Option<i64>,
    pub sent_at: Option<i64>, pub first_chunk_at: Option<i64>, pub first_audio_at: Option<i64>,
    pub interrupt_requested_at: Option<i64>, pub audio_stopped_at: Option<i64>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceChunk {
    pub index: u32, pub text: String, pub media_id: Option<String>,
    /// queued | ready | played | skipped | failed
    pub status: String,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTurn {
    pub id: String, pub media_id: String, pub transcript: Option<String>, pub run_id: Option<String>,
    /// transcribing | held | sent | responding | completed | interrupted | failed | review
    pub status: String,
    pub error: Option<String>,
    #[serde(default)]
    pub chunks: Vec<VoiceChunk>,
    /// Byte offset of the answer text already split into narration chunks.
    #[serde(default)]
    pub chunked_bytes: usize,
    #[serde(default)]
    pub chunk_in_code: bool,
    /// Narration stopped by pause or interruption; later deltas are not narrated.
    #[serde(default)]
    pub silenced: bool,
    #[serde(default)]
    pub timing: VoiceTiming,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSession {
    pub id: String, pub conversation_id: String,
    /// active | paused | ended. Never restored as active after a restart.
    pub status: String,
    pub pause_reason: Option<String>, pub end_reason: Option<String>,
    pub started_at: i64, pub ended_at: Option<i64>,
    #[serde(default)]
    pub turns: Vec<VoiceTurn>,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Diagnostics {
    pub checked_at: i64, pub webview: Option<String>, pub codex: Option<String>, pub claude: Option<String>,
    pub stt: bool, pub tts: bool, pub os: String, pub app_version: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaAsset {
    pub id: String, pub kind: String, pub mime: String, pub extension: String,
    pub name: String, pub bytes: u64, pub sha256: String,
    pub width: Option<u32>, pub height: Option<u32>, pub duration_ms: Option<u64>,
    pub origin: String, pub transcript: Option<String>, pub transcription_error: Option<String>,
    pub created_at: i64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechOutput {
    pub media_id: String, pub voice: String, pub speed: f32, pub text_hash: String,
    pub engine: String, pub omitted_code: bool,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub id: String, pub name: String, pub installed: bool, pub download_bytes: u64,
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaJob {
    pub id: String, pub kind: String, pub target_id: String, pub conversation_id: Option<String>,
    pub status: String, pub completed_bytes: u64, pub total_bytes: Option<u64>, pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", deny_unknown_fields)]
pub enum Command {
    #[serde(skip)]
    ToolAudit { event: Entry },
    #[serde(rename = "harness.history")]
    History { project: String },
    #[serde(rename = "harness.save")]
    SaveEntry { entry: Entry },
    #[serde(rename = "harness.undoLearning")]
    UndoLearning { project: String, ids: Vec<String> },
    #[serde(rename = "harness.forget")]
    Forget { id: String, revision: u64 },
    #[serde(rename = "harness.chat")]
    Workspace { id: String, workspace: Workspace },
    #[serde(rename = "conversation.relay")]
    Relay { id: String, relay: Option<Relay> },
    #[serde(rename = "state")]
    State,
    #[serde(rename = "account.create")]
    CreateAccount { input: NewAccount },
    #[serde(rename = "account.refresh")]
    Refresh { id: String },
    #[serde(rename = "account.login")]
    Login { id: String },
    #[serde(rename = "account.login.copy")]
    CopyLogin { id: String },
    #[serde(rename = "account.login.open")]
    OpenLogin { id: String },
    #[serde(rename = "account.login.cancel")]
    CancelLogin { id: String },
    #[serde(rename = "account.logout")]
    Logout { id: String },
    #[serde(rename = "account.patch")]
    PatchAccount { id: String, patch: AccountPatch },
    #[serde(rename = "conversation.create")]
    CreateConversation,
    #[serde(rename = "conversation.draft")]
    Draft { id: String, text: String },
    #[serde(rename = "conversation.rename")]
    Rename { id: String, title: String },
    #[serde(rename = "conversation.delete")]
    Delete { id: String },
    #[serde(rename = "conversation.select")]
    Select { id: String, selection: Selection },
    #[serde(rename = "send")]
    Send { input: SendRequest },
    #[serde(rename = "cancel")]
    Cancel { id: String },
    #[serde(rename = "media.attach")]
    AttachMedia { id: String, #[serde(rename = "mediaId")] media_id: String },
    #[serde(rename = "media.detach")]
    DetachMedia { id: String, #[serde(rename = "mediaId")] media_id: String },
    #[serde(rename = "media.save")]
    SaveMedia { id: String },
    #[serde(rename = "media.copy")]
    CopyMedia { id: String },
    #[serde(rename = "media.transcribe")]
    Transcribe { id: String, #[serde(rename = "conversationId")] conversation_id: String },
    #[serde(rename = "speech.start")]
    Speak { id: String, speed: f32, voice: String },
    #[serde(rename = "speech.preview")]
    PreviewSpeech { speed: f32, voice: String },
    #[serde(rename = "conversation.autoRead")]
    AutoRead { id: String, enabled: bool },
    #[serde(rename = "conversation.export")]
    Export { id: String },
    #[serde(rename = "engine.install")]
    InstallEngine { id: String },
    #[serde(rename = "engine.remove")]
    RemoveEngine { id: String },
    #[serde(rename = "media.cancel")]
    CancelMediaJob { id: String },
    #[serde(rename = "conversation.localHelp")]
    LocalHelp { id: String, enabled: bool },
    #[serde(rename = "flow.start")]
    FlowStart { id: String, flow: NewFlow },
    #[serde(rename = "flow.resume")]
    FlowResume { id: String, action: FlowAction },
    #[serde(rename = "flow.close")]
    FlowClose { id: String },
    #[serde(rename = "conversation.brainstorm")]
    Brainstorm { id: String, enabled: bool },
    #[serde(rename = "voice.start")]
    VoiceStart { id: String, speed: f32, voice: String },
    #[serde(rename = "voice.pause")]
    VoicePause { id: String },
    #[serde(rename = "voice.resume")]
    VoiceResume { id: String },
    #[serde(rename = "voice.stop")]
    VoiceStop { id: String, reason: String },
    #[serde(rename = "voice.interrupt")]
    VoiceInterrupt { id: String, #[serde(rename = "audioStoppedAt")] audio_stopped_at: Option<i64> },
    #[serde(rename = "voice.played")]
    VoicePlayed { id: String, #[serde(rename = "turnId")] turn_id: String, index: u32 },
    #[serde(rename = "diagnostics")]
    Diagnostics,
    #[serde(rename = "video.create")]
    CreateVideo { id: String, prompt: String },
    #[serde(rename = "video.price")]
    PriceVideo { id: String, model: String, options: std::collections::BTreeMap<String, String>, #[serde(default)] space: Option<String> },
    #[serde(rename = "video.generate")]
    GenerateVideo { id: String, cost: f64, space: String },
    #[serde(rename = "video.check")]
    CheckVideo { id: String },
    #[serde(rename = "conversation.googleFlow")]
    GoogleFlow { id: String, enabled: bool },
    #[serde(rename = "googleFlow.generate")]
    GoogleFlowGenerate { id: String, code: String },
    #[serde(rename = "googleFlow.find")]
    GoogleFlowFind { id: String },
}
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NewAccount {
    pub provider: Provider,
    pub name: String,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AccountPatch {
    pub name: Option<String>,
    pub paused: Option<bool>,
    pub priority: Option<i32>,
    // Value distinguishes an omitted group from an explicit null (remove group).
    #[serde(default, deserialize_with = "present_value")]
    pub group: Option<Value>,
    pub manual_model: Option<String>,
    pub image: Option<ImageSettings>,
}
fn present_value<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    Value::deserialize(d).map(Some)
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Selection {
    pub provider: Provider,
    pub model: String,
    pub account_id: Option<String>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SendRequest {
    pub conversation_id: String,
    pub text: String,
    #[serde(default)]
    pub confirm_transfer: bool,
    #[serde(default)]
    pub generate_image: bool,
    #[serde(default)]
    pub local_image: bool,
    /// Modelo do Ollama que recebe só este texto.
    #[serde(default)]
    pub local_model: Option<String>,
}

pub fn text(value: &str, max: usize, empty: bool) -> Result<(), String> {
    if value.chars().count() > max || (!empty && value.trim().is_empty()) {
        Err("Texto inválido.".into())
    } else {
        Ok(())
    }
}
#[derive(Clone, Default, Debug, Deserialize, Serialize)]
#[serde(default,rename_all="camelCase",deny_unknown_fields)]
pub struct Workspace {
    pub project: String, pub agent: String, pub pins: Vec<String>, pub bypass: bool,
    pub task: String, pub step: String, pub local_only: bool, pub fixed: bool,
}
#[derive(Clone, Default, Debug, Deserialize, Serialize)]
#[serde(default,rename_all="camelCase")]
pub struct ContextLog {
    pub versions: std::collections::HashMap<String,u64>,
    pub sources: Vec<String>, pub skipped: Vec<String>, pub local_only: bool, pub semantic: bool,
}
#[derive(Clone, Default, Debug, Deserialize, Serialize)]
#[serde(default,rename_all="camelCase",deny_unknown_fields)]
pub struct Entry {
    pub id: String, pub kind: String, pub project: String, pub parent: String,
    pub title: String, pub body: String, pub tags: String, pub media: String, pub base: String,
    pub origin: String, pub author: String, pub revision: u64, pub updated: i64,
    pub disabled: bool, pub pinned: bool, pub local_only: bool, pub expires: i64,
    pub extra: Value,
}

pub fn valid_id(value: &str) -> Result<(), String> {
    uuid::Uuid::parse_str(value)
        .map(|_| ())
        .map_err(|_| "Identificador inválido.".into())
}
