import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Store } from '../src/main/store.js';
import { Scheduler, exhausted, quotaFresh } from '../src/main/router.js';
import { ChatService } from '../src/main/service.js';
import { validateCommand } from '../src/main/validation.js';
import type { Account, Conversation, Quota } from '../src/shared/contracts.js';
import type { Connector, Snapshot, TurnRequest } from '../src/main/providers/types.js';

const model = 'example-fixed-model';
function account(patch: Partial<Account> = {}): Account {
  return {
    id: randomUUID(),
    provider: 'codex',
    name: 'Conta de teste',
    identity: null,
    plan: null,
    connected: true,
    paused: false,
    priority: 0,
    group: null,
    quotas: [],
    models: [{ id: model, name: model, source: 'provider' }],
    problem: null,
    ...patch,
  };
}
function conversation(patch: Partial<Conversation> = {}): Conversation {
  return {
    id: randomUUID(),
    title: 'Conversa',
    draft: '',
    provider: 'codex',
    model,
    accountId: null,
    binding: null,
    updatedAt: Date.now(),
    ...patch,
  };
}
function quota(patch: Partial<Quota> = {}): Quota {
  return {
    bucket: 'codex',
    window: '300 min',
    usedPercent: null,
    resetsAt: null,
    observedAt: Date.now(),
    source: 'synthetic-test-fixture',
    ...patch,
  };
}
function tempDB() {
  mkdirSync(resolve('.utmp/tests'), { recursive: true });
  return join(mkdtempSync(resolve('.utmp/tests/db-')), 'test.db');
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
async function until(check: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await tick();
  }
  assert.fail('A operação não concluiu.');
}
class ControlledConnector implements Connector {
  requests: TurnRequest[] = [];
  finish: (() => void)[] = [];
  async refresh(): Promise<Snapshot> {
    return { connected: true, identity: null, plan: null, models: [], quotas: [] };
  }
  async login() {
    return null;
  }
  async logout() {}
  close() {}
  turn(request: TurnRequest): Promise<void> {
    this.requests.push(request);
    request.onSession(randomUUID());
    request.onModel(request.model);
    return new Promise((resolve, reject) => {
      this.finish.push(resolve);
      request.signal.addEventListener('abort', () => reject(new Error('cancelled')), {
        once: true,
      });
    });
  }
}
test('fixed account/model never falls back; unknown quota is eligible; paused automatic account stays excluded', () => {
  const s = new Scheduler();
  const a = account({ paused: true });
  const b = account();
  assert.equal(s.reserve('one', conversation(), [a, b])?.id, b.id);
  s.release('one');
  assert.equal(s.reserve('two', conversation({ accountId: a.id }), [a, b])?.id, a.id);
  s.release('two');
  assert.throws(
    () => s.reserve('three', conversation({ accountId: a.id }), [{ ...a, connected: false }, b]),
    /elegível/,
  );
  assert.throws(
    () => s.reserve('four', conversation({ model: 'unavailable-model' }), [a, b]),
    /elegível/,
  );
});
test('reservations serialize shared groups and allow independent accounts in parallel', () => {
  const s = new Scheduler();
  const a = account({ group: 'shared', priority: 10 });
  const b = account({ group: 'shared' });
  const independent = account();
  assert.equal(s.reserve('a', conversation({ accountId: a.id }), [a, b, independent])?.id, a.id);
  assert.equal(s.reserve('b', conversation({ accountId: b.id }), [a, b, independent]), null);
  assert.equal(s.reserve('c', conversation(), [a, b, independent])?.id, independent.id);
  s.release('a');
  assert.equal(s.reserve('b', conversation({ accountId: b.id }), [a, b])?.id, b.id);
});
test('confirmed exhaustion blocks the group until reset; stale or missing values never invent a balance', () => {
  const q = quota({ usedPercent: 100, observedAt: 0, resetsAt: Date.now() + 50000 });
  assert.equal(exhausted(q), true);
  assert.equal(quotaFresh(q), false);
  assert.equal(exhausted({ ...q, resetsAt: Date.now() - 1 }), false);
  assert.equal(exhausted(quota()), false);
  const a = account({ group: 'shared', quotas: [q] });
  const b = account({ group: 'shared' });
  assert.throws(
    () => new Scheduler().reserve('a', conversation({ accountId: b.id }), [a, b]),
    /elegível/,
  );
});
test('preference preserves eligible conversation binding over account priority', () => {
  const a = account();
  const b = account({ priority: 100 });
  const c = conversation({
    binding: { accountId: a.id, provider: 'codex', model, sessionId: 'session' },
  });
  assert.equal(new Scheduler().reserve('r', c, [a, b])?.id, a.id);
});
test('SQLite restores draft and partial response without resending; deletes cascade', () => {
  const path = tempDB();
  let db = new Store(path);
  const c = conversation({
    draft: 'rascunho',
    binding: { accountId: 'a', provider: 'codex', model, sessionId: 'remote' },
  });
  db.saveConversation(c);
  db.saveRun({
    id: 'run',
    conversationId: c.id,
    accountId: 'a',
    model,
    reportedModel: null,
    status: 'running',
    error: null,
    createdAt: 1,
  });
  db.saveMessage({
    id: 'message',
    conversationId: c.id,
    role: 'assistant',
    text: 'resposta parcial',
    runId: 'run',
    createdAt: 2,
  });
  db.close();
  db = new Store(path);
  assert.equal(db.state().conversations[0].draft, 'rascunho');
  assert.equal(db.state().messages[0].text, 'resposta parcial');
  assert.equal(db.state().runs[0].status, 'interrupted');
  assert.equal(db.state().conversations[0].binding?.sessionId, '');
  db.deleteConversation(c.id);
  assert.equal(db.state().messages.length, 0);
  assert.equal(db.state().runs.length, 0);
  db.close();
});
test('transactions roll back a partially saved send', () => {
  const db = new Store(':memory:');
  const c = conversation();
  assert.throws(() =>
    db.transaction(() => {
      db.saveConversation(c);
      throw new Error('disk failure');
    }),
  );
  assert.equal(db.state().conversations.length, 0);
  db.close();
});

