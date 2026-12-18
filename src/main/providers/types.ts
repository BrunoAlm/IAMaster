import type { Account, Binding, Model, Quota } from '../../shared/contracts.js';
export interface Snapshot {
  connected: boolean;
  identity: string | null;
  plan: string | null;
  models: Model[];
  quotas: Quota[];
}
export interface TurnRequest {
  model: string;
  text: string;
  binding: Binding | null;
  signal: AbortSignal;
  onSession(id: string): void;
  onText(text: string, replace?: boolean): void;
  onModel(model: string): void;
  onQuota(quotas: Quota[]): void;
}
export interface Connector {
  refresh(): Promise<Snapshot>;
  login(): Promise<string | null>;
  cancelLogin?(): Promise<void>;
  logout(): Promise<void>;
  turn(request: TurnRequest): Promise<void>;
  close(): void;
}
export type ConnectorFactory = (account: Account) => Connector;
