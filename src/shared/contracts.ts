export type Provider = 'codex' | 'claude';
export interface Model {
  id: string;
  name: string;
  source: 'provider' | 'manual';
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
}
export interface Binding {
  accountId: string;
  provider: Provider;
  model: string;
  sessionId: string;
}
export interface Conversation {
  id: string;
  title: string;
  draft: string;
  provider: Provider;
  model: string;
  accountId: string | null;
  binding: Binding | null;
  updatedAt: number;
}
export type RunStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted';
export interface Message {
  id: string;
  conversationId: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  runId: string | null;
}
export interface Run {
  id: string;
  conversationId: string;
  accountId: string | null;
  model: string;
  reportedModel: string | null;
  status: RunStatus;
  error: string | null;
  createdAt: number;
}
export interface State {
  accounts: Account[];
  conversations: Conversation[];
  messages: Message[];
  runs: Run[];
  login?: LoginAttempt | null;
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
  paused?: boolean;
  priority?: number;
  group?: string | null;
  manualModel?: string;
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
}
export type Command =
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
  | { type: 'send'; input: SendRequest }
  | { type: 'cancel'; id: string };
export type Reply =
  { ok: true; state: State; createdId?: string } | { ok: false; error: string; code?: string };
export interface DesktopAPI {
  command(command: Command): Promise<Reply>;
  onChange(listener: () => void): () => void;
}
