import assert from 'node:assert/strict';
import test from 'node:test';
import { assess } from '../src/shared/hardware.js';

const pc = {
  cpu: 'CPU',
  gpu: '',
  build: 22631,
  os: 'Windows 11',
  ram: 16 * 2 ** 30,
  app: { drive: 'C:', free: 8e9 },
  models: { drive: 'C:', free: 8e9 },
  ollama: false,
};
const model = { mb: 4700, ram: 16 };
test('Ollama e modelo dividem a capacidade do mesmo disco', () => {
  assert.equal(assess(pc, model, false, false).blocked, true);
  assert.equal(assess(pc, model, true, false).title, 'Compatível');
  assert.equal(
    assess({ ...pc, models: { drive: 'D:', free: 5e9 } }, model, false, false).blocked,
    false,
  );
});
test('RAM baixa e dados ausentes geram avisos, sem bloquear por estimativa', () => {
  for (const partial of [{ ram: 8 * 2 ** 30 }, { models: null }, { build: 0 }]) {
    const result = assess({ ...pc, ...partial }, model, true, false);
    assert.equal(result.blocked, false);
    assert.ok(result.reason);
  }
});
test('Modelo instalado dispensa espaço para novo download', () => {
  assert.equal(
    assess({ ...pc, models: { drive: 'C:', free: 0 } }, model, true, true).title,
    'Compatível',
  );
});
