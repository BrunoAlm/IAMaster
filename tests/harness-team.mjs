import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, running, runTeam } from '../src/renderer/teamRunner.ts';

async function simulate(mode, restricted = false, cancel = false, resume = false) {
  const ids = ['one', 'two', 'three'];
  const state = {
    accounts: ids.map((id, i) => ({
      id,
      identity: id,
      provider: !i ? 'ollama' : 'codex',
      name: id,
      connected: true,
      models: [{ id }],
    })),
    entries: ids.map((id) => ({
      ...fresh('agent', 'p', id),
      id,
      extra: { route: JSON.stringify([id, id, id]) },
    })),
    runs: [],
    messages: [],
    conversations: [],
  };
  const team = { ...fresh('team', 'p', 'Teste'), id: 'team', extra: { steps: ids, mode } };
  const sends = [];
  const command = async (c) => {
    let createdId;
    if (c.type === 'harness.save') {
      const entry = structuredClone(c.entry);
      entry.id = entry.id || 'task';
      createdId = entry.id;
      entry.revision++;
      state.entries = state.entries.filter((e) => e.id !== entry.id).concat(entry);
    } else if (c.type === 'conversation.create') {
      createdId = 'c' + state.conversations.length;
      state.conversations.push({ id: createdId });
    } else if (c.type === 'harness.chat') {
      state.conversations.find((v) => v.id === c.id).workspace = c.workspace;
    } else if (c.type === 'send') {
      sends.push(c.input.text);
      const conversationId = c.input.conversationId;
      const id = 'r' + conversationId;
      state.runs.push({
        conversationId,
        id,
        status: cancel ? 'running' : 'completed',
        context: { localOnly: restricted },
      });
      state.messages.push({
        runId: id,
        conversationId,
        role: 'assistant',
        text: 'answer-' + conversationId,
      });
    } else if (c.type === 'cancel') {
      state.runs.find((r) => r.id === c.id).status = 'cancelled';
    }
    return { ok: true, createdId, state: structuredClone(state) };
  };
  globalThis.window = { confirm: () => true, iamaster: { command } };
  let prior;
  if (resume) {
    state.conversations.push({ id: 'saved', workspace: { project: 'p' } });
    state.runs.push({ id: 'first', conversationId: 'saved', status: 'completed' });
    state.messages.push({ runId: 'first', role: 'assistant', text: 'resultado preservado' });
    prior = {
      id: 'old',
      project: 'p',
      extra: {
        mode,
        steps: ids.map((id, i) => (i ? { id } : { id, chat: 'saved', run: 'first' })),
      },
    };
  }
  const key = await runTeam(team, 'p', state, command, 'objetivo', prior);
  if (cancel) {
    await new Promise((r) => setTimeout(r, 30));
    running.get(key).cancel = true;
  }
  for (let n = 0; n < 300 && running.has(key); n++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(!running.has(key));
  return { sends, task: state.entries.find((e) => e.id === key) };
}
test('retomada usa o resultado persistido sem reenviar a primeira etapa', async () => {
  const { sends, task } = await simulate('sequence', false, false, true);
  assert.equal(sends.length, 2);
  assert.match(sends[0], /resultado preservado/);
  assert.equal(task.extra.status, 'Concluída');
});
test('sequência transfere apenas o resultado anterior', async () => {
  const { sends, task } = await simulate('sequence');
  assert.equal(task.extra.status, 'Concluída');
  assert.equal(sends.length, 3);
  assert.match(sends[1], /answer-c0/);
  assert.match(sends[2], /answer-c1/);
  assert.doesNotMatch(sends[2], /answer-c0/);
});
test('comparação usa entradas independentes', async () => {
  const { sends } = await simulate('compare');
  assert.deepEqual(sends, ['objetivo', 'objetivo', 'objetivo']);
});
test('síntese reúne as duas contribuições', async () => {
  const { sends } = await simulate('parallel');
  assert.match(sends[2], /answer-c0/);
  assert.match(sends[2], /answer-c1/);
});
test('resultado restrito não segue do Ollama para a nuvem', async () => {
  const { sends, task } = await simulate('sequence', true);
  assert.equal(sends.length, 1);
  assert.equal(task.extra.status, 'Parcial');
});
test('cancelar impede novas etapas', async () => {
  const { sends, task } = await simulate('sequence', false, true);
  assert.equal(sends.length, 1);
  assert.equal(task.extra.status, 'Cancelada');
});
