import test from 'node:test';
import assert from 'node:assert/strict';
import { goals, priorities, rankModels, mergeCatalog } from '../src/shared/discovery.js';
const entry = { id: 'family:3b', thinking: true, rank: 0 };
const models = mergeCatalog(
  [],
  [entry, { ...entry, id: 'coder:7b', rank: 1 }, { ...entry, id: 'bad:cloud' }],
  [entry, { ...entry, id: 'new:1b', thinking: false, rank: 1 }],
);
const profile = { goal: goals[1], priority: priorities[1], limit: 5000 };
const pc = {
  ram: 8 * 2 ** 30,
  build: 22000,
  models: { drive: 'C', free: 10e9 },
  app: null,
  ollama: true,
  cpu: 'CPU',
  gpu: '',
  os: 'Windows',
};
test('deduplicates catalog ranks and excludes cloud aliases', () => {
  assert.equal(models.length, 3);
  assert.equal(models[0].recent, 0);
  assert.equal(models[0].popular, 0);
});
test('profile favors coding within disk, RAM and download constraints', () => {
  assert.equal(rankModels(models, profile, null, false, [])[0].m.id, 'coder:7b');
  assert.ok(!rankModels(models, profile, pc, true, []).some((r) => r.m.id === 'coder:7b'));
  assert.deepEqual(
    rankModels(models, { ...profile, limit: 2000 }, pc, true, []).map((r) => r.m.id),
    ['new:1b'],
  );
  assert.equal(
    rankModels(models, profile, { ...pc, models: { drive: 'C', free: 1 } }, true, []).length,
    0,
  );
});
test('installed models need no download', () => {
  assert.equal(
    rankModels(models, { ...profile, limit: 2000 }, null, true, ['coder:7b'])[0].m.id,
    'coder:7b',
  );
});
