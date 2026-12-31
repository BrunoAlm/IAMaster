export type Provider = 'codex' | 'claude' | 'ollama' | 'comfyui';
export interface Model {
  id: string;
  name: string;
  source: 'provider' | 'manual';
  inputModalities?: string[];
}
export interface Quota {
  bucket: string;
  window: string;
  usedPercent: number | null;
  resetsAt: number | null;
  observedAt: number;
  source: string;
  blocked?: boolean;
}
export interface Account {
  id: string;
  provider: Provider;
  name: string;
  identity: string | null;
  plan: string | null;
  connected: boolean;
  paused: boolean;
  priority: number;
  group: string | null;
  models: Model[];
  quotas: Quota[];
  problem: string | null;
  image?: ImageSettings;
}
export interface ImageSettings {
  port: number | null;
  checkpoint: string;
  family: 'auto' | 'sd15' | 'sdxl';
  format: 'square' | 'portrait' | 'landscape';
  negative: string;
  steps: number;
  cfg: number;
}
export interface Binding {
  accountId: string;
  provider: Provider;
  model: string;
  sessionId: string;
}
export interface Relay {
  transcripts?: boolean;
  images?: boolean;
  margin: number;
  targets: { accountId: string; identity: string | null; model: string }[];
}
export interface Workspace {
  fixed?: boolean;
  project?: string;
  agent?: string;
  pins?: string[];
  bypass?: boolean;
  localOnly?: boolean;
  task?: string;
  step?: string;
}
export type EntryKind =
  | 'project'
  | 'folder'
  | 'asset'
  | 'page'
  | 'instruction'
  | 'agent'
  | 'memory'
  | 'skill'
  | 'team'
  | 'tool'
  | 'settings'
  | 'proposal'
  | 'task';