test('a crash before the session event preserves the possible recipient for transfer consent', () => {
  const path = tempDB();
  let db = new Store(path);
  const c = conversation();
  db.saveConversation(c);
  db.saveRun({
    id: 'uncertain',
    conversationId: c.id,
    accountId: 'possible-recipient',
    model,
    reportedModel: null,
    status: 'running',
    error: null,
    createdAt: 1,
  });
  db.close();
  db = new Store(path);
  assert.equal(db.conversation(c.id).binding?.accountId, 'possible-recipient');
  assert.equal(db.conversation(c.id).binding?.sessionId, '');
  assert.equal(db.state().runs[0].status, 'interrupted');
  db.close();
});
test('service queues same group, executes independent accounts, ignores late deltas after cancellation', async () => {
  const db = new Store(':memory:');
  const a = account({ group: 'shared' });
  const b = account({ group: 'shared' });
  const d = account();
  [a, b, d].forEach((v) => db.saveAccount(v));
  const first = conversation({ accountId: a.id });
  const second = conversation({ accountId: b.id });
  const third = conversation({ accountId: d.id });
  [first, second, third].forEach((c) => db.saveConversation(c));
  const connectors = new Map<string, ControlledConnector>();
  const service = new ChatService(db, (a) => {
    const c = new ControlledConnector();
    connectors.set(a.id, c);
    return c;
  });
  for (const c of [first, second, third])
    assert.equal(
      (await service.command({ type: 'send', input: { conversationId: c.id, text: 'teste' } })).ok,
      true,
    );
  assert.equal(db.state().runs.filter((r) => r.status === 'running').length, 2);
  assert.equal(db.state().runs.filter((r) => r.status === 'queued').length, 1);
  const connector = connectors.get(a.id)!;
  connector.requests[0].onText('parcial');
  const run = db.state().runs.find((r) => r.conversationId === first.id)!;
  await service.command({ type: 'cancel', id: run.id });
  connector.requests[0].onText(' tardio');
  await until(
    () => db.state().runs.find((r) => r.conversationId === second.id)?.status === 'running',
  );
  assert.equal(
    db.state().messages.find((m) => m.runId === run.id && m.role === 'assistant')?.text,
    'parcial',
  );
  assert.equal(db.state().runs.find((r) => r.id === run.id)?.status, 'cancelled');
  connectors.get(b.id)!.finish[0]();
  connectors.get(d.id)!.finish[0]();
  await until(() => db.state().runs.every((r) => r.status !== 'running'));
  await service.shutdown();
  db.close();
});
test('history transfer requires consent to the actual destination and starts a new session', async () => {
  const db = new Store(':memory:');
  const a = account({ connected: false });
  const b = account();
  db.saveAccount(a);
  db.saveAccount(b);
  const c = conversation({ binding: { accountId: a.id, provider: 'codex', model, sessionId: '' } });
  db.saveConversation(c);
  db.saveMessage({
    id: 'prior',
    conversationId: c.id,
    role: 'user',
    text: 'histórico privado',
    createdAt: 1,
    runId: null,
  });
  const connector = new ControlledConnector();
  const service = new ChatService(db, () => connector);
  const refused = await service.command({
    type: 'send',
    input: { conversationId: c.id, text: 'oi' },
  });
  assert.equal(refused.ok, false);
  assert.equal(!refused.ok && refused.code, 'CONFIRM_TRANSFER');
  assert.equal(db.state().runs.length, 0);
  const accepted = await service.command({
    type: 'send',
    input: { conversationId: c.id, text: 'oi', confirmTransfer: true },
  });
  assert.equal(accepted.ok, true);
  assert.equal(connector.requests[0].binding, null);
  assert.match(connector.requests[0].text, /histórico privado/);
  connector.finish[0]();
  await until(() => db.state().runs[0].status === 'completed');
  await service.shutdown();
  db.close();
});
test('IPC rejects invalid provider, paths as IDs, excessive payloads, and malformed account patches', () => {
  assert.throws(() =>
    validateCommand({ type: 'account.create', input: { provider: 'shell', name: 'x' } }),
  );
  assert.throws(() => validateCommand({ type: 'conversation.delete', id: '../../secrets' }));
  assert.throws(() =>
    validateCommand({
      type: 'send',
      input: { conversationId: randomUUID(), text: 'a'.repeat(100001) },
    }),
  );
  assert.throws(() =>
    validateCommand({ type: 'account.patch', id: randomUUID(), patch: { connected: true } }),
  );
  assert.throws(() =>
    validateCommand({ type: 'account.patch', id: randomUUID(), patch: { priority: NaN } }),
  );
});
