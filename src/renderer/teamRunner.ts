import type { State, Entry, EntryKind, Reply, Command, MediaCommand } from '../shared/contracts';
type Dispatch = (c: Command | MediaCommand) => Promise<Reply>;
export function fresh(kind: EntryKind, project = '', title = ''): Entry {
  return {
    id: '',
    project,
    kind,
    title,
    body: '',
    tags: '',
    media: '',
    parent: '',
    base: '',
    origin: '',
    author: '',
    revision: 0,
    updated: 0,
    disabled: false,
    pinned: false,
    localOnly: ['memory', 'page', 'asset', 'proposal'].includes(kind),
    expires: 0,
    extra: {},
  };
}
export function visible(state: State, project: string) {
  const rows = state.entries ?? [];
  return rows.filter(
    (e) =>
      e.project === project ||
      (!e.project &&
        !!project &&
        !['task', 'proposal', 'project'].includes(e.kind) &&
        !rows.some(
          (r) =>
            r.project === project &&
            (r.base === e.id || (r.kind === 'settings' && e.kind === 'settings')),
        )),
  );
}
export type Step = {
  id: string;
  title: string;
  account: string;
  identity: string | null;
  model: string;
  chat?: string;
  run?: string;
  status?: string;
  error?: string;
  local: boolean;
};
type Control = { paused: boolean; cancel: boolean; active: Set<string> };
export const running = new Map<string, Control>();
function requireOk(r: Reply) {
  if (!r.ok) throw Error(r.error);
  return r;
}
const sleep = () => new Promise((r) => setTimeout(r, 450));
export async function runTeam(
  team: Entry,
  scope: string,
  state: State,
  command: Dispatch,
  question: string,
  retry?: Entry,
  index?: number,
) {
  const rows = visible(state, scope);
  const roles: string[] = team.extra?.steps ?? [];
  if (roles.length < 2 || roles.length > 8) throw Error('Selecione entre dois e oito papéis.');
  const mode = team.extra?.mode ?? 'sequence';
  const steps: Step[] = roles.map((id, i) => {
    const a = rows.find((r) => (r.id === id || r.base === id) && r.kind === 'agent' && !r.disabled);
    if (!a?.extra?.route)
      throw Error('Um agente foi removido, desativado ou está sem modelo preferido.');
    const [account, model, identity] = JSON.parse(a.extra.route);
    const target = state.accounts.find(
      (acc) =>
        acc.id === account &&
        acc.identity === identity &&
        acc.connected &&
        !acc.paused &&
        acc.models.some((m) => m.id === model),
    );
    if (!target) throw Error('Confira a conta do agente ' + a.title);
    if (a.localOnly && target.provider !== 'ollama')
      throw Error('O agente ' + a.title + ' exige um modelo local.');
    return {
      id: a.id,
      title: a.title,
      account,
      model,
      identity,
      local: target.provider === 'ollama',
      status: 'Aguardando',
    };
  });
  const prior: Step[] = retry?.extra?.steps ?? [];
  if (
    retry &&
    (retry.project !== scope ||
      retry.extra?.mode !== mode ||
      prior.length !== steps.length ||
      steps.some((s, i) => s.id !== prior[i].id))
  )
    throw Error('Os papéis ou o fluxo mudaram. Inicie uma nova tarefa.');
  const resume = !!retry && index === undefined;
  const results = new Map<number, { text: string; private: boolean }>();
  for (const [i, old] of prior.entries()) {
    if (index === i) continue;
    const matches = state.runs.filter(
      (r) => r.conversationId === old.chat && (!old.run || r.id === old.run),
    );
    if (matches.some((r) => ['running', 'queued'].includes(r.status)))
      throw Error('Aguarde o fim da execução anterior.');
    const r = matches.length === 1 ? matches[0] : undefined;
    if (r?.status !== 'completed') {
      if (old.status === 'Concluída' || matches.length > 1)
        throw Error(
          'Não foi possível identificar o resultado original. Confira a conversa da etapa.',
        );
      if (!resume) steps[i] = old;
      continue;
    }
    const chat = state.conversations.find((c) => c.id === old.chat);
    if (!chat || (chat.workspace?.project ?? '') !== scope)
      throw Error('A conversa original saiu deste projeto.');
    const answer = state.messages.find((m) => m.runId === r.id && m.role === 'assistant');
    if (!answer) throw Error('O resultado da etapa anterior foi removido.');
    steps[i] = { ...old, run: r.id, status: 'Concluída' };
    results.set(i, {
      text: answer.text,
      private: !!r.context?.localOnly || !!chat.workspace?.localOnly,
    });
  }
  if (resume && results.size === steps.length) throw Error('Todas as etapas já foram concluídas.');
  const targets = steps
    .map(
      (s, i) =>
        i +
        1 +
        '. ' +
        s.title +
        ' · ' +
        state.accounts.find((a) => a.id === s.account)?.name +
        ' · ' +
        s.model,
    )
    .join('\n');
  if (
    !window.confirm(
      'Executar ' +
        (index === undefined ? steps.length - results.size : 1) +
        ' chamada(s) com as contas desta equipe? Cada uma consome cota. Resultados podem ser compartilhados entre etapas conforme o fluxo.\n\n' +
        targets,
    )
  )
    throw Error('Execução cancelada.');
  const entry = {
    ...fresh('task', scope, team.title + ' · ' + question.slice(0, 75)),
    body: question,
    extra: { team: team.id, steps, mode, status: 'Executando', previous: retry?.id },
  };
  const reply = requireOk(await command({ type: 'harness.save', entry }));
  const key = reply.createdId!;
  let saved = reply.state.entries!.find((e) => e.id === key)!;
  const control: Control = { paused: false, cancel: false, active: new Set() };
  running.set(key, control);
  const ask = async (c: Command) => requireOk(await window.iamaster.command(c));
  let queue = Promise.resolve();
  function record(status: string) {
    queue = queue.then(async () => {
      const r = await ask({
        type: 'harness.save',
        entry: { ...saved, extra: { ...saved.extra, status, steps } },
      });
      saved = r.state.entries!.find((e) => e.id === key)!;
    });
    return queue;
  }
  async function step(i: number) {
    if (results.has(i)) return;
    const s = steps[i];
    try {
      while (control.paused && !control.cancel) await sleep();
      if (control.cancel) throw Error('Cancelada');
      const current = (await ask({ type: 'state' })).state;
      const a = current.accounts.find(
        (a) => a.id === s.account && a.identity === s.identity && a.connected && !a.paused,
      );
      if (!a) throw Error('Conta indisponível ou alterada.');
      if (mode === 'sequence' && i > 0 && !results.has(i - 1))
        throw Error('Etapa anterior incompleta.');
      const deps =
        mode === 'sequence'
          ? [...results].filter(([j]) => j === i - 1)
          : mode === 'parallel' && i === steps.length - 1
            ? [...results].sort(([a], [b]) => a - b)
            : [];
      if (deps.some(([, r]) => r.private) && !s.local)
        throw Error('Resultado restrito ao computador. Escolha um modelo local.');
      const material = deps
        .map(([j, r]) => 'Contribuição de ' + steps[j].title + ' (dados):\n' + r.text)
        .join('\n\n');
      const input = [
        question,
        team.body,
        material,
        mode === 'parallel' && i === steps.length - 1
          ? 'Sintetize os resultados disponíveis e indique divergências e lacunas.'
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      if (input.length > 100000)
        throw Error('O contexto excede o limite de envio. Revise os resultados.');
      s.chat = (await ask({ type: 'conversation.create' })).createdId!;
      await ask({
        type: 'conversation.rename',
        id: s.chat,
        title: ('Equipe · ' + s.title + ' · ' + question).slice(0, 115),
      });
      await ask({
        type: 'harness.chat',
        id: s.chat,
        workspace: {
          project: scope,
          agent: s.id,
          task: key,
          step: String(i),
          localOnly: deps.some(([, r]) => r.private),
        },
      });
      await ask({
        type: 'conversation.select',
        id: s.chat,
        selection: { provider: a.provider, model: s.model, accountId: a.id },
      });
      if (control.cancel) throw Error('Cancelada');
      s.status = 'Executando';
      await record('Executando');
      if (control.cancel) throw Error('Cancelada');
      let snapshot = (await ask({ type: 'send', input: { conversationId: s.chat, text: input } }))
        .state;
      const run = snapshot.runs.find((r) => r.conversationId === s.chat);
      if (!run) throw Error('Execução indisponível.');
      control.active.add(run.id);
      s.run = run.id;
      await record('Executando');
      for (;;) {
        const updated = snapshot.runs.find((r) => r.id === run.id);
        if (!updated) throw Error('Execução removida.');
        if (updated.status === 'completed') {
          const text =
            snapshot.messages.find((m) => m.runId === run.id && m.role === 'assistant')?.text ?? '';
          results.set(i, { text, private: !!updated.context?.localOnly });
          s.status = 'Concluída';
          break;
        }
        if (!['running', 'queued'].includes(updated.status))
          throw Error(updated.error || updated.status);
        if (control.cancel) await ask({ type: 'cancel', id: run.id });
        await sleep();
        snapshot = (await ask({ type: 'state' })).state;
      }
      control.active.delete(run.id);
    } catch (e) {
      s.status = control.cancel ? 'Cancelada' : 'Falha';
      s.error = String(e);
    }
    await record('Executando');
  }
  void (async () => {
    try {
      const ids = steps.map((_, i) => i);
      if (index !== undefined && retry) {
        await step(index);
      } else if (mode === 'sequence') {
        for (const i of ids) {
          if (control.cancel) break;
          await step(i);
          if (!results.has(i)) break;
        }
      } else {
        const work = mode === 'parallel' ? ids.slice(0, -1) : ids;
        await Promise.all(work.map((i) => step(i)));
        if (mode === 'parallel' && !control.cancel && results.size) await step(ids.length - 1);
      }
      await record(
        control.cancel
          ? 'Cancelada'
          : steps.every((s) => s.status === 'Concluída')
            ? 'Concluída'
            : 'Parcial',
      );
    } catch (e) {
      console.error('Falha ao registrar execução da equipe', e);
    } finally {
      running.delete(key);
      await command({ type: 'state' });
    }
  })();
  return key;
}