export interface Entry {
  id: string;
  kind: EntryKind;
  project: string;
  parent: string;
  title: string;
  body: string;
  tags: string;
  media: string;
  base: string;
  origin: string;
  author: string;
  revision: number;
  updated: number;
  disabled: boolean;
  pinned: boolean;
  localOnly: boolean;
  expires: number;
  extra: Record<string, any> | null;
}
export interface Conversation {
  workspace?: Workspace;
  relay?: Relay | null;
  id: string;
  title: string;
  draft: string;
  provider: Provider;
  model: string;
  accountId: string | null;
  binding: Binding | null;
  updatedAt: number;
  draftMedia?: string[];
  autoRead?: boolean;
  brainstorm?: boolean;
  localHelp?: boolean;
  googleFlow?: boolean;
  flow?: Flow | null;
}
export type RunStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted';
export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  runId: string | null;
  mediaIds?: string[];
  speech?: SpeechOutput | null;
  video?: VideoRequest | null;
  googleFlow?: GoogleFlowRequest | null;
}
export interface VideoRequest {
  prompt: string;
  model: string;
  options: Record<string, string>;
  status:
    | 'ready'
    | 'pricing'
    | 'sending'
    | 'uncertain'
    | 'checking'
    | 'missing'
    | 'generating'
    | 'completed'
    | 'failed';
  cost: number | null;
  job: string | null;
  file: string | null;
  error: string | null;
  note: string | null;
  needs: 'install' | 'login' | 'space' | null;
  space?: string | null;
  spaces?: VideoSpace[];
}
export interface VideoSpace {
  id: string;
  name: string | null;
  plan: string | null;
  credits: number | null;
  selected: boolean;
}
export interface GoogleFlowRequest {
  scene: string;
  model: string;
  duration: string;
  resolution: string;
  credits: number;
  status: 'ready' | 'generating' | 'uncertain' | 'stopped' | 'missing' | 'completed';
  code: string | null;
  file: string | null;
  note: string | null;
}
export type FlowRole = 'create' | 'execute' | 'review';
export interface NewFlowStep {
  accountId: string;
  model: string;
  role: FlowRole;
  task: string;
}
export type FlowAction = 'repeat' | 'accept' | 'return';
export interface NewFlow {
  goal: string;
  folder: string;
  limit: number;
  steps: NewFlowStep[];
}
export interface Flow extends NewFlow {
  steps: (NewFlowStep & { identity: string | null; run: string | null; answer: string | null })[];
  corrections: number;
  at: number;
  status: 'running' | 'done' | 'stopped' | 'cancelled' | 'interrupted';
  notice: string | null;
  problems: string[];
}
export interface Run {
  context?: {
    sources: string[];
    versions: Record<string, number>;
    skipped: string[];
    localOnly: boolean;
    semantic: boolean;
  };
  handoffs?: string[];
  preparingHandoff?: boolean;
  checkpoint?: string | null;
  id: string;
  conversationId: string;
  accountId: string | null;
  model: string;
  reportedModel: string | null;
  status: RunStatus;
  error: string | null;
  createdAt: number;
  generateImage?: boolean;
  localImage?: boolean;
  localHelper?: boolean;
  step?: boolean;
  imageStatus?: 'waiting' | 'generating' | 'received' | 'failed' | null;
}
export interface State {
  entries?: Entry[];
  revisions?: Entry[];
  accounts: Account[];
  conversations: Conversation[];
  messages: Message[];
  runs: Run[];
  login?: LoginAttempt | null;
  media?: MediaAsset[];
  engines?: EngineStatus[];
  jobs?: MediaJob[];
  previewSpeech?: string | null;
  voiceSessions?: VoiceSession[];
  diagnostics?: Diagnostics | null;
}
export interface VoiceTiming {
  speechEndAt: number | null;
  receivedAt: number | null;
  transcribedAt: number | null;
  sentAt: number | null;
  firstChunkAt: number | null;
  firstAudioAt: number | null;
  interruptRequestedAt: number | null;
  audioStoppedAt: number | null;
}
export interface VoiceChunk {
  index: number;
  text: string;
  mediaId: string | null;
  status: 'queued' | 'ready' | 'played' | 'skipped' | 'failed';
}
export interface VoiceTurn {
  id: string;
  mediaId: string;
  transcript: string | null;
  runId: string | null;
  status:
    | 'transcribing'
    | 'held'
    | 'sent'
    | 'responding'
    | 'completed'
    | 'interrupted'
    | 'failed'
    | 'review';
  error: string | null;
  chunks: VoiceChunk[];
  silenced?: boolean;
  timing: VoiceTiming;
}
export interface VoiceSession {
  id: string;
  conversationId: string;
  status: 'active' | 'paused' | 'ended';
  pauseReason: string | null;
  endReason: string | null;
  startedAt: number;
  endedAt: number | null;
  turns: VoiceTurn[];
}
export interface Diagnostics {
  checkedAt: number;
  webview: string | null;
  codex: string | null;
  claude: string | null;
  stt: boolean;
  tts: boolean;
  os: string;
  appVersion: string;
}
export type VoiceStopReason =
  'user' | 'chat-change' | 'window-closed' | 'suspended' | 'locked' | 'device-lost' | 'error';
