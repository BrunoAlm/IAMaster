import test from 'node:test';
import assert from 'node:assert/strict';
import { brandOf } from '../src/shared/brand.js';

test('local models show their family and unknown names fall back to Ollama', () => {
  const of = (m: string) => brandOf('ollama', m);
  assert.deepEqual(
    ['qwen2.5:1.5b', 'llama2-uncensored:7b', 'mistral:7b', 'gemma3:4b', 'deepseek-r1:8b'].map(of),
    ['qwen', 'meta', 'mistral', 'gemma', 'deepseek'],
  );
  assert.equal(of('user/Qwen3:8b'), 'qwen');
  assert.equal(of('tinyllama:1b'), 'ollama');
  assert.equal(of(''), 'ollama');
  assert.equal(brandOf('claude', 'qwen'), 'claude');
});
