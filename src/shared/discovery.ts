import { assess, type Hardware } from './hardware.js';

export const goals = [
  'Conversar e escrever',
  'Programar',
  'Estudar e resolver problemas',
  'Criar roteiros e prompts',
];
export const priorities = ['Respostas rápidas', 'Equilíbrio', 'Mais qualidade'];
export const limits = [2000, 5000, 10000, 0];
export const limitLabel = (mb: number) => (mb ? 'Até ' + mb / 1000 + ' GB' : 'Sem limite');
export type Profile = { goal: string; priority: string; limit: number };
export type Entry = { id: string; rank: number; thinking: boolean };
export type Model = {
  id: string;
  use: string;
  ram: number;
  mb: number;
  popular?: number;
  recent?: number;
  dynamic?: boolean;
  thinking?: boolean;
};
export function recommendedRam(mb: number) {
  return (
    [8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 512, 1024].find((n) => n >= mb / 800 + 4) ??
    Math.ceil(mb / 800 + 4)
  );
}
export function mergeCatalog(base: Model[], popular: Entry[], recent: Entry[]): Model[] {
  const models = new Map<string, Model>(base.map((m) => [m.id, { ...m }]));
  for (const sort of ['popular', 'recent'] as const) {
    for (const { id, rank, thinking } of sort === 'popular' ? popular : recent) {
      const match = /^[a-z0-9][a-z0-9._-]*:e?(\d+(?:\.\d+)?)b$/i.exec(id);
      if (!match) continue;
      const mb = Math.round(Number(match[1]) * 650 + 400);
      const m: Model = models.get(id) ?? {
        id,
        mb,
        ram: recommendedRam(mb),
        dynamic: true,
        use: /code|devstral|program/i.test(id)
          ? 'Programação'
          : thinking
            ? 'Raciocínio'
            : 'Uso geral',
      };
      m[sort] = rank;
      m.thinking = thinking;
      models.set(id, m);
    }
  }
  return [...models.values()];
}

export function rankModels(
  models: Model[],
  profile: Profile,
  pc: Hardware | null,
  connected: boolean,
  installed: string[],
) {
  const target =
    [1500, 5000, 16000][priorities.indexOf(profile.priority)] *
    (profile.goal === goals[3] ? 1.5 : 1);
  return models
    .flatMap((m) => {
      const ready = connected && installed.includes(m.id);
      const verdict = pc ? assess(pc, m, connected, ready) : null;
      if (
        (profile.limit && !ready && m.mb > profile.limit) ||
        verdict?.blocked ||
        (pc?.ram && pc.ram < m.ram * 2 ** 30)
      )
        return [];
      const code = m.use === 'Programação';
      const fit =
        profile.goal === goals[1]
          ? code
          : profile.goal === goals[2]
            ? m.thinking && !code
            : !code && !m.thinking;
      const score =
        (fit ? 5 : 0) +
        Number(ready) * 0.5 +
        1 / (1 + (m.popular ?? 100) / 10) -
        Math.abs(Math.log2(m.mb / target));
      return [{ m, score, verdict, ready, fit }];
    })
    .sort((a, b) => b.score - a.score);
}
