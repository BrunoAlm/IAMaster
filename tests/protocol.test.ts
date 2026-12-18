import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JsonLines } from '../src/main/providers/jsonl.js';
import { codexQuotas, CODEX_CHAT_CONFIG } from '../src/main/providers/codex.js';
import { claudeQuota, CLAUDE_CHAT_ARGS } from '../src/main/providers/claude.js';
import { profileEnvironment } from '../src/main/providers/process.js';
test('JSONL handles partial lines and multiple events without merging text', () => {
  const decoder = new JsonLines();
  assert.deepEqual(decoder.push('{"method":"future'), []);
  assert.deepEqual(decoder.push('/event","params":{}}\n{"id":1,"result":{}}\n'), [
    { method: 'future/event', params: {} },
    { id: 1, result: {} },
  ]);
  assert.throws(() => decoder.push('not json\n'));
});
test('Codex keeps every quota bucket/window, converts seconds and does not fabricate absent values', () => {
  // Synthetic fixture based on the documented protocol, not a captured live account.
  const q = codexQuotas(
    {
      rateLimitsByLimitId: {
        codex: {
          limitId: 'codex',
          primary: { usedPercent: 10, windowDurationMins: 300, resetsAt: 1234 },
          secondary: { usedPercent: 40 },
        },
        other: { limitId: 'other', primary: { usedPercent: 80 } },
      },
    },
    500,
  );
  assert.equal(q.length, 3);
  assert.equal(q[0].resetsAt, 1234000);
  assert.equal(q[1].resetsAt, null);
  assert.equal(q[2].bucket, 'other');
  assert.equal(q[0].observedAt, 500);
  assert.equal(codexQuotas({ rateLimits: { primary: {} } })[0].usedPercent, null);
  assert.deepEqual(codexQuotas({}), []);
});
test('Claude optional quota fields remain unknown and rejected status blocks the window', () => {
  const [q] = claudeQuota({
    type: 'rate_limit_event',
    rate_limit_info: { status: 'rejected', utilization: 0.8, resetsAt: 123 },
  });
  assert.equal(q.usedPercent, 80);
  assert.equal(q.resetsAt, 123000);
  assert.equal(q.blocked, true);
  assert.equal(claudeQuota({ rate_limit_info: {} })[0].usedPercent, null);
});
test('profiles preserve parent environment and remove inherited API/token/provider credentials', () => {
  const previous = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'synthetic-secret';
  try {
    const a = profileEnvironment('claude', 'profile-a');
    const b = profileEnvironment('claude', 'profile-b');
    assert.equal(a.ANTHROPIC_API_KEY, undefined);
    assert.equal(a.CLAUDE_CONFIG_DIR, 'profile-a');
    assert.equal(b.CLAUDE_CONFIG_DIR, 'profile-b');
    assert.equal(process.env.ANTHROPIC_API_KEY, 'synthetic-secret');
  } finally {
    if (previous === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = previous;
  }
});
test('subscription chat configuration disables tools and keeps official authentication', () => {
  assert.equal(CODEX_CHAT_CONFIG['features.shell_tool'], false);
  assert.equal(CODEX_CHAT_CONFIG['features.apps'], false);
  assert.equal(CODEX_CHAT_CONFIG['features.hooks'], false);
  assert.equal(CLAUDE_CHAT_ARGS.includes('--bare'), false);
  assert.equal(CLAUDE_CHAT_ARGS[CLAUDE_CHAT_ARGS.indexOf('--tools') + 1], '');
  assert.equal(CLAUDE_CHAT_ARGS.includes('--safe-mode'), true);
  assert.equal(CLAUDE_CHAT_ARGS.includes('--restricted'), true);
});
