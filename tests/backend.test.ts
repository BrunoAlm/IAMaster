import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { resolve } from 'node:path';
import { Backend } from '../src/main/backend.js';

test('real Node service IPC persists a conversation and its draft across process restart', async () => {
  mkdirSync(resolve('.utmp/tests'), { recursive: true });
  const root = mkdtempSync(resolve('.utmp/tests/backend-'));
  let backend = new Backend(resolve('dist/main/host.js'), root, root);
  try {
    const initial = await backend.command({ type: 'state' });
    assert.equal(initial.ok, true);
    const created = await backend.command({ type: 'conversation.create' });
    assert.equal(created.ok, true);
    if (!created.ok || !created.createdId) throw new Error('Conversa não criada.');
    const id = created.createdId;
    const saved = await backend.command({
      type: 'conversation.draft',
      id,
      text: 'ideia preservada em português',
    });
    assert.equal(saved.ok, true);
    await backend.shutdown();
    backend = new Backend(resolve('dist/main/host.js'), root, root);
    const restored = await backend.command({ type: 'state' });
    assert.equal(restored.ok, true);
    if (!restored.ok) throw new Error('Estado indisponível.');
    assert.equal(restored.state.conversations[0].draft, 'ideia preservada em português');
    assert.equal(restored.state.runs.length, 0);
    const invalid = await backend.command({ type: 'conversation.delete', id: '../../private' });
    assert.equal(invalid.ok, false);
  } finally {
    await backend.shutdown();
  }
});