export interface MediaAsset {
  id: string;
  kind: 'image' | 'audio' | 'file';
  mime: string;
  extension: string;
  name: string;
  bytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  origin: string;
  transcript: string | null;
  transcriptionError: string | null;
  createdAt: number;
}
export interface SpeechOutput {
  mediaId: string;
  voice: string;
  speed: number;
  textHash: string;
  engine: string;
  omittedCode: boolean;
}
export interface EngineStatus {
  id: string;
  name: string;
  installed: boolean;
  downloadBytes: number;
}
export interface MediaJob {
  id: string;
  kind: string;
  targetId: string;
  conversationId: string | null;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  completedBytes: number;
  totalBytes: number | null;
  error: string | null;
}
export interface LoginAttempt {
  accountId: string;
  provider: Provider;
  phase: 'starting' | 'waiting' | 'cancelling';
  startedAt: number;
  expiresAt: number;
  canCopyLink: boolean;
}
export interface NewAccount {
  provider: Provider;
  name: string;
}
export interface AccountPatch {
  name?: string;
  paused?: boolean;
  priority?: number;
  group?: string | null;
  manualModel?: string;
  image?: ImageSettings;
}
export interface Selection {
  provider: Provider;
  model: string;
  accountId: string | null;
}
export interface SendRequest {
  conversationId: string;
  text: string;
  confirmTransfer?: boolean;
  generateImage?: boolean;
  localImage?: boolean;
  localModel?: string;
}
export type Command =
  | { type: 'harness.save'; entry: Entry }
  | { type: 'harness.history'; project: string }
  | { type: 'harness.undoLearning'; project: string; ids: string[] }
  | { type: 'harness.forget'; id: string; revision: number }
  | { type: 'harness.chat'; id: string; workspace: Workspace }
  | { type: 'state' }
  | { type: 'account.create'; input: NewAccount }
  | {
      type:
        | 'account.login'
        | 'account.login.copy'
        | 'account.login.open'
        | 'account.login.cancel'
        | 'account.refresh'
        | 'account.logout';
      id: string;
    }
  | { type: 'account.patch'; id: string; patch: AccountPatch }
  | { type: 'conversation.create' }
  | { type: 'conversation.draft'; id: string; text: string }
  | { type: 'conversation.rename'; id: string; title: string }
  | { type: 'conversation.delete'; id: string }
  | { type: 'conversation.select'; id: string; selection: Selection }
  | { type: 'conversation.relay'; id: string; relay: Relay | null }
  | { type: 'send'; input: SendRequest }
  | { type: 'cancel'; id: string }
  | { type: 'conversation.localHelp'; id: string; enabled: boolean }
  | { type: 'conversation.googleFlow'; id: string; enabled: boolean }
  | { type: 'googleFlow.generate'; id: string; code: string }
  | { type: 'googleFlow.find'; id: string }
  | { type: 'flow.start'; id: string; flow: NewFlow }
  | { type: 'flow.resume'; id: string; action: FlowAction }
  | { type: 'flow.close'; id: string }
  | { type: 'conversation.brainstorm'; id: string; enabled: boolean }
  | { type: 'voice.start'; id: string; speed: number; voice: string }
  | { type: 'voice.pause' | 'voice.resume'; id: string }
  | { type: 'voice.stop'; id: string; reason: VoiceStopReason }
  | { type: 'voice.interrupt'; id: string; audioStoppedAt: number | null }
  | { type: 'voice.played'; id: string; turnId: string; index: number }
  | { type: 'video.create'; id: string; prompt: string }
  | {
      type: 'video.price';
      id: string;
      model: string;
      options: Record<string, string>;
      space?: string;
    }
  | { type: 'video.generate'; id: string; cost: number; space: string }
  | { type: 'video.check'; id: string }
  | { type: 'diagnostics' };
export type MediaCommand =
  | { type: 'media.attach' | 'media.detach'; id: string; mediaId: string }
  | {
      type:
        | 'media.save'
        | 'media.copy'
        | 'media.cancel'
        | 'engine.install'
        | 'engine.remove'
        | 'conversation.export';
      id: string;
    }
  | { type: 'media.transcribe'; id: string; conversationId: string }
  | { type: 'speech.start'; id: string; speed: number; voice: string }
  | { type: 'speech.preview'; speed: number; voice: string }
  | { type: 'conversation.autoRead'; id: string; enabled: boolean };
export type Reply =
  { ok: true; state: State; createdId?: string } | { ok: false; error: string; code?: string };
export interface DesktopAPI {
  command(command: Command): Promise<Reply>;
  onChange(listener: () => void): () => void;
}
