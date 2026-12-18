import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LoginManager, type LoginHandle } from '../src/main/login.js';
import type { Account } from '../src/shared/contracts.js';

function setup(
  options: { begin?: () => Promise<LoginHandle>; timeoutMs?: number; pollMs?: number } = {},
) {
  let starts = 0;
  let cancels = 0;
  let connected = false;
  const manager = new LoginManager({
    account: (id) => ({ id, provider: 'codex', connected }) as Account,
    begin: async () => {
      starts++;
      return options.begin
        ? options.begin()
        : {
            url: 'https://auth.openai.com/login?state=synthetic-private-value',
            cancel: async () => {
              cancels++;
            },
          };
    },
    refresh: async () => {},
    changed: () => {},
    timeoutMs: options.timeoutMs,
    pollMs: options.pollMs,
  });
  return {
    manager,
    starts: () => starts,
    cancels: () => cancels,
    connect: () => {
      connected = true;
    },
  };
}
async function until(check: () => boolean) {
  for (let n = 0; n < 100; n++) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail('O estado de login não mudou.');
}
test('the same attempt keeps its link available; UI snapshots never expose its OAuth URL', async () => {
  const s = setup();
  try {
    await s.manager.start('a');
    const link = s.manager.url('a');
    await s.manager.start('a');
    assert.equal(s.starts(), 1);
    assert.equal(s.manager.url('a'), link);
    assert.equal(s.manager.snapshot()?.canCopyLink, true);
    assert.equal(JSON.stringify(s.manager.snapshot()).includes('synthetic-private-value'), false);
    await assert.rejects(s.manager.start('b'), /Cancele/);
  } finally {
    await s.manager.close();
  }
});
test('cancel invalidates the old link and permits immediate login for another account without logout', async () => {
  const s = setup();
  try {
    await s.manager.start('a');
    await s.manager.cancel('a');
    assert.equal(s.cancels(), 1);
    assert.equal(s.manager.snapshot(), null);
    assert.throws(() => s.manager.url('a'), /Não há link/);
    await s.manager.start('b');
    assert.equal(s.manager.snapshot()?.accountId, 'b');
  } finally {
    await s.manager.close();
  }
});
test('cancelling another account cannot invalidate the active link', async () => {
  const s = setup();
  try {
    await s.manager.start('a');
    await s.manager.cancel('b');
    assert.equal(s.cancels(), 0);
    assert.equal(s.manager.snapshot()?.accountId, 'a');
  } finally {
    await s.manager.close();
  }
});
test('cancellation during startup revokes the late handle exactly once and never revives the attempt', async () => {
  let resolveStart!: (h: LoginHandle) => void;
  let cancels = 0;
  const s = setup({
    begin: () =>
      new Promise((done) => {
        resolveStart = done;
      }),
  });
  const starting = s.manager.start('a');
  await until(() => !!resolveStart);
  const cancelling = s.manager.cancel('a');
  assert.equal(s.manager.snapshot()?.phase, 'cancelling');
  resolveStart({
    url: 'https://auth.openai.com/late',
    cancel: async () => {
      cancels++;
    },
  });
  await Promise.all([starting, cancelling]);
  assert.equal(cancels, 1);
  assert.equal(s.manager.snapshot(), null);
});
test('expired logins are cancelled rather than left holding the global login lock', async () => {
  const s = setup({ timeoutMs: 15 });
  try {
    await s.manager.start('a');
    await until(() => s.manager.snapshot() === null);
    assert.equal(s.cancels(), 1);
  } finally {
    await s.manager.close();
  }
});
test('successful authentication removes the prompt without cancelling or logging the account out', async () => {
  const s = setup({ pollMs: 5 });
  try {
    await s.manager.start('a');
    s.connect();
    await until(() => s.manager.snapshot() === null);
    assert.equal(s.cancels(), 0);
  } finally {
    await s.manager.close();
  }
});
test('failed startup releases the lock so the user can retry', async () => {
  const s = setup({
    begin: async () => {
      throw new Error('client unavailable');
    },
  });
  await assert.rejects(s.manager.start('a'), /unavailable/);
  assert.equal(s.manager.snapshot(), null);
  await assert.rejects(s.manager.start('b'), /unavailable/);
  assert.equal(s.starts(), 2);
});
