import { useState } from 'react';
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
  const [specs, setSpecs] = useState('');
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
  const key = JSON.stringify([selected?.key, index, specs]);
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
    const text = `Instalação guiada de ${model.id} via Ollama no IAMaster para Windows. Uso: ${model.use}. Download aproximado: ${model.size}. RAM recomendada: ${model.ram} GB. Configuração informada: ${specs.trim() || 'desconhecida'}. Ollama: ${local?.connected ? 'conectado' : 'não confirmado'}. Em até 150 palavras, avalie se cabe no PC, indique como conferir RAM e espaço livre se faltarem dados e oriente os passos: baixar e abrir o Ollama oficial se necessário, clicar em Verificar conexão, Instalar e testar um chat de texto. Sugira alternativa leve se necessário. Não execute comandos nem presuma acesso ao PC.`;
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
        <div className="eyebrow">OLLAMA · CHAT DE TEXTO</div>
        <h2>Modelos locais</h2>
        <p>
          Use modelos abertos sem assinatura no chat. Para instalar, peça orientação à sua
          assinatura. Se já usa o Ollama, verifique a conexão para importar seus modelos.
        </p>
        <button className="outline-button" disabled={busy} onClick={() => void task(refresh)}>
          Verificar conexão
        </button>{' '}
        {local?.connected ? 'Conectado · ' + local.models.length + ' modelos' : local?.problem}
        <label>
          1 · Modelo para instalar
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
        <strong>
          ≈ {model.size} em disco · {model.ram} GB de RAM recomendados
        </strong>
        <p>
          Reserve espaço extra para o Ollama e arquivos temporários. A memória varia com o contexto.
          CPU compatível ou GPU. Internet necessária para baixar.
        </p>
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
                <label>
                  2 · Quem vai orientar a instalação
                  <select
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
                </label>
                <label>
                  Configuração do PC (opcional)
                  <input
                    disabled={busy || pending}
                    maxLength={160}
                    value={specs}
                    onChange={(e) => setSpecs(e.target.value)}
                    placeholder="Ex.: 16 GB RAM, 30 GB livres, sem GPU dedicada"
                  />
                </label>
                <p>
                  Envia os dados acima e o estado da conexão à assinatura em uma nova conversa.
                  Consome a cota da conta.
                </p>
                <button
                  className="outline-button"
                  disabled={busy || pending}
                  onClick={() => void task(ask)}
                >
                  {pending ? 'Consultando…' : 'Pedir orientação'}
                </button>
                {guide?.key === key && (
                  <div className="local-guide" role="status">
                    {answer?.text}
                    {run?.error ||
                      (['cancelled', 'interrupted'].includes(run?.status ?? '')
                        ? ' Guia interrompido. Tente novamente.'
                        : '')}
                  </div>
                )}
              </>
            )}
            <p>
              3 · Instale e abra o Ollama, depois verifique a conexão. Leia a orientação antes de
              baixar o modelo.
            </p>
            <button
              className="outline-button"
              disabled={busy}
              onClick={() => void task(() => invoke('ollama_download'))}
            >
              Baixar Ollama para Windows ↗
            </button>{' '}
            <button
              className="primary-button"
              disabled={busy || !ready || !local?.connected}
              onClick={() => void task(install)}
            >
              Instalar {model.id}
            </button>
            <p role="status">{status}</p>
          </>
        )}
        {error && <div role="alert">{error}</div>}
      </section>
    </div>
  );
}
