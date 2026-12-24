import { mergeCatalog, type Model } from './discovery.js';

export type HubModel = [string, 'text-to-image' | 'text-to-speech' | 'text-to-audio'];
export const mediaTypes = ['Todos', 'Texto', 'Imagem', 'Áudio'] as const;
export type Medium = (typeof mediaTypes)[number];

const examples: HubModel[] = [
  ['Noctaluna/Noct-Q-Uncensored-Qwen-Image-2.1', 'text-to-image'],
  ['MrDragonFox/baddy_S3_EXP_3', 'text-to-speech'],
  ['Noctaluna/Krea2-Noct-Uncensored', 'text-to-image'],
  ['rodrigomt/LFM3-Omni-2B-heretic', 'text-to-speech'],
];
const offline = mergeCatalog(
  [],
  ['llama2-uncensored:7b', 'wizard-vicuna-uncensored:7b'].map((id, rank) => ({
    id,
    rank,
    thinking: false,
  })),
  [],
);
const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const keyword = /(?:^|\s)(?:sem\s+censura|uncensored)(?=\s|$)/i;
export function communitySearch(query: string) {
  return { active: keyword.test(query), rest: query.replace(keyword, ' ').trim() };
}

type Result = { id: string; kind: Exclude<Medium, 'Todos'>; label: string; model?: Model };
export function communityResults(models: Model[], hub: HubModel[], medium: Medium, query: string) {
  const groups: Record<Result['kind'], Result[]> = { Texto: [], Imagem: [], Áudio: [] };
  const seen = new Set<string>();
  const terms = normalize(query).split(/\s+/);
  function add(row: Result) {
    if (seen.has(row.id)) return;
    seen.add(row.id);
    const text = normalize(
      [
        row.id,
        row.kind,
        row.label,
        row.kind === 'Imagem' ? 'imagens' : row.kind === 'Áudio' ? 'audio' : 'chat',
      ].join(' '),
    );
    if (terms.every((t) => (t === 'texto' ? row.kind === 'Texto' : text.includes(t))))
      groups[row.kind].push(row);
  }
  for (const model of [...models, ...offline]) {
    if (/uncensored|^dolphin-(llama3|mistral|phi):/.test(model.id))
      add({ id: model.id, kind: 'Texto', label: 'Ollama', model });
  }
  for (const [id, task] of [...examples, ...hub]) {
    add({
      id,
      kind: task === 'text-to-image' ? 'Imagem' : 'Áudio',
      label:
        task === 'text-to-speech'
          ? 'Síntese de voz'
          : task === 'text-to-image'
            ? 'Texto para imagem'
            : 'Texto para áudio',
    });
  }
  if (medium !== 'Todos') return groups[medium];
  // Alternate the media types so one large catalog cannot bury all others.
  const lists = Object.values(groups);
  const all: Result[] = [];
  for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++)
    for (const list of lists) if (list[i]) all.push(list[i]);
  return all;
}
