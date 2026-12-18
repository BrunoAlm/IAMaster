import type { Account, LoginAttempt } from '../shared/contracts.js';

export interface LoginHandle {
  url: string | null;
  cancel(): Promise<void>;
}
interface Attempt {
  view: LoginAttempt;
  pending: Promise<LoginHandle>;
  handle: LoginHandle | null;
  stopped: boolean;
  revoke?: Promise<void>;
  poll?: ReturnType<typeof setInterval>;
  deadline?: ReturnType<typeof setTimeout>;
}
interface Dependencies {
  account(id: string): Account;
  begin(account: Account): Promise<LoginHandle>;
  refresh(id: string): Promise<void>;
  changed(): void;
  timeoutMs?: number;
  pollMs?: number;
}
/** Owns one cancellable login; OAuth URLs stay ephemeral and outside the renderer/database. */
export class LoginManager {
  private current: Attempt | null = null;
  constructor(private deps: Dependencies) {}
  snapshot(): LoginAttempt | null {
    return this.current ? { ...this.current.view } : null;
  }
  async start(id: string): Promise<void> {
    if (this.current) {
      if (this.current.view.accountId === id) return;
      throw new Error('Cancele ou conclua o login em andamento antes de conectar outra conta.');
    }
    const account = this.deps.account(id);
    if (account.connected) throw new Error('Esta conta já está conectada. Use Atualizar conexão.');
    const now = Date.now();
    const a: Attempt = {
      view: {
        accountId: id,
        provider: account.provider,
        phase: 'starting',
        startedAt: now,
        expiresAt: now + (this.deps.timeoutMs ?? 300000),
        canCopyLink: false,
      },
      pending: Promise.resolve().then(() => this.deps.begin(account)),
      handle: null,
      stopped: false,
    };
    this.current = a;
    this.deps.changed();
    try {
      a.handle = await a.pending;
      if (a.stopped) {
        await this.revoke(a);
        return;
      }
      a.view.phase = 'waiting';
      a.view.canCopyLink = !!a.handle.url;
      let refreshing = false;
      a.poll = setInterval(() => {
        if (refreshing || a.stopped) return;
        refreshing = true;
        void this.deps
          .refresh(id)
          .then(() => {
            if (!a.stopped && this.current === a && this.deps.account(id).connected) this.clear(a);
          })
          .catch(() => {})
          .finally(() => {
            refreshing = false;
          });
      }, this.deps.pollMs ?? 3000);
      a.deadline = setTimeout(
        () => {
          void this.cancel(id).catch(() => {});
        },
        Math.max(0, a.view.expiresAt - Date.now()),
      );
      this.deps.changed();
    } catch (error) {
      this.clear(a);
      throw error;
    }
  }
  url(id: string): string {
    const a = this.current;
    if (!a || a.view.accountId !== id || a.stopped || !a.handle?.url)
      throw new Error('Não há link de login ativo para esta conta. Inicie uma nova tentativa.');
    return a.handle.url;
  }
  private revoke(a: Attempt) {
    a.revoke ??= a.pending.then((handle) => handle.cancel());
    return a.revoke;
  }
  private clear(a: Attempt) {
    a.stopped = true;
    if (a.poll) clearInterval(a.poll);
    if (a.deadline) clearTimeout(a.deadline);
    if (this.current === a) {
      this.current = null;
      this.deps.changed();
    }
  }
  async cancel(id: string): Promise<void> {
    const a = this.current;
    if (!a || a.view.accountId !== id) return;
    a.stopped = true;
    a.view.phase = 'cancelling';
    this.deps.changed();
    if (a.poll) clearInterval(a.poll);
    if (a.deadline) clearTimeout(a.deadline);
    try {
      await this.revoke(a);
    } finally {
      this.clear(a);
    }
  }
  async close() {
    if (this.current) await this.cancel(this.current.view.accountId);
  }
}
