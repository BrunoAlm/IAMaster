import test from 'node:test';
import assert from 'node:assert/strict';
import { findMention, insertMention, mentionMenu, toolsFor } from '../src/shared/mentions.js';
import type { Account } from '../src/shared/contracts.js';

const account = (provider: Account['provider'], ...models: string[]) =>
  ({ id: provider, provider, models: models.map((id) => ({ id })) }) as unknown as Account;
const tools = toolsFor([account('codex', 'gpt'), account('ollama', 'qwen3', 'qwen3:8b')]);
const found = (text: string) => {
  const m = findMention(text, tools);
  return m && [m.tool.id, m.text];
};
const menu = (text: string) => mentionMenu(text, text.length, tools)?.options.map((t) => t.id);

test('the ways of calling a tool reach it without the mention in the text', () => {
  for (const [text, id] of [
    ['@gerar imagem ComfyUI um farol', 'comfyui'],
    ['@Imagem ComfyUI um farol', 'comfyui'],
    ['um farol @comfyui', 'comfyui'],
    ['@imagem codex: um farol', 'codex'],
    ['@gerar vídeo Higgsfield um farol', 'higgsfield'],
    ['@criar um vídeo no Google Flow, um farol', 'flow'],
    ['@flow um farol', 'flow'],
    ['@qwen3:8b um farol', 'local:qwen3:8b'],
    ['@qwen3 um farol', 'local:qwen3'],
  ])
    assert.deepEqual(found(text), [id, 'um farol'], text);
  for (const tool of tools) assert.equal(found(`@${tool.token} a`)?.[0], tool.id);
});
test('ordinary text is never taken as a tool', () => {
  for (const text of ['ana@flow.com', '@flow/parser', '@codex revise', 'use o ComfyUI', '@flowers'])
    assert.equal(found(text), null, text);
});
test('the menu follows what is typed and gets out of the way', () => {
  assert.equal(menu('oi @')?.length, tools.length);
  assert.deepEqual(menu('@vídeo'), ['higgsfield', 'flow']);
  assert.deepEqual(menu('@gerar im'), ['comfyui', 'codex']);
  assert.deepEqual(menu('@qwen3'), ['local:qwen3', 'local:qwen3:8b']);
  for (const text of ['ana@', '@ ', '@flow', '@Imagem ComfyUI ', '@Vídeo Flow um', '@joão'])
    assert.equal(menu(text), undefined, text);
});
test('picking keeps the message and replaces an earlier tool', () => {
  const flow = tools.find((t) => t.id === 'flow')!;
  const text = '@Imagem ComfyUI um farol @vi ao mar';
  const start = text.indexOf('@vi');
  assert.deepEqual(insertMention(text, start, start + 3, flow, tools), {
    text: 'um farol @Vídeo Flow ao mar',
    caret: 21,
  });
});
