import type { Provider } from './contracts.js';

export type Brand =
  | Provider
  | 'qwen'
  | 'meta'
  | 'mistral'
  | 'gemma'
  | 'deepseek'
  | 'higgsfield'
  | 'kling'
  | 'bytedance'
  | 'google';
const families: [RegExp, Brand][] = [
  [/^(qwen|qwq)/, 'qwen'],
  [/^(code)?llama/, 'meta'],
  [/^(mistral|mixtral|ministral|codestral|devstral|magistral)/, 'mistral'],
  [/^(code)?gemma/, 'gemma'],
  [/^deepseek/, 'deepseek'],
];
/** Modelos locais mostram a família quando o nome é conhecido. Os demais mostram o serviço. */
export function brandOf(provider: Provider, model = ''): Brand {
  if (provider !== 'ollama') return provider;
  const name = model.toLowerCase().split('/').pop()!;
  return families.find(([rule]) => rule.test(name))?.[1] ?? 'ollama';
}
