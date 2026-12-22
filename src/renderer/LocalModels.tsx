import { Hint } from './Hint';
import { assess, memory, gb, type Hardware } from '../shared/hardware';
import { useState, useEffect } from 'react';
import { Channel, invoke } from '@tauri-apps/api/core';
import type { Command, Conversation, Reply, State } from '../shared/contracts';
import catalog from '../shared/local-models.json';

type Props = {
  state: State;
  chat?: Conversation;
  open: boolean;
  close: () => void;
  command: (c: Command) => Promise<Reply>;
  connect: () => void;
  useModel: (id: string) => void;
};

export function LocalModels({ state, chat, open, close, command, connect, useModel }: Props) {
  const local = state.accounts.find((a) => a.provider === 'ollama');
  const options = state.accounts
    .filter((a) => a.provider !== 'ollama' && a.connected)
    .flatMap((a) => a.models.map((m) => ({ key: a.id + '/' + m.id, a, m })));
  const [choice, choose] = useState('');
  const [index, pick] = useState(0);
  const [pc, setPC] = useState<Hardware | null>(null);
  const [scan, setScan] = useState(0);
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (!open) return;
    let active = true;
    setReading(true);
    invoke<Hardware>('pc_hardware')
      .then((data) => {
        if (active) setPC(data);
      })
      .catch(() => {
        if (active) setPC(null);
      })
      .finally(() => {
        if (active) setReading(false);
      });
    return () => {
      active = false;
    };
  }, [open, scan]);
  const [guide, setGuide] = useState<{ id: string; key: string }>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const selected =
    options.find((o) => o.key === choice) ??
    options.find(
      (o) =>
        o.a.provider === chat?.provider &&
        o.m.id === chat.model &&
        (!chat.accountId || chat.accountId === o.a.id),
    ) ??
    options[0];
  const model = catalog[index];
  const installed = local?.models.some((m) => m.id === model.id);
  const size = model.mb < 1000 ? model.mb + ' MB' : gb(model.mb * 1e6);
  const verdict = pc
    ? assess(pc, model, !!local?.connected, !!installed && !!local?.connected)
    : null;
  const specs = pc
    ? [
        pc.os,
        pc.cpu,
        pc.gpu,
        memory(pc) + ' RAM',
        pc.models && gb(pc.models.free) + ' livres para modelos',
        pc.app && gb(pc.app.free) + ' livres para o Ollama',
        verdict?.title,
        verdict?.reason,
      ]
        .filter(Boolean)
        .join(', ')
    : 'desconhecida';
  const key = JSON.stringify([selected?.key, index]);
  const run = state.runs.find((r) => r.conversationId === guide?.id);
  const answer = state.messages.find((m) => m.runId === run?.id && m.role === 'assistant');
  const pending = run?.status === 'running' || run?.status === 'queued';
  const ready = guide?.key === key && run?.status === 'completed' && answer?.text.trim();
  async function execute(c: Command) {
    const r = await command(c);
    if (!r.ok) throw Error(r.error);
    return r;
  }
  async function task(fn: () => Promise<void>) {
    setBusy(true);
    setStatus('');
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    setScan((n) => n + 1);
    const id =
      local?.id ??
      (
        await execute({
          type: 'account.create',
          input: { provider: 'ollama', name: 'Ollama local' },
        })
      ).createdId;
    if (id) await execute({ type: 'account.refresh', id });
  }
  async function ask() {
    const { a, m, key: chosen } = selected;
    choose(chosen);
    const id = (await execute({ type: 'conversation.create' })).createdId!;
    await execute({
      type: 'conversation.select',
      id,
      selection: { provider: a.provider, accountId: a.id, model: m.id },
    });
    const text = `Instalação guiada de ${model.id} via Ollama no IAMaster para Windows. Uso: ${model.use}. Download aproximado: ${size}. RAM recomendada: ${model.ram} GB. Configuração informada: ${specs.trim() || 'desconhecida'}. Ollama: ${local?.connected ? 'conectado' : 'não confirmado'}. Em até 150 palavras, avalie se cabe no PC, indique como conferir RAM e espaço livre se faltarem dados e oriente os passos: baixar e abrir o Ollama oficial se necessário, clicar em Atualizar, Instalar e testar um chat de texto. Sugira alternativa leve se necessário. Não execute comandos nem presuma acesso ao PC.`;
    await execute({ type: 'send', input: { conversationId: id, text } });
    setGuide({ id, key });
  }
  async function install() {
    setStatus('Iniciando download…');
    const progress = new Channel<string>();
    progress.onmessage = setStatus;
    await invoke('ollama_install', { model: model.id, guideRun: run?.id, progress });
    await refresh();
    setStatus('Download concluído. Atualizando modelos…');
  }
  if (!open) return null;
  return (
    <div className="modal-backdrop">
      <section
        className="modal local-models"
        role="dialog"
        aria-modal="true"
        aria-label="Modelos locais"
      >
        <button className="modal-close icon-button" onClick={close} aria-label="Fechar">
          ×
        </button>
        <h2>Modelos locais</h2>
        <div className="pc-row">
          <span>
            Ollama · {local?.connected ? 'Conectado' : pc?.ollama ? 'Detectado' : 'Sem conexão'}
          </span>
          <div>
            {!local?.connected && !pc?.ollama && !reading && (
              <button
                className="pc-link"
                disabled={busy}
                onClick={() => void task(() => invoke('ollama_download'))}
              >
                Baixar Ollama ↗
              </button>
            )}
            <button
              className="pc-link"
              disabled={busy || reading}
              onClick={() => void task(refresh)}
            >
              ↻ Atualizar
            </button>
          </div>
        </div>
        {local?.problem && !local.connected && <small>{local.problem}</small>}
        <label>
          Modelo
          <select
            disabled={busy || pending}
            value={index}
            onChange={(e) => {
              pick(Number(e.target.value));
              setStatus('');
              setError('');
            }}
          >
            {catalog.map((m, i) => (
              <option key={m.id} value={i}>
                {m.id} · {m.use}
              </option>
            ))}
          </select>
        </label>
        <div className="pc-summary">
          <div className="pc-row">
            <strong
              role="status"
              className={!reading && verdict?.title === 'Compatível' ? 'pc-ok' : 'pc-review'}
            >
              {reading
                ? 'Analisando seu PC…'
                : verdict?.title === 'Compatível'
                  ? '✓ Compatível'
                  : (verdict?.title ?? 'Leitura indisponível')}
            </strong>
            <Hint label="Como avaliamos a compatibilidade">
              Estimativa pela versão do Windows, RAM instalada e espaço em disco. O Ollama precisa
              de 4 GB adicionais. O desempenho depende da CPU, da GPU e do contexto. Não é um teste
              de execução.
            </Hint>
          </div>
          {!reading && verdict?.reason && <div className="pc-reason">{verdict.reason}</div>}
          {!reading && !pc && <small>Use Atualizar para tentar novamente.</small>}
          <div className="pc-metrics">
            <div>
              <small>RAM instalada</small>
              <b>{pc ? memory(pc) : '—'}</b>
              <small>{model.ram} GB sugeridos</small>
            </div>
            <div>
              <small>Disco livre {pc?.models?.drive}</small>
              <b>{pc?.models ? gb(pc.models.free) : '—'}</b>
              <small>{size} de modelo</small>
            </div>
          </div>
          {pc && (
            <details>
              <summary>Hardware detectado</summary>
              <div>
                {pc.os} · {pc.cpu || 'CPU não identificada'}
              </div>
              <div>{pc.gpu || 'GPU não identificada'}</div>
              {pc.app && (
                <div>
                  Ollama · {gb(pc.app.free)} livres em {pc.app.drive}
                </div>
              )}
            </details>
          )}
        </div>
        {installed && local?.connected ? (
          <button className="primary-button" onClick={() => useModel(model.id)}>
            Usar em nova conversa
          </button>
        ) : (
          <>
            {!options.length ? (
              <button className="outline-button" onClick={connect}>
                Conectar assinatura para orientação
              </button>
            ) : (
              <>
                <div className="pc-row">
                  <label htmlFor="local-guide-model">Assistente de instalação</label>
                  <Hint label="Sobre a orientação">
                    A assinatura recebe o modelo escolhido, o resumo do hardware e o estado do
                    Ollama em uma conversa separada. Nenhum comando é executado pelo assistente.
                  </Hint>
                </div>
                <select
                  id="local-guide-model"
                  disabled={busy || pending}
                  value={selected.key}
                  onChange={(e) => choose(e.target.value)}
                >
                  {options.map((o) => (
                    <option key={o.key} value={o.key}>
                      {o.a.name} · {o.m.name}
                    </option>
                  ))}
                </select>
                {guide?.key === key && (
                  <div className="local-guide" role="status">
                    {answer?.text}
                    {run?.error ||
                      (['cancelled', 'interrupted'].includes(run?.status ?? '')
                        ? ' Guia interrompido. Tente novamente.'
                        : '')}
                  </div>
                )}
                {!ready && (
                  <small className="pc-note">
                    Envia o resumo do PC e usa a cota da assinatura.
                  </small>
                )}
                {ready && !local?.connected && (
                  <small className="pc-note">
                    Abra o Ollama e clique em Atualizar para instalar.
                  </small>
                )}
                {ready ? (
                  <button
                    className="primary-button"
                    disabled={busy || reading || !local?.connected || verdict?.blocked}
                    onClick={() => void task(install)}
                  >
                    Instalar · {size}
                  </button>
                ) : (
                  <button
                    className="primary-button"
                    disabled={busy || pending || reading}
                    onClick={() => void task(ask)}
                  >
                    {pending ? 'Consultando…' : 'Pedir orientação'}
                  </button>
                )}
              </>
            )}
            {status && <div role="status">{status}</div>}
          </>
        )}
        {error && <div role="alert">{error}</div>}
      </section>
    </div>
  );
}
