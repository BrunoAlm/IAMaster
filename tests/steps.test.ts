import test from 'node:test';
import assert from 'node:assert/strict';
import { maxCalls, readableMark, splitSteps } from '../src/shared/steps.js';
import type { Account } from '../src/shared/contracts.js';

const account = (id: string, provider: Account['provider'], name: string, ...models: string[]) =>
  ({
    id,
    provider,
    name,
    connected: true,
    paused: false,
    models: models.map((m) => ({ id: m })),
  }) as unknown as Account;
const accounts = [
  account('c', 'claude', 'Claude pessoal', 'claude-opus', 'claude-sonnet'),
  account('x', 'codex', 'Trabalho', 'gpt-main'),
  account('o', 'ollama', 'Ollama', 'qwen3:8b'),
];
const phrase =
  'claude crie um código pra otimizar renderização de video do sistema de videos nosso e mande o codex executar depois você revisa';

test('the user phrase becomes create, execute and review', () => {
  const steps = splitSteps(phrase, accounts);
  assert.deepEqual(
    steps.map((s) => [s.accountId, s.role, s.task]),
    [
      [
        'c',
        'create',
        'Crie um código pra otimizar renderização de video do sistema de videos nosso',
      ],
      ['x', 'execute', 'Executar'],
      ['c', 'review', 'Revisa'],
    ],
  );
  assert.equal(maxCalls(steps, 2), 7);
  assert.equal(maxCalls(steps, 0), 3);
});
test('accounts and models can be named, and one mention is not a flow', () => {
  const named = splitSteps('Sonnet escreva o texto, qwen resuma e trabalho confira', accounts);
  assert.deepEqual(
    named.map((s) => [s.accountId, s.model, s.role]),
    [
      ['c', 'claude-sonnet', 'create'],
      ['o', 'qwen3:8b', 'create'],
      ['x', 'gpt-main', 'review'],
    ],
  );
  assert.deepEqual(splitSteps('Claude, explique para você entender', accounts), []);
  assert.deepEqual(splitSteps('Escreva um texto', accounts), []);
  assert.deepEqual(splitSteps(phrase, []), []);
});
test('the chat model is preferred and unavailable accounts stay out', () => {
  const steps = splitSteps(phrase, accounts, { accountId: 'c', model: 'claude-sonnet' });
  assert.equal(steps[0].model, 'claude-sonnet');
  const off = accounts.map((a) => (a.id === 'x' ? { ...a, connected: false } : a));
  assert.ok(splitSteps(phrase, off).every((s) => s.accountId === 'c'));
});
test('only the final mark is made readable', () => {
  const mark = '[[etapa:{"resultado":"corrigir","problemas":["Falta medir"]}]]';
  assert.equal(readableMark('Vi tudo\n' + mark), 'Vi tudo\n**Revisão: corrigir**\n- Falta medir');
  assert.equal(readableMark('[etapa:{"resultado":"aprovado"}]'), '**Revisão: aprovado**');
  assert.equal(readableMark(mark + '\nfim'), mark + '\nfim');
});
