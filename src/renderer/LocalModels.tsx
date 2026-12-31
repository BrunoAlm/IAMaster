import { BrandSelect } from './Brand';
import { guidePrompt, guideThread, userQuestion } from '../shared/guide';
import './guide.css';
import { DialogHeader, Status } from './Controls';
import {
  HardDrive,
  MemoryStick,
  RefreshCw,
  ExternalLink,
  Download,
  CircleCheck,
  CircleAlert,
  ArrowUp,
  Square,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { Hint } from './Hint';
import { assess, memory, gb, type Hardware } from '../shared/hardware';
import { useState, useEffect, useRef } from 'react';
import { Channel, invoke } from '@tauri-apps/api/core';
import type { Command, Conversation, Reply, State } from '../shared/contracts';
import { Discovery, useDiscovery } from './Discovery';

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
  const [explore, show] = useState(false);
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
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const log = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [download, setDownload] = useState<{ id: string; label: string }>();
  const [busy, setBusy] = useState(false);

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
  const discovery = useDiscovery(
    open,
    pc,
    !!local?.connected,
    local?.models.map((m) => m.id) ?? [],
  );
  const model = discovery.selected;
  useEffect(() => {
    if (!open) show(false);
  }, [open]);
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
  const key = JSON.stringify([selected?.key, model.id]);
  const draft = drafts[key] ?? '';
  const id = selected && guideThread(state, selected.a.id, selected.m.id, model.id);
  const messages = id ? state.messages.filter((m) => m.conversationId === id) : [];
  const runs = id ? state.runs.filter((r) => r.conversationId === id) : [];
  const run = runs.at(-1);
  const pending = run?.status === 'running' || run?.status === 'queued';
  const complete =
    messages.some(
      (m) => m.runId === run?.id && m.role === 'user' && userQuestion(m.text) !== m.text,
    ) &&
    run?.status === 'completed' &&
    messages.some((m) => m.runId === run.id && m.role === 'assistant' && m.text.trim());
  const available = !!installed && !!local?.connected;
  const canSend = !!selected && !busy && !pending && !reading && !explore;
  const stuck = useRef(false);
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    const resize = new ResizeObserver(() => {
      if (!stuck.current) el.scrollTop = el.scrollHeight;
    });
    resize.observe(el);
    return () => resize.disconnect();
  }, [open, !!selected]);
  useEffect(() => {
    const el = log.current;
    if (el && !stuck.current) el.scrollTop = el.scrollHeight;
  }, [messages.at(-1)?.text, pending, open, id, error, download, available]);
  useEffect(() => {
    stuck.current = false;
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [key, open]);
  useEffect(() => {
    if (open && !busy && !pending && id) editor.current?.focus({ preventScroll: true });
  }, [pending, busy, id]);
  async function execute(c: Command) {
    const r = await command(c);
    if (!r.ok) throw Error(r.error);
    return r;
  }
  async function task(fn: () => Promise<void>) {
    setBusy(true);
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
  function ask(question: string) {
    if (!canSend || !question.trim()) return;
    const { a, m, key: chosen } = selected;
    choose(chosen);
    stuck.current = false;
    void task(async () => {
      let thread = id;
      if (!thread) {
        thread = (await execute({ type: 'conversation.create' })).createdId;
        if (!thread) throw Error('Não foi possível iniciar o chat.');
        await execute({
          type: 'conversation.select',
          id: thread,
          selection: { provider: a.provider, accountId: a.id, model: m.id },
        });
        await execute({
          type: 'conversation.rename',
          id: thread,
          title: 'Instalação · ' + model.id,
        });
      }
      const summary = `${
        discovery.profile
          ? 'Perfil: ' +
            discovery.description +
            '. Sugestões estimadas do catálogo: ' +
            discovery.ranked
              .slice(0, 4)
              .map((r) => r.m.id)
              .join(', ') +
            '. '
          : ''
      }Uso: ${model.use}. Download: ${size}. RAM recomendada: ${model.ram} GB. PC: ${specs}. Ollama: ${local?.connected ? 'conectado' : 'não confirmado'}. Modelo: ${available ? 'instalado' : 'instalação não confirmada'}. ${download?.id === model.id ? download.label : ''}`;
      const result = await command({
        type: 'send',
        input: { conversationId: thread, text: guidePrompt(model.id, summary, question.trim()) },
      });
      if (!result.ok) {
        throw new Error(result.error);
      }
      setDrafts((old) => ({ ...old, [key]: '' }));
    });
  }
  async function install() {
    if (!complete || !run || !local?.connected || verdict?.blocked || busy || available) return;
    const update = (label: string) => setDownload({ id: model.id, label });
    update('Iniciando download…');
    const progress = new Channel<string>();
    progress.onmessage = update;
    try {
      await invoke('ollama_install', { model: model.id, guideRun: run.id, progress });
      update('Download concluído. Atualize a conexão se o modelo não aparecer.');
    } catch (e) {
      update('Download interrompido.');
      throw e;
    }
    await refresh();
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
        <DialogHeader title="Modelos locais" close={close} icon={Download} />
        <div className="install-layout">
          <div className="install-specs">
            {explore ? (
              <>
                {discovery.checking && <small role="status">Verificando download…</small>}
                <Discovery
                  d={discovery}
                  done={() => {
                    show(false);
                    setError('');
                  }}
                />
              </>
            ) : (
              <>
                <button
                  className="discover-item profile-card"
                  disabled={busy || pending}
                  onClick={() => show(true)}
                >
                  <Sparkles />
                  <span>
                    Explorar modelos
                    <small>
                      {discovery.description || 'Pesquisar ou encontrar o ideal para seu uso'}
                    </small>
                  </span>
                </button>
                <div className="discover-bar">
                  <strong>{model.id}</strong>
                  <small>{model.use}</small>
                </div>
                <div className="pc-summary">
                  <div className="pc-row">
                    <strong
                      role="status"
                      className={
                        !reading && verdict?.title === 'Compatível' ? 'pc-ok' : 'pc-review'
                      }
                    >
                      {reading ? (
                        'Analisando seu PC…'
                      ) : verdict?.title === 'Compatível' ? (
                        <>
                          {' '}
                          <CircleCheck />
                          Compatível
                        </>
                      ) : (
                        <>
                          <CircleAlert />
                          {verdict?.title ?? 'Leitura indisponível'}
                        </>
                      )}
                    </strong>
                    <Hint label="Como avaliamos a compatibilidade">
                      Estimativa pela versão do Windows, RAM instalada e espaço em disco. O Ollama
                      precisa de 4 GB adicionais. O desempenho depende da CPU, da GPU e do contexto.
                      Não é um teste de execução.
                    </Hint>
                  </div>
                  {!reading && verdict?.reason && <div className="pc-reason">{verdict.reason}</div>}
                  {!reading && !pc && <small>Use Atualizar para tentar novamente.</small>}
                  <div className="pc-metrics">
                    <div>
                      <small>
                        <MemoryStick />
                        RAM instalada
                      </small>
                      <b>{pc ? memory(pc) : '—'}</b>
                      <small>{model.ram} GB sugeridos</small>
                    </div>
                    <div>
                      <small>
                        <HardDrive />
                        Disco livre {pc?.models?.drive}
                      </small>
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
                <div className="pc-row runtime">
                  <Status active={!!local?.connected}>
                    {local?.connected
                      ? local.problem
                        ? 'Ollama fechado, abre ao usar'
                        : 'Ollama conectado'
                      : pc?.ollama
                        ? 'Ollama detectado'
                        : 'Ollama offline'}
                  </Status>
                  <div>
                    {!local?.connected && !pc?.ollama && !reading && (
                      <button
                        className="pc-link"
                        disabled={busy}
                        onClick={() => void task(() => invoke('ollama_download'))}
                      >
                        Baixar Ollama <ExternalLink />
                      </button>
                    )}
                    <button
                      className="pc-link"
                      disabled={busy || reading}
                      onClick={() => void task(refresh)}
                    >
                      <RefreshCw /> Atualizar
                    </button>
                  </div>
                </div>
                {local?.problem && !local.connected && <small>{local.problem}</small>}
                {download?.id === model.id && !available && !busy && (
                  <small role="status">{download.label}</small>
                )}
                {available && (
                  <button className="primary-button" onClick={() => useModel(model.id)}>
                    Usar em nova conversa
                  </button>
                )}
              </>
            )}{' '}
          </div>
          <section inert={explore} className="install-chat" aria-label="Chat de instalação">
            {!options.length ? (
              <div className="guide-empty">
                <MessageCircle />
                <strong>Assistente de instalação</strong>
                <small>Use sua assinatura para tirar dúvidas e pedir a instalação.</small>
                <button className="outline-button" onClick={connect}>
                  Conectar assinatura
                </button>
              </div>
            ) : (
              <>
                <div className="guide-field">
                  <div className="pc-row">
                    <label htmlFor="local-guide-model">Assistente de instalação</label>
                    <Hint label="Sobre a orientação">
                      A assinatura recebe o modelo escolhido, o resumo do hardware e o estado do
                      Ollama em uma conversa separada. Nenhum comando é executado pelo assistente.
                    </Hint>
                  </div>
                  <BrandSelect
                    id="local-guide-model"
                    disabled={busy || pending}
                    value={selected.key}
                    pick={(key) => {
                      choose(key);
                      setError('');
                    }}
                    options={options.map((o) => ({
                      value: o.key,
                      label: `${o.a.name} · ${o.m.name}`,
                      provider: o.a.provider,
                    }))}
                  />
                </div>
                <div
                  className="guide-log"
                  role="log"
                  aria-label="Mensagens do assistente"
                  ref={log}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight > 60;
                  }}
                >
                  {!messages.length && (
                    <div className="guide-empty">
                      <span className="symbol">
                        <Sparkles />
                      </span>
                      <strong>Como posso ajudar?</strong>
                      <small>Pergunte sobre {model.id} ou peça a instalação.</small>
                      {!available && (
                        <button
                          disabled={!canSend}
                          onClick={() => ask('Instale o ' + model.id + ' para mim.')}
                        >
                          <Download /> Instale para mim
                        </button>
                      )}
                      <button
                        disabled={!canSend}
                        onClick={() => ask('Como esse modelo vai rodar no meu PC?')}
                      >
                        <MemoryStick /> Vai rodar bem no meu PC?
                      </button>
                    </div>
                  )}
                  {messages.map((msg) => {
                    const result = runs.find((r) => r.id === msg.runId);
                    return (
                      <div key={msg.id} className={'guide-line ' + msg.role}>
                        {msg.role === 'user' ? (
                          userQuestion(msg.text)
                        ) : (
                          <>
                            <strong>
                              <Sparkles />
                              {selected.m.name}
                            </strong>
                            {msg.text ||
                              (result?.status === 'queued'
                                ? 'Na fila…'
                                : result?.status === 'running'
                                  ? 'Pensando…'
                                  : '')}
                            {result?.error && <small role="alert">{result.error}</small>}
                            {['interrupted', 'cancelled'].includes(result?.status ?? '') && (
                              <small>Resposta interrompida.</small>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                {complete && !available && !busy && (
                  <div className="install-offer">
                    <b>
                      {model.id} · {size}
                    </b>
                    {verdict?.blocked ? (
                      <small>{verdict.reason}</small>
                    ) : !local?.connected ? (
                      <small>Abra o Ollama e clique em Atualizar para liberar o download.</small>
                    ) : (
                      <button
                        className="primary-button"
                        disabled={busy || reading}
                        onClick={() => void task(install)}
                      >
                        <Download />
                        Confirmar instalação
                      </button>
                    )}
                  </div>
                )}
                {available && (
                  <div className="install-done" role="status">
                    <CircleCheck />
                    {model.id} instalado
                  </div>
                )}

                {download?.id === model.id && busy && !available && (
                  <small role="status">{download.label}</small>
                )}
                <form
                  className="guide-composer"
                  onSubmit={(e) => {
                    e.preventDefault();
                    ask(draft);
                  }}
                >
                  <textarea
                    ref={editor}
                    aria-label="Mensagem para o assistente"
                    rows={2}
                    placeholder="Pergunte ou peça para instalar…"
                    value={draft}
                    maxLength={8000}
                    onChange={(e) => setDrafts((old) => ({ ...old, [key]: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        ask(draft);
                      }
                    }}
                  />
                  {pending ? (
                    <button
                      key="stop"
                      type="button"
                      aria-label="Interromper resposta"
                      onClick={() =>
                        void task(async () => {
                          await execute({ type: 'cancel', id: run.id });
                        })
                      }
                    >
                      <Square />
                    </button>
                  ) : (
                    <button
                      key="send"
                      type="submit"
                      disabled={!draft.trim() || !canSend}
                      aria-label="Enviar ao assistente"
                    >
                      <ArrowUp />
                    </button>
                  )}
                </form>
                <small className="guide-privacy">
                  O envio inclui PC e perfil de uso e consome a cota da assinatura.
                </small>
              </>
            )}
            {error && <div role="alert">{error}</div>}
          </section>
        </div>
      </section>
    </div>
  );
}
