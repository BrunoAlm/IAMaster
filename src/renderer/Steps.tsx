import { useState } from 'react';
import { ArrowDown, ArrowUp, FolderOpen, Plus, Trash2 } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type {
  Account,
  Flow,
  FlowAction,
  FlowRole,
  NewFlow,
  NewFlowStep,
} from '../shared/contracts';
import { canAccept, maxCalls, usable } from '../shared/steps';

const roles: Record<FlowRole, string> = {
  create: 'Criar',
  execute: 'Executar',
  review: 'Revisar',
};
const status: Record<Flow['status'], string> = {
  running: 'Executando',
  done: 'Etapas concluídas',
  stopped: 'Aguardando sua decisão',
  cancelled: 'Etapas paradas por você',
  interrupted: 'Etapas interrompidas',
};

export function StepsEditor({
  goal: initialGoal,
  steps: initial,
  accounts,
  busy,
  run,
}: {
  goal: string;
  steps: NewFlowStep[];
  accounts: Account[];
  busy: boolean;
  run: (flow: NewFlow) => void;
}) {
  const [goal, setGoal] = useState(initialGoal);
  const [steps, setSteps] = useState(() =>
    initial.map((s) => ({ ...s, key: crypto.randomUUID() })),
  );
  const [folder, setFolder] = useState('');
  const [limit, setLimit] = useState(2);
  const [problem, setProblem] = useState('');
  const list = usable(accounts);
  const change = (i: number, patch: Partial<NewFlowStep>) =>
    setSteps(steps.map((s, j) => (i === j ? { ...s, ...patch } : s)));
  const move = (i: number, to: number) => {
    const next = [...steps];
    next.splice(to, 0, ...next.splice(i, 1));
    setSteps(next);
  };
  const reviews = steps.some((s) => s.role === 'review');
  const missing =
    steps.length < 2
      ? 'Use pelo menos duas etapas.'
      : steps[0].role === 'review'
        ? 'A primeira etapa não pode ser uma revisão.'
        : !goal.trim() || steps.some((s) => !s.task.trim())
          ? 'Preencha o objetivo e a tarefa de cada etapa.'
          : '';
  return (
    <form
      className="steps"
      onSubmit={(e) => {
        e.preventDefault();
        run({ goal, folder, limit, steps: steps.map(({ key: _, ...s }) => s) });
      }}
    >
      <label>
        Objetivo
        <textarea
          rows={3}
          maxLength={50000}
          value={goal}
          onChange={(e) => setGoal(e.target.value)}
        />
      </label>
      <label>
        Pasta do projeto (opcional)
        <span className="steps-row">
          <input
            value={folder}
            placeholder="C:\Projetos\videos"
            onChange={(e) => setFolder(e.target.value)}
          />
          <button
            type="button"
            className="outline-button"
            aria-label="Escolher pasta"
            title="Escolher pasta"
            onClick={() =>
              void invoke<string | null>('harness_pick_folder')
                .then((path) => path && setFolder(path))
                .catch((e) => setProblem(String(e)))
            }
          >
            <FolderOpen />
          </button>
        </span>
      </label>
      <ol>
        {steps.map((s, i) => (
          <li key={s.key}>
            <div className="steps-row">
              <strong>{i + 1}</strong>
              <select
                aria-label={`Papel da etapa ${i + 1}`}
                value={s.role}
                onChange={(e) => change(i, { role: e.target.value as FlowRole })}
              >
                {Object.entries(roles).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                className="steps-model"
                aria-label={`Modelo da etapa ${i + 1}`}
                value={JSON.stringify([s.accountId, s.model])}
                onChange={(e) => {
                  const [accountId, model] = JSON.parse(e.target.value) as [string, string];
                  change(i, { accountId, model });
                }}
              >
                {list.map((a) => (
                  <optgroup key={a.id} label={a.name}>
                    {a.models.map((m) => (
                      <option key={m.id} value={JSON.stringify([a.id, m.id])}>
                        {a.name} · {m.id}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <button
                type="button"
                className="icon-button"
                aria-label={`Subir etapa ${i + 1}`}
                disabled={!i}
                onClick={() => move(i, i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Descer etapa ${i + 1}`}
                disabled={i === steps.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remover etapa ${i + 1}`}
                disabled={steps.length <= 2}
                onClick={() => setSteps(steps.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </button>
            </div>
            <textarea
              aria-label={`Tarefa da etapa ${i + 1}`}
              placeholder="O que esta etapa deve fazer"
              rows={2}
              maxLength={10000}
              value={s.task}
              onChange={(e) => change(i, { task: e.target.value })}
            />
          </li>
        ))}
      </ol>
      <div className="steps-row">
        <button
          type="button"
          className="outline-button"
          disabled={steps.length >= 8 || !list.length}
          onClick={() =>
            setSteps([
              ...steps,
              { ...steps[steps.length - 1], task: '', role: 'execute', key: crypto.randomUUID() },
            ])
          }
        >
          <Plus /> Incluir etapa
        </button>
        {reviews && (
          <label className="steps-row">
            Correções permitidas
            <select value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p role="note">
        Até {maxCalls(steps, limit)} chamadas, que gastam a cota das contas escolhidas. Os modelos
        alteram arquivos deste PC sem pedir confirmação.
      </p>
      {(problem || missing) && <small role="status">{problem || missing}</small>}
      <button className="primary-button" disabled={busy || !!missing}>
        Executar etapas
      </button>
    </form>
  );
}

export function StepsStatus({
  flow,
  accounts,
  busy,
  stop,
  resume,
  close,
}: {
  flow: Flow;
  accounts: Account[];
  busy: boolean;
  stop: () => void;
  resume: (action: FlowAction) => void;
  close: () => void;
}) {
  const running = flow.status === 'running';
  const review = flow.steps[flow.at].role === 'review';
  return (
    <section className="steps steps-status" aria-label="Etapas">
      <div className="steps-row">
        <strong role="status">{status[flow.status]}</strong>
        {flow.corrections > 0 && (
          <small>
            Correção {flow.corrections} de {flow.limit}
          </small>
        )}
      </div>
      <ol>
        {flow.steps.map((s, i) => (
          <li key={i} aria-current={running && i === flow.at ? 'step' : undefined}>
            {roles[s.role]} · {accounts.find((a) => a.id === s.accountId)?.name ?? 'Conta removida'}{' '}
            · {s.model}
            <small>
              {' '}
              {flow.status === 'done' || i < flow.at
                ? '✓'
                : i > flow.at
                  ? 'aguardando'
                  : running
                    ? 'em andamento'
                    : 'parou aqui'}
            </small>
          </li>
        ))}
      </ol>
      {flow.notice && <p>{flow.notice}</p>}
      {!running && review && flow.problems.length > 0 && (
        <ul>
          {flow.problems.map((p, i) => (
            <li key={i}>{p}</li>
          ))}
        </ul>
      )}
      <div className="steps-row">
        {running ? (
          <button className="stop-button" onClick={stop}>
            ■ Parar tudo
          </button>
        ) : (
          <>
            {flow.status !== 'done' && (
              <>
                {canAccept(flow) && (
                  <button
                    className="outline-button"
                    disabled={busy}
                    onClick={() => resume('accept')}
                  >
                    {review ? 'Aprovar' : 'Considerar concluída e continuar'}
                  </button>
                )}
                {canAccept(flow) && review && (
                  <button
                    className="outline-button"
                    disabled={busy}
                    onClick={() => resume('return')}
                  >
                    Devolver para correção
                  </button>
                )}
                <button className="outline-button" disabled={busy} onClick={() => resume('repeat')}>
                  Repetir etapa {flow.at + 1}
                </button>
              </>
            )}
            <button className="outline-button" disabled={busy} onClick={close}>
              Fechar etapas
            </button>
          </>
        )}
      </div>
    </section>
  );
}
