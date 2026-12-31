import type { Account, Flow, FlowRole, NewFlowStep } from './contracts.js';

// Mesmo comprimento do original, para reaproveitar as posições.
const plain = (text: string) => text.replace(/[À-ÿ]/g, (c) => c.normalize('NFD')[0]).toLowerCase();
const generic =
  /^(mini|latest|instruct|chat|code|coder|preview|fast|text|vision|turbo|base|model)$/;
const review = /\b(revis|review|confir|confer|verifi|avali|valid)\w*/;
const execute = /\b(execut|rod[ae]|rodar|test[ae]|aplic|aplique|instal|corrij|corrig)\w*/;
// "depois você revisa" volta para o primeiro modelo citado.
const pronoun =
  /\b(?:voce|vc|tu)\s+(?=(?:mesmo\s+)?(?:revis|confir|confer|verifi|avali|valid|execut|rod|test|cri|corrig|corrij))/g;

export function usable(accounts: Account[]) {
  return accounts.filter(
    (a) => a.provider !== 'comfyui' && a.connected && !a.paused && a.models.length,
  );
}
function roleOf(task: string): FlowRole {
  const t = plain(task);
  const r = t.search(review);
  const e = t.search(execute);
  if (r >= 0 && (e < 0 || r < e)) return 'review';
  return e >= 0 ? 'execute' : 'create';
}
function tidy(task: string) {
  const clean = task
    .replace(/^[\s,.;:!-]+/, '')
    .replace(
      /[\s,.;:]*(?:\b(?:e|depois|então|aí|em seguida|por fim)\b[\s,]*)*(?:\b(?:mand[ae]|peça|pede|pass[ae]|deix[ae])\b\s*)?(?:\b(?:para|pra|pro|ao|à|o|a)\b\s*)*$/i,
      '',
    );
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}
/** Sugestão feita no próprio app, sem consultar modelos. Vazia quando há menos de duas partes. */
export function splitSteps(
  text: string,
  accounts: Account[],
  chat?: { accountId: string | null; model: string },
): NewFlowStep[] {
  const input = plain(text);
  const words = new Map<string, { accountId: string; model: string }>();
  // A conta da conversa tem preferência quando duas atendem ao mesmo nome.
  const order = usable(accounts).sort(
    (a, b) => Number(b.id === chat?.accountId) - Number(a.id === chat?.accountId),
  );
  const add = (word: string, a: Account, model: string) => {
    const key = plain(word.trim());
    if (key.length > 2 && !words.has(key)) words.set(key, { accountId: a.id, model });
  };
  const standard = (a: Account) =>
    a.id === chat?.accountId && a.models.some((m) => m.id === chat.model)
      ? chat.model
      : a.models[0].id;
  for (const a of order) add(a.name, a, standard(a));
  for (const a of order) if (a.provider !== 'ollama') add(a.provider, a, standard(a));
  for (const a of order)
    for (const m of a.models)
      for (const word of plain(m.id).match(/[a-z]{4,}/g) ?? [])
        if (!generic.test(word)) add(word, a, m.id);
  if (!words.size) return [];
  const names = [...words.keys()]
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const found = [
    ...input.matchAll(new RegExp(`(?<![\\w-])(?:${names.join('|')})(?![\\w-])`, 'g')),
  ].map((m) => ({ at: m.index, end: m.index + m[0].length, target: words.get(m[0])! }));
  if (!found.length) return [];
  for (const m of input.matchAll(pronoun))
    if (m.index > found[0].at)
      found.push({ at: m.index, end: m.index + m[0].length, target: found[0].target });
  found.sort((a, b) => a.at - b.at);
  if (found.length < 2) return [];
  return found.slice(0, 8).map((f, i) => {
    const task = tidy(text.slice(f.end, found[i + 1]?.at));
    const role = roleOf(task);
    return { ...f.target, task, role: i === 0 && role === 'review' ? 'create' : role };
  });
}
/** Pior caso: cada correção repete da execução até a revisão. */
export function maxCalls(steps: { role: FlowRole }[], limit: number) {
  const loops = steps.map((s, i) => {
    if (s.role !== 'review') return 0;
    const before = steps.slice(0, i).map((p) => p.role);
    const run = before.lastIndexOf('execute');
    const other = Math.max(before.lastIndexOf('create'), 0);
    return i - (run >= 0 ? run : other) + 1;
  });
  return steps.length + limit * Math.max(0, ...loops);
}
/** Troca o marcador do fim da resposta por um texto legível. */
export function readableMark(text: string) {
  return text.replace(
    /(^|\n)[ \t]*\[{1,2}etapa:([^\n]*?)\]{1,2}\s*$/,
    (_, start: string, raw: string) => {
      try {
        const mark = JSON.parse(raw) as {
          resultado: string;
          motivo?: string;
          problemas?: string[];
        };
        if (mark.resultado === 'corrigir')
          return `${start}**Revisão: corrigir**\n${(mark.problemas ?? []).map((p) => '- ' + p).join('\n')}`;
        if (mark.resultado === 'parar') return `${start}**Parou:** ${mark.motivo ?? ''}`;
        return (
          start + (mark.resultado === 'aprovado' ? '**Revisão: aprovado**' : '**Etapa concluída**')
        );
      } catch {
        return _;
      }
    },
  );
}
export const canAccept = (f: Flow) => {
  const step = f.steps[f.at];
  return !!step.answer && step.answer === step.run;
};
