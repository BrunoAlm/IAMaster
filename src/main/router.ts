import type { Account, Conversation, Quota } from '../shared/contracts.js';
export const QUOTA_MAX_AGE = 5 * 60_000;
export function quotaFresh(q: Quota, now = Date.now()) {
  return now - q.observedAt < QUOTA_MAX_AGE && (q.resetsAt === null || q.resetsAt > now);
}
export function exhausted(q: Quota, now = Date.now()) {
  // A previously confirmed exhaustion remains a block until its known reset.
  const blocked = q.blocked || (q.usedPercent !== null && q.usedPercent >= 100);
  return Boolean(blocked && (q.resetsAt === null || q.resetsAt > now));
}
export class Scheduler {
  private active = new Map<string, string[]>();
  private keys(a: Account) {
    return [`account:${a.id}`, ...(a.group ? [`group:${a.provider}:${a.group}`] : [])];
  }
  busy(a: Account) {
    return this.keys(a).some((k) => [...this.active.values()].some((keys) => keys.includes(k)));
  }
  reserve(runId: string, c: Conversation, accounts: Account[]): Account | null {
    const eligible = accounts.filter(
      (a) =>
        a.provider === c.provider &&
        a.connected &&
        (!a.paused || c.accountId === a.id) &&
        (!c.accountId || a.id === c.accountId) &&
        a.models.some((m) => m.id === c.model) &&
        !a.quotas.some((q) => exhausted(q)) &&
        !accounts.some(
          (peer) =>
            peer.provider === a.provider &&
            peer.id !== a.id &&
            a.group &&
            peer.group === a.group &&
            peer.quotas.some((q) => exhausted(q)),
        ),
    );
    if (!eligible.length)
      throw new Error(
        'Nenhuma conta elegível para este modelo. Verifique conexão, pausa e quotas; sua mensagem foi preservada.',
      );
    const sorted = eligible.sort(
      (a, b) =>
        Number(b.id === c.binding?.accountId) - Number(a.id === c.binding?.accountId) ||
        b.priority - a.priority ||
        a.id.localeCompare(b.id),
    );
    const account = sorted.find((a) => !this.busy(a));
    if (!account) return null;
    this.active.set(runId, this.keys(account));
    return account;
  }
  release(runId: string) {
    this.active.delete(runId);
  }
}
