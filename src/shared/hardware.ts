type Disk = { drive: string; free: number };
export type Hardware = {
  ram: number;
  cpu: string;
  gpu: string;
  os: string;
  build: number;
  models: Disk | null;
  app: Disk | null;
  ollama: boolean;
};
export const gb = (bytes: number) =>
  (bytes / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB';
export const memory = (pc: Hardware) =>
  pc.ram
    ? (pc.ram / 2 ** 30).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' GB'
    : 'Indisponível';

export function assess(
  pc: Hardware,
  model: { mb: number; ram: number },
  connected: boolean,
  installed: boolean,
) {
  const needsApp = !pc.ollama && !connected;
  const shared = needsApp && pc.app?.drive === pc.models?.drive;
  const download = installed ? 0 : model.mb * 1e6;
  const appSpace = 4e9;
  const blocked: string[] = [];
  const warnings: string[] = [];
  if (pc.build && pc.build < 19045)
    blocked.push('O Ollama requer Windows 10 22H2 ou mais recente.');
  if (needsApp && pc.app && !shared && pc.app.free < appSpace)
    blocked.push('O Ollama precisa de 4 GB em ' + pc.app.drive);
  if (pc.models && pc.models.free < download + (shared ? appSpace : 0))
    blocked.push(
      'Espaço insuficiente em ' +
        pc.models.drive +
        ' Reserve ' +
        gb(download + (shared ? appSpace : 0)) +
        ' para a instalação.',
    );
  if (pc.ram && pc.ram < model.ram * 2 ** 30)
    warnings.push('RAM abaixo da recomendada. O modelo pode ficar lento.');
  if (!pc.build || !pc.ram || (!installed && !pc.models) || (needsApp && !pc.app) || !pc.cpu)
    warnings.push('Alguns dados do PC estão indisponíveis.');
  return {
    blocked: !!blocked.length,
    title: blocked.length
      ? 'Incompatível'
      : warnings.length
        ? 'Verifique os requisitos'
        : 'Compatível',
    reason: [...blocked, ...warnings].join(' '),
  };
}
