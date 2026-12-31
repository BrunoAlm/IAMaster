import test from 'node:test';
import assert from 'node:assert/strict';
import { isBlank, savedChats } from '../src/shared/blank.js';
import type { Conversation, State } from '../src/shared/contracts.js';

const chat = (id: string, patch: Partial<Conversation> = {}) =>
  ({ id, title: 'Nova conversa', draft: '', draftMedia: [], model: 'm', ...patch }) as Conversation;
const state = (patch: object) =>
  ({ accounts: [], conversations: [], messages: [], runs: [], ...patch }) as unknown as State;

test('only conversations without any user content are blank', () => {
  assert.equal(isBlank(state({}), chat('a')), true);
  assert.equal(isBlank(state({}), chat('a', { draft: '  \n' })), true);
  for (const patch of [
    { draft: 'texto' },
    { draftMedia: ['m'] },
    { title: 'Nome escolhido' },
    { workspace: { pins: ['p'] } },
    { workspace: { task: 't' } },
  ])
    assert.equal(isBlank(state({}), chat('a', patch as Partial<Conversation>)), false);
  for (const key of ['messages', 'runs', 'voiceSessions'])
    assert.equal(isBlank(state({ [key]: [{ conversationId: 'a' }] }), chat('a')), false, key);
  assert.equal(isBlank(state({ entries: [{ origin: 'a' }] }), chat('a')), false);
});
test('lists leave blank conversations out', () => {
  const s = state({
    conversations: [chat('a'), chat('b'), chat('c')],
    messages: [{ conversationId: 'b' }],
  });
  assert.deepEqual(
    savedChats(s).map((c) => c.id),
    ['b'],
  );
});
