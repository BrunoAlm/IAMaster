import type { Account, Provider } from './contracts.js';
import type { Brand } from './brand.js';

export type Tool = {
  id: string;
  /** Texto que entra na mensagem, sem o arroba. */
  token: string;
  label: string;
  detail: string;
  words: string;
  pattern: string;
  brand?: Brand;
  provider?: Provider;
  model?: string;
};
export interface Mention {
  tool: Tool;
  start: number;
  end: number;
  /** Mensagem sem a citação. É isto que vai para a ferramenta. */
  text: string;
}

// Mesmo comprimento do original, para reaproveitar as posições.
const plain = (text: string) => text.replace(/[À-ÿ]/g, (c) => c.normalize('NFD')[0]).toLowerCase();
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const verb = '(?:(?:gerar?|gere|criar?|crie) +(?:uma? +)?)?';
const by = '(?:(?:no|na|pelo|com) +(?:o +)?)?';

/** Tudo o que o arroba pode chamar. Modelos do Ollama entram mesmo desconectados, para nunca virarem texto comum. */
export function toolsFor(accounts: Account[]): Tool[] {
  const locals = new Set(
    accounts.filter((a) => a.provider === 'ollama').flatMap((a) => a.models.map((m) => m.id)),
  );
  return [
    {
      id: 'comfyui',
      token: 'Imagem ComfyUI',
      label: 'Gerar imagem no ComfyUI',
      detail: 'Neste PC, sem créditos',
      words: 'gerar criar uma imagem foto no pelo com comfyui local',
      pattern: `${verb}(?:imagem +)?${by}comfy(?: ?ui)?`,
      brand: 'comfyui',
    },
    ...(accounts.some((a) => a.provider === 'codex')
      ? [
          {
            id: 'codex',
            token: 'Imagem Codex',
            label: 'Gerar imagem no Codex',
            detail: 'Usa a cota da conta Codex',
            words: 'gerar criar uma imagem foto no pelo com codex',
            pattern: `${verb}imagem +${by}codex`,
            brand: 'codex' as const,
          },
        ]
      : []),
    {
      id: 'higgsfield',
      token: 'Vídeo Higgsfield',
      label: 'Criar vídeo no Higgsfield',
      detail: 'Mostra o preço antes de gerar',
      words: 'gerar criar um video no pelo com higgsfield',
      pattern: `${verb}(?:video +)?${by}higgsfield`,
      brand: 'higgsfield',
    },
    {
      id: 'flow',
      token: 'Vídeo Flow',
      label: 'Criar vídeo no Google Flow',
      detail: 'O Claude prepara no Chrome e para no preço',
      words: 'gerar criar um video no pelo com google flow',
      pattern: `${verb}(?:video +)?${by}(?:google +)?flow`,
      brand: 'google',
    },
    ...[...locals].map((model) => ({
      id: `local:${model}`,
      token: model,
      label: model,
      detail: 'Envia só este texto ao modelo local',
      words: plain(`modelo local ollama ${model}`),
      pattern: escape(plain(model)),
      provider: 'ollama' as const,
      model,
    })),
  ];
}

/** Primeira ferramenta citada. O arroba precisa abrir uma palavra, então e-mails não contam. */
export function findMention(text: string, tools: Tool[]): Mention | null {
  const input = plain(text);
  let found: Omit<Mention, 'text'> | null = null;
  for (const tool of tools) {
    const m = new RegExp(`(?<!\\S)@(?:${tool.pattern})(?![\\w/-]|[.:]\\w)`).exec(input);
    if (!m) continue;
    const end = m.index + m[0].length;
    if (!found || m.index < found.start || (m.index === found.start && end > found.end))
      found = { tool, start: m.index, end };
  }
  if (!found) return null;
  const before = text.slice(0, found.start);
  const after = text.slice(found.end).replace(/^[ ,:]+/, '');
  return { ...found, text: (before + after).trim() };
}

/** Opções do menu para o arroba que está sendo digitado antes do cursor. */
export function mentionMenu(text: string, caret: number, tools: Tool[]) {
  const typed = /(?<!\S)@(?!\s)([^\n@]{0,60})$/.exec(text.slice(0, caret));
  if (!typed) return null;
  const words = plain(typed[1]).split(/\s+/).filter(Boolean);
  const options = tools.filter((t) => words.every((w) => t.words.includes(w)));
  if (!options.length) return null;
  // Citação completa e sem outra opção parecida: o Enter já envia.
  const done = findMention(text.slice(typed.index, caret), tools);
  if (done && (done.end < typed[0].length || options.length === 1)) return null;
  return { start: typed.index, options };
}

/** Troca o que foi digitado pela citação escolhida. Só uma ferramenta vale por mensagem. */
export function insertMention(
  text: string,
  start: number,
  caret: number,
  tool: Tool,
  tools: Tool[],
) {
  const clean = (part: string) => {
    const m = findMention(part, tools);
    return m ? part.slice(0, m.start) + part.slice(m.end).replace(/^ /, '') : part;
  };
  const head = `${clean(text.slice(0, start))}@${tool.token} `;
  return { text: head + clean(text.slice(caret)).replace(/^ +/, ''), caret: head.length };
}
