import test from 'node:test';
import assert from 'node:assert/strict';
import { communitySearch, communityResults } from '../src/shared/community.js';

test('Portuguese and English search terms activate the filter without losing the name', () => {
  assert.deepEqual(communitySearch('Sem Censura áudio'), { active: true, rest: 'áudio' });
  assert.deepEqual(communitySearch('Qwen UNCENSORED'), { active: true, rest: 'Qwen' });
  assert.equal(communitySearch('llama2-uncensored:7b').rest, 'llama2-uncensored:7b');
  assert.equal(communitySearch('Qwen').active, false);
});
test('offline examples cover each type and only text uses the Ollama installer', () => {
  const rows = communityResults([], [], 'Todos', '');
  assert.deepEqual(
    communityResults([], [], 'Todos', 'texto'),
    rows.filter((r) => r.kind === 'Texto'),
  );
  assert.deepEqual(
    rows.slice(0, 3).map((r) => r.kind),
    ['Texto', 'Imagem', 'Áudio'],
  );
  assert.ok(rows.every((r) => !!r.model === (r.kind === 'Texto')));
  assert.ok(communityResults([], [], 'Áudio', 'audio').length >= 2);
  assert.equal(communityResults([], [], 'Imagem', 'voz').length, 0);
});
test('live results are merged by ID and unrelated Ollama models stay out', () => {
  const rows = communityResults(
    [{ id: 'base:8b', use: 'Chat', ram: 16, mb: 5000 }],
    [
      ['org/new', 'text-to-audio'],
      ['org/new', 'text-to-audio'],
    ],
    'Todos',
    '',
  );
  assert.equal(rows.filter((r) => r.id === 'org/new').length, 1);
  assert.ok(!rows.some((r) => r.id === 'base:8b'));
});
