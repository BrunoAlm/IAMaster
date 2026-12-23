import assert from 'node:assert/strict';
import test from 'node:test';
import { guidePrompt, guideThread, userQuestion } from '../src/shared/guide.js';
import type { State } from '../src/shared/contracts.js';

const target = 'mistral:7b';
const prompt = guidePrompt(target, '16 GB', 'Instale para mim.');
function history(): State {
  return {
    accounts: [],
    conversations: [
      {
        id: 'chat',
        title: 'Teste',
        draft: '',
        binding: null,
        updatedAt: 0,
        provider: 'claude',
        accountId: 'a',
        model: 'assistant',
      },
    ],
    messages: [
      { id: 'one', conversationId: 'chat', createdAt: 0, role: 'user', runId: 'r', text: prompt },
    ],
    runs: [
      {
        id: 'r',
        model: 'assistant',
        conversationId: 'chat',
        accountId: 'a',
        status: 'completed',
        createdAt: 0,
        reportedModel: null,
        error: null,
      },
    ],
  };
}
test('Mostra a pergunta sem repetir o contexto técnico e mantém o prefixo validado no núcleo', () => {
  assert.ok(prompt.startsWith('Instalação guiada de mistral:7b via Ollama '));
  assert.equal(userQuestion(prompt), 'Instale para mim.');
  assert.equal(userQuestion('Mensagem comum'), 'Mensagem comum');
});
test('Retoma a conversa correta e separa os modelos locais e as assinaturas', () => {
  const state = history();
  state.messages.push({
    ...state.messages[0],
    id: 'two',
    text: guidePrompt(target, '16 GB', 'E a GPU?'),
  });
  assert.equal(guideThread(state, 'a', 'assistant', target), 'chat');
  assert.equal(guideThread(state, 'a', 'assistant', 'qwen2.5:7b'), undefined);
  assert.equal(guideThread(state, 'b', 'assistant', target), undefined);
  assert.equal(guideThread(state, 'a', 'another', target), undefined);
  state.conversations[0].accountId = 'b';
  assert.equal(guideThread(state, 'b', 'assistant', target), undefined);
});
test('Não reaproveita histórico comum ou excluído', () => {
  const state = history();
  state.messages.unshift({ ...state.messages[0], id: 'first', text: 'outro assunto' });
  assert.equal(guideThread(state, 'a', 'assistant', target), undefined);
  state.conversations = [];
  assert.equal(guideThread(state, 'a', 'assistant', target), undefined);
});
