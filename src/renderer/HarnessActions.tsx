import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { State, Entry, Reply, Command } from '../shared/contracts';
import type { Dispatch } from './Harness';
import { BrandSelect } from './Brand';
import { fresh, running, runTeam, type Step } from './teamRunner';

export function TeamEditor({
  entry,
  agents,
  state,
  extra,
}: {
  entry: Entry;
  agents: Entry[];
  state: State;
  extra: (d: Record<string, unknown>) => void;
}) {
  const steps: string[] = entry.extra?.steps ?? [];
  return (
    <>
      <label>
        Fluxo
        <select
          value={entry.extra?.mode ?? 'sequence'}
          onChange={(e) => extra({ mode: e.target.value })}
        >
          <option value="sequence">Sequência · passar o resultado ao próximo</option>
          <option value="compare">Comparar respostas independentes</option>
          <option value="parallel">Paralelo · último agente sintetiza</option>
        </select>
      </label>
      {steps.map((id, i) => (
        <div className="h-row" key={i}>
          {i + 1}. {agents.find((a) => a.id === id)?.title ?? 'Agente indisponível'}
          <button onClick={() => extra({ steps: steps.filter((_, j) => i !== j) })}>Remover</button>
        </div>
      ))}
      <label>
        Adicionar papel (até oito etapas)
        <BrandSelect
          disabled={steps.length >= 8}
          value=""
          pick={(id) => extra({ steps: [...steps, id] })}
          options={[
            { value: '', label: 'Agentes com modelo preferido', disabled: true },
            ...agents
              .filter((a) => a.extra?.route)
              .map((a) => {
                const [account, model] = JSON.parse(a.extra!.route) as string[];
                const provider = state.accounts.find((c) => c.id === account)?.provider;
                return { value: a.id, label: a.title, provider, model };
              }),
          ]}
        />
      </label>
      <small>
        Configure o modelo preferido em cada agente. Chamadas da mesma conta ou do mesmo grupo
        aguardam na fila.
      </small>
    </>
  );
}
export function Task({
  task,
  state,
  select,
  command,
  back,
}: {
  task: Entry;
  state: State;
  select: (id: string) => void;
  command: Dispatch;
  back: () => void;
}) {
  const control = running.get(task.id);
  const [pause, setPause] = useState(!!control?.paused);
  const [error, notice] = useState('');
  const team = state.entries?.find((e) => e.id === task.extra?.team && !e.disabled);
  return (
    <>
      <button onClick={back}>Voltar às tarefas</button>
      <h2>{task.title}</h2>
      <p>{task.body}</p>
      <strong>
        {!control && task.extra?.status === 'Executando' ? 'Interrompida' : task.extra?.status}
      </strong>
      {control && (
        <div className="h-row">
          <button
            onClick={() => {
              control.paused = !pause;
              setPause(!pause);
            }}
          >
            {pause ? 'Retomar' : 'Pausar próximas etapas'}
          </button>
          <button
            onClick={() => {
              control.cancel = true;
              for (const id of control.active) void command({ type: 'cancel', id });
            }}
          >
            Cancelar equipe
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!control && team && task.extra?.status !== 'Concluída' && (
        <button
          onClick={() =>
            void runTeam(team, task.project, state, command, task.body, task)
              .then(back)
              .catch((e) => notice(String(e)))
          }
        >
          Retomar etapas pendentes em nova tarefa
        </button>
      )}
      <div className="h-grid">
        {(task.extra?.steps as Step[]).map((s, i) => (
          <article className="h-card" key={i}>
            <strong>{s.title}</strong>
            <small>
              {s.model} · {s.status}
            </small>
            <p>{s.error}</p>
            <pre>
              {
                state.messages.find((m) => m.conversationId === s.chat && m.role === 'assistant')
                  ?.text
              }
            </pre>
            {s.chat && <button onClick={() => select(s.chat!)}>Abrir conversa</button>}
            {!control && team && (
              <button
                onClick={() =>
                  void runTeam(team, task.project, state, command, task.body, task, i)
                    .then(back)
                    .catch((e) => notice(String(e)))
                }
              >
                Repetir etapa em nova tarefa
              </button>
            )}
          </article>
        ))}
      </div>
    </>
  );
}

export function ToolBox({
  entry,
  extra,
  project,
  command,
}: {
  entry: Entry;
  extra?: (d: Record<string, unknown>) => void;
  state?: State;
  project?: string;
  command?: Dispatch;
}) {
  const driver = entry.extra?.driver ?? 'mcp';
  const rpc = !['unity', 'git'].includes(driver);
  const [out, set] = useState(''),
    [args, input] = useState('{}'),
    [name, pick] = useState(''),
    [busy, wait] = useState(false);
  if (extra)
    return (
      <>
        <label>
          Conector
          <select value={driver} onChange={(ev) => extra({ driver: ev.target.value })}>
            <option value="mcp">MCP local · HTTP</option>
            <option value="unity-mcp">Unity Editor · MCP do projeto</option>
            <option value="roblox">Roblox Studio · MCP nativo</option>
            <option value="godot">Godot · MCP da comunidade</option>
            <option value="unreal">Unreal Editor · MCP local</option>
            <option value="github">GitHub MCP · leitura</option>
            <option value="unity">Unity CLI · status dos editores</option>
            <option value="git">Git · status do projeto</option>
          </select>
        </label>
        {rpc && (
          <>
            {['mcp', 'unreal'].includes(driver) ? (
              <label>
                Endpoint local
                <input
                  placeholder="http://127.0.0.1:8080/mcp"
                  value={entry.extra?.endpoint ?? ''}
                  onChange={(ev) => extra({ endpoint: ev.target.value })}
                />
              </label>
            ) : (
              <small>
                Usa o servidor instalado neste computador. Verifique o editor e o projeto abertos
                antes de executar ações.
              </small>
            )}
            <label>
              Operações permitidas, separadas por vírgula
              <input
                value={entry.extra?.allow ?? ''}
                onChange={(ev) => extra({ allow: ev.target.value })}
              />
            </label>
            <small>
              A lista vazia permite somente descobrir ferramentas. Nunca inclua tokens ou senhas.
            </small>
          </>
        )}
      </>
    );
  async function run(operation: string) {
    if (busy) return;
    wait(true);
    try {
      const payload = operation ? JSON.parse(args) : {};
      if (
        operation &&
        !window.confirm(
          'Executar ' +
            operation +
            ' em ' +
            (entry.extra?.endpoint || driver) +
            '? Pode alterar dados. Confira os argumentos.\n' +
            args,
        )
      )
        return;
      const result = await invoke('harness_tool', {
        id: entry.id,
        revision: entry.revision,
        project,
        tool: operation,
        args: payload,
      });
      set(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
    } catch (e) {
      set('Erro · ' + String(e));
    } finally {
      wait(false);
    }
  }
  return (
    <details className="h-tools">
      <summary>Consultar ferramenta</summary>
      <button disabled={busy} onClick={() => void run('')}>
        {rpc ? 'Descobrir operações' : 'Consultar status'}
      </button>
      {rpc && entry.extra?.allow && (
        <>
          <select value={name} onChange={(e) => pick(e.target.value)}>
            <option value="">Escolha a operação</option>
            {entry.extra.allow.split(',').map((s: string) => (
              <option key={s}>{s.trim()}</option>
            ))}
          </select>
          <textarea value={args} onChange={(e) => input(e.target.value)} />
          <button disabled={busy || !name} onClick={() => void run(name)}>
            Revisar e executar
          </button>
        </>
      )}
      {out && (
        <>
          <pre>{out}</pre>
          {project && command && (
            <button
              onClick={() =>
                void command({
                  type: 'harness.save',
                  entry: {
                    ...fresh('page', project, entry.title + ' · resultado'),
                    body: out.slice(0, 290000),
                  },
                })
              }
            >
              Salvar no Conhecimento local
            </button>
          )}
        </>
      )}
    </details>
  );
}
