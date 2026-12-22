import { LocalModels } from './LocalModels';
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Account, Command, Conversation, DesktopAPI, MediaCommand, Reply, State } from '../shared/contracts';
import './theme.css';
import './style.css';
import { applyTheme, savedTheme, type Theme } from './theme';
import { desktop, mediaCommand } from './desktop';
import { importImages, MediaComposer, MediaSettings, MessageMedia, SpeechControl, stopPlayback } from './MediaTools';
import { VoiceConversation, voiceTurnFor } from './VoiceConversation';

window.iamaster = desktop;
applyTheme();

function ThemeSetting() {
  const [theme, setTheme] = useState<Theme>(savedTheme);
  return (
    <section className="voice-settings">
      <h3>Aparência</h3>
      <label>
        Tema
        <select value={theme} onChange={(e) => { const next = e.target.value as Theme; applyTheme(next); setTheme(next); }}>
          <option value="system">Seguir o Windows</option>
          <option value="light">Claro</option>
          <option value="dark">Escuro</option>
        </select>
      </label>
    </section>
  );
}

declare global {
  interface Window {
    iamaster: DesktopAPI;
  }
}
const empty: State = { accounts: [], conversations: [], messages: [], runs: [] };
const date = (time: number) =>
  new Date(time).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const names = { codex: 'Codex', claude: 'Claude', ollama: 'Ollama' };
function RichText({ text }: { text: string }) {
  return (
    <div className="rich-text">
      {text.split(/(```[\s\S]*?```)/g).map((block, i) => {
        if (block.startsWith('```')) {
          const content = block.slice(3, -3);
          const newline = content.indexOf('\n');
          return (
            <pre key={i}>
              <code>{newline >= 0 ? content.slice(newline + 1) : content}</code>
            </pre>
          );
        }
        return block.split('\n').map((line, j) => {
          const pieces = line
            .replace(/^#{1,6}\s/, '')
            .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
            .map((p, k) =>
              p.startsWith('**') ? (
                <strong key={k}>{p.slice(2, -2)}</strong>
              ) : p.startsWith('`') ? (
                <code key={k}>{p.slice(1, -1)}</code>
              ) : (
                p
              ),
            );
          return /^#{1,6}\s/.test(line) ? (
            <h3 key={`${i}-${j}`}>{pieces}</h3>
          ) : (
            <div key={`${i}-${j}`} className={line ? '' : 'paragraph-break'}>
              {pieces}
            </div>
          );
        });
      })}
    </div>
  );
}
function App() {
  const [localOpen, setLocalOpen] = useState(false);
  async function useLocal(model: string) {
    const r = await command({ type: 'conversation.create' });
    if (!r.ok || !r.createdId) return;
    const id = r.createdId;
    const s = await command({ type: 'conversation.select', id, selection: { provider: 'ollama', accountId: null, model } });
    if (s.ok) { setSelected(id); setTab('chats'); setLocalOpen(false); }
  }
  const [state, setState] = useState<State>(empty);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<'chats' | 'accounts'>('chats');
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<'connect' | 'settings' | 'rename' | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [sidebarWidth, setSidebarWidth] = useState(310);
  const [provider, setProvider] = useState<'codex' | 'claude'>('codex');
  const [accountName, setAccountName] = useState('');
  const [working, setWorking] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const seenMediaJobs = useRef(new Set<string>());
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const scroll = useRef<HTMLDivElement>(null);
  const initial = useRef(false);
  async function command(c: Command | MediaCommand): Promise<Reply> {
    const isMedia = c.type.startsWith('media.') || c.type.startsWith('speech.') || c.type === 'engine.install' || c.type === 'engine.remove' || c.type === 'conversation.export' || c.type === 'conversation.autoRead';
    // Voice, Brainstorm and diagnostics commands are part of Command and use the same Tauri command.
    const r = await (isMedia ? mediaCommand(c as MediaCommand) : window.iamaster.command(c as Command));
    if (r.ok) {
      setState(r.state);
      if (c.type === 'account.login.copy')
        setNotice('Link copiado. Cole na barra de endereços do navegador que deseja usar.');
      if (c.type === 'account.login.cancel')
        setNotice('Login cancelado. Você pode iniciar outra tentativa na mesma conta.');
    } else setNotice(r.error);
    return r;
  }
  useEffect(() => {
    const refresh = () => {
      void window.iamaster.command({ type: 'state' }).then((r) => {
        if (r.ok) {
          setState(r.state);
          if (!initial.current) {
            initial.current = true;
            setSelected(r.state.conversations.at(-1)?.id ?? null);
          }
        }
      });
    };
    refresh();
    return window.iamaster.onChange(refresh);
  }, []);
  const chat = state.conversations.find((c) => c.id === selected);
  const messages = state.messages.filter((m) => m.conversationId === selected);
  const currentRun = state.runs.find(
    (r) => r.conversationId === selected && ['running', 'queued'].includes(r.status),
  );
  const draft = chat ? (drafts[chat.id] ?? chat.draft) : '';
  const mediaActions = { state, apply: (r: Reply) => { if (r.ok) setState(r.state); else setNotice(r.error); }, notice: setNotice };
  // Server-side draft changes (an utterance kept for review) replace the local copy of that draft.
  const resyncDraft = (id: string) => setDrafts((old) => { if (!(id in old)) return old; const next = { ...old }; delete next[id]; return next; });
  useEffect(() => {
    for (const job of state.jobs ?? []) {
      if (!['completed', 'failed', 'cancelled'].includes(job.status) || seenMediaJobs.current.has(job.id)) continue;
      seenMediaJobs.current.add(job.id);
      if (job.status === 'failed' && job.error) setNotice(job.error);
      if (job.status === 'completed' && job.kind === 'transcribe' && job.conversationId) {
        const transcript = state.media?.find((a) => a.id === job.targetId)?.transcript;
        if (transcript) setDrafts((old) => {
          const id = job.conversationId!; const previous = old[id];
          return previous === undefined || previous.includes(transcript) ? old : { ...old, [id]: `${previous}${previous ? '\n' : ''}${transcript}` };
        });
      }
    }
  }, [state.jobs, state.media]);
  useEffect(() => {
    stopPlayback();
    return () => { stopPlayback(); };
  }, [selected]);
  useEffect(() => {
    const el = scroll.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 300)
      el.scrollTop = el.scrollHeight;
  }, [messages.at(-1)?.text]);
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [selected]);
  async function newChat() {
    const r = await command({ type: 'conversation.create' });
    if (r.ok && r.createdId) {
      setSelected(r.createdId);
      setTab('chats');
    }
  }
  function editDraft(text: string) {
    if (!chat) return;
    setDrafts((old) => ({ ...old, [chat.id]: text }));
    // Persist every edit, including while another chat is streaming.
    void command({ type: 'conversation.draft', id: chat.id, text });
  }
  async function send(confirmTransfer = false, generateImage = false) {
    const hasImages = chat?.draftMedia?.some((id) => state.media?.some((a) => a.id === id && a.kind === 'image'));
    if (!chat || (!draft.trim() && !hasImages) || working || capturing || voiceActive) return;
    setWorking(true);
    setNotice('');
    const input = { conversationId: chat.id, text: draft, confirmTransfer, generateImage };
    const r = await window.iamaster.command({ type: 'send', input });
    if (r.ok) {
      setState(r.state);
      setDrafts((old) => ({ ...old, [chat.id]: '' }));
    } else if (r.code === 'CONFIRM_TRANSFER' && window.confirm(r.error)) {
      const confirmed = await command({ type: 'send', input: { ...input, confirmTransfer: true } });
      if (confirmed.ok) setDrafts((old) => ({ ...old, [chat.id]: '' }));
    } else setNotice(r.error);
    setWorking(false);
  }
  async function connect(event: React.FormEvent) {
    event.preventDefault();
    setWorking(true);
    const r = await command({
      type: 'account.create',
      input: { provider, name: accountName || `${names[provider]} pessoal` },
    });
    if (r.ok && r.createdId) {
      setDialog(null);
      setTab('accounts');
      setAccountName('');
      const login = await command({ type: 'account.login', id: r.createdId });
      if (login.ok && login.state.login)
        setNotice(
          provider === 'codex'
            ? 'Use Copiar link na conta e abra no navegador que deseja usar.'
            : 'Conclua o login no terminal oficial. Você pode cancelar a tentativa na conta.',
        );
    }
    setWorking(false);
  }
  const filtered = [...state.conversations]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter(
      (c) =>
        !search ||
        `${c.title} ${state.messages
          .filter((m) => m.conversationId === c.id)
          .map((m) => m.text)
          .join(' ')}`
          .toLocaleLowerCase()
          .includes(search.toLocaleLowerCase()),
    );
  const account = state.accounts.find(
    (a) => a.id === (currentRun?.accountId ?? chat?.binding?.accountId),
  );
  const models = state.accounts
    .filter((a) => a.provider === chat?.provider && (!chat.accountId || a.id === chat.accountId))
    .flatMap((a) => a.models)
    .filter((m, i, all) => all.findIndex((other) => other.id === m.id) === i);
  function selection(patch: Partial<Conversation>) {
    if (chat)
      void command({
        type: 'conversation.select',
        id: chat.id,
        selection: {
          provider: chat.provider,
          model: chat.model,
          accountId: chat.accountId,
          ...patch,
        },
      });
  }

  return (
    <div
      className={`workspace ${collapsed ? 'is-collapsed' : ''}`}
      style={collapsed ? undefined : { gridTemplateColumns: `${sidebarWidth}px minmax(0,1fr)` }}
    >
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon">
            ia<span>✳</span>
          </span>
          <div>
            IAMaster<small>ESPAÇO PARA PENSAR</small>
          </div>
          <button
            className="icon-button collapse"
            title="Recolher barra lateral"
            onClick={() => setCollapsed(true)}
          >
            ‹
          </button>
        </div>
        <nav className="tabs" aria-label="Barra lateral">
          <button className={tab === 'chats' ? 'active' : ''} onClick={() => setTab('chats')}>
            Conversas
          </button>
          <button className={tab === 'accounts' ? 'active' : ''} onClick={() => setTab('accounts')}>
            Modelos e contas
          </button>
        </nav>
        <div className="sidebar-content">
          {tab === 'chats' ? (
            <>
              <button className="new-chat" onClick={() => void newChat()}>
                <span>＋</span> Nova conversa <span className="arrow">↗</span>
              </button>
              <label className="search">
                <span>⌕</span>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar nas conversas"
                  aria-label="Buscar nas conversas"
                />
              </label>
              <div className="section-label">
                SEU HISTÓRICO <span>{filtered.length.toString().padStart(2, '0')}</span>
              </div>
              {!filtered.length && (
                <p className="sidebar-empty">
                  Suas ideias começam aqui.
                  <br />
                  Crie uma conversa para começar.
                </p>
              )}
              <div className="chat-list">
                {filtered.map((c) => (
                  <button
                    key={c.id}
                    className={selected === c.id ? 'chat-item selected' : 'chat-item'}
                    onClick={() => {
                      setSelected(c.id);
                      setNotice('');
                    }}
                  >
                    <span className="chat-symbol">▱</span>
                    <span>
                      {c.title}
                      <small>
                        {new Date(c.updatedAt).toLocaleDateString('pt-BR', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </small>
                    </span>
                    {state.runs.some(
                      (r) => r.conversationId === c.id && ['running', 'queued'].includes(r.status),
                    ) && <span className="live-dot" aria-label="Resposta em andamento" />}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <button className="outline-button full-width" onClick={() => setLocalOpen(true)}>Modelos locais · Instalar</button>
              <div className="section-label">NESTA CONVERSA</div>
              {chat ? (
                <div className="selection-fields">
                  <label>
                    Provedor
                    <select
                      disabled={!!currentRun}
                      value={chat.provider}
                      onChange={(e) =>
                        selection({ provider: e.target.value as any, model: '', accountId: null })
                      }
                    >
                      <option value="codex">Codex</option>
                      <option value="claude">Claude</option>
                      <option value="ollama">Ollama · Local</option>
                    </select>
                  </label>
                  <label>
                    Modelo fixado
                    <select
                      disabled={!!currentRun}
                      value={chat.model}
                      onChange={(e) => selection({ model: e.target.value })}
                    >
                      <option value="">Escolha um modelo</option>
                      {chat.model && !models.some((m) => m.id === chat.model) && (
                        <option>{chat.model}</option>
                      )}
                      {models.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                          {m.source === 'manual' ? ' · manual' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Conta
                    <select
                      disabled={!!currentRun}
                      value={chat.accountId ?? ''}
                      onChange={(e) => selection({ accountId: e.target.value || null })}
                    >
                      <option value="">Automática · entre contas elegíveis</option>
                      {state.accounts
                        .filter((a) => a.provider === chat.provider)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <p className="field-hint">A seleção automática mantém o modelo escolhido.</p>
                </div>
              ) : (
                <p className="sidebar-empty">Crie uma conversa para escolher o modelo e a conta.</p>
              )}
              <div className="section-label accounts-heading">
                SUAS CONTAS{' '}
                <button title="Conectar conta" onClick={() => setDialog('connect')}>
                  ＋
                </button>
              </div>
              {!state.accounts.length && (
                <p className="sidebar-empty">
                  Conecte suas assinaturas para conversar com suas IAs.
                </p>
              )}
              {state.accounts.map((a) => (
                <AccountCard
                  key={a.id}
                  account={a}
                  login={state.login?.accountId === a.id ? state.login : null}
                  command={command}
                />
              ))}
              <button className="outline-button full-width" onClick={() => setDialog('connect')}>
                ＋ Conectar conta
              </button>
            </>
          )}
        </div>
        <footer className="sidebar-footer">
          <button onClick={() => setDialog('settings')}>
            <span>⚙</span> Configurações
          </button>
          <div>
            <span className="local-dot" /> Histórico neste dispositivo{' '}
            <span className="version">0.1</span>
          </div>
        </footer>
        <div
          className="sidebar-resizer"
          role="separator"
          aria-label="Largura da barra lateral"
          aria-orientation="vertical"
          aria-valuemin={270}
          aria-valuemax={480}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault();
              setSidebarWidth((w) =>
                Math.max(270, Math.min(480, w + (e.key === 'ArrowRight' ? 10 : -10))),
              );
            }
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              setSidebarWidth(Math.max(270, Math.min(480, e.clientX)));
          }}
          onPointerUp={(e) => {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }}
        />
      </aside>
      <main className="main-area" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); void importImages(Array.from(e.dataTransfer.files), chat, mediaActions); }} onPaste={(e) => { const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/')); if (files.length) { e.preventDefault(); void importImages(files, chat, mediaActions); } }}>
        <header className="chat-header">
          <div className="header-left">
            {collapsed && (
              <button
                className="icon-button"
                onClick={() => setCollapsed(false)}
                title="Expandir barra lateral"
              >
                ☰
              </button>
            )}
            <div>
              <h1>{chat?.title ?? 'Seu próximo ponto de partida'}</h1>
              <button
                className="model-summary"
                onClick={() => {
                  setTab('accounts');
                  setCollapsed(false);
                }}
              >
                {chat?.model
                  ? `${names[chat.provider]} · ${chat.model}`
                  : 'Escolher modelo e conectar contas'}{' '}
                <span>⌄</span>
              </button>
            </div>
          </div>
          <div className="header-actions">
            {chat && (
              <>
                <button title="Exportar conversa com imagens e áudios" className="icon-button" onClick={() => void command({ type: 'conversation.export', id: chat.id })}>⇩</button>
                <button
                  title="Renomear conversa"
                  className="icon-button"
                  onClick={() => {
                    setRenameTitle(chat.title);
                    setDialog('rename');
                  }}
                >
                  ✎
                </button>
                <button
                  title="Excluir conversa"
                  className="icon-button"
                  disabled={!!currentRun}
                  onClick={() => {
                    if (window.confirm('Excluir esta conversa e seu histórico local?'))
                      void command({ type: 'conversation.delete', id: chat.id }).then((r) => {
                        if (r.ok) setSelected(r.state.conversations.at(-1)?.id ?? null);
                      });
                  }}
                >
                  ⌫
                </button>
              </>
            )}
            <span className="phase-label">ETAPA 03</span>
          </div>
        </header>
        {notice && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Fechar aviso">
              ×
            </button>
          </div>
        )}
        <div className="messages" ref={scroll}>
          {!messages.length ? (
            <div className="welcome">
              <div className="welcome-mark">✳</div>
              <div className="eyebrow">MAIS DE UMA IA. UM LUGAR PARA SUAS IDEIAS.</div>
              <h2>
                O que vamos
                <br />
                <em>pensar juntos?</em>
              </h2>
              <p>
                Explore uma ideia, encontre outro ângulo ou tire
                <br className="desktop-break" /> aquele projeto do papel. A conversa começa com
                você.
              </p>
              <div className="suggestions">
                {[
                  [
                    '↗',
                    'Desenvolver uma ideia',
                    'Me ajude a desenvolver uma ideia. Comece me perguntando o que tenho em mente.',
                  ],
                  [
                    '◈',
                    'Explorar possibilidades',
                    'Quero explorar possibilidades para um projeto. Me ajude a organizar os primeiros pensamentos.',
                  ],
                  [
                    '≋',
                    'Organizar o pensamento',
                    'Me ajude a organizar meus pensamentos. Vamos por partes.',
                  ],
                ].map(([icon, title, text]) => (
                  <button
                    key={title}
                    onClick={async () => {
                      if (chat) editDraft(text);
                      else {
                        const r = await command({ type: 'conversation.create' });
                        if (r.ok && r.createdId) {
                          setSelected(r.createdId);
                          setDrafts((old) => ({ ...old, [r.createdId!]: text }));
                          void command({ type: 'conversation.draft', id: r.createdId, text });
                        }
                      }
                    }}
                  >
                    <span>{icon}</span>
                    {title}
                    <b>↗</b>
                  </button>
                ))}
              </div>
              {!state.accounts.some((a) => a.connected) && (
                <button className="welcome-connect" onClick={() => setDialog('connect')}>
                  Conectar minha primeira conta <span>→</span>
                </button>
              )}
            </div>
          ) : (
            <div className="message-column">
              {messages.map((m) => {
                const run = state.runs.find((r) => r.id === m.runId);
                const a = state.accounts.find((a) => a.id === run?.accountId);
                return (
                  <article key={m.id} className={`message ${m.role}`}>
                    <div className="message-avatar">{m.role === 'user' ? 'V' : '✳'}</div>
                    <div className="message-body">
                      <div className="message-meta">
                        <strong>
                          {m.role === 'user' ? 'Você' : a ? names[a.provider] : 'Assistente'}
                        </strong>
                        <span>
                          {m.role === 'assistant'
                            ? `${a?.name ?? 'Aguardando conta'} · ${run?.reportedModel ?? `${run?.model ?? ''} (não confirmado)`}`
                            : new Date(m.createdAt).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                        </span>
                      </div>
                      <MessageMedia message={m} actions={mediaActions} reuseIn={chat?.id} />
                      {m.text ? (
                        <RichText text={m.text} />
                      ) : (
                        <span className="pending-text">
                          {run?.status === 'queued'
                            ? 'Na fila · aguardando a conta ficar disponível'
                            : run?.status === 'running'
                              ? 'Pensando…'
                              : 'Sem resposta textual.'}
                        </span>
                      )}
                      {m.role === 'assistant' && (
                        <div className="message-actions">
                          {m.text && (
                            <button
                              onClick={() =>
                                void navigator.clipboard
                                  .writeText(m.text)
                                  .then(() => setNotice('Resposta copiada.'))
                                  .catch(() => setNotice('Não foi possível copiar.'))
                              }
                            >
                              Copiar
                            </button>
                          )}
                          {run?.status === 'cancelled' && <span>{voiceTurnFor(state, run.id)?.status === 'interrupted' ? 'Interrompida pela sua fala' : 'Interrompida'}</span>}
                          {(() => {
                            const turn = voiceTurnFor(state, run?.id);
                            if (!turn) return null;
                            const narrated = turn.chunks.filter((c) => c.status === 'played').length;
                            return <span className="voice-mark">Conversa por voz · {narrated ? `${narrated} de ${turn.chunks.length} trechos narrados` : 'nenhum trecho narrado'}{turn.status === 'interrupted' && turn.chunks.length > narrated ? ' · o restante não foi ouvido' : ''}</span>;
                          })()}
                          {run?.status === 'interrupted' && (
                            <span>Interrompida ao fechar o aplicativo</span>
                          )}
                          {run?.error && <span className="run-error">{run.error}</span>}
                          {run && ['failed', 'cancelled', 'interrupted'].includes(run.status) && (
                            <button
                              disabled={!!currentRun}
                              onClick={() => {
                                const original = state.messages.find(
                                  (msg) => msg.runId === run.id && msg.role === 'user',
                                );
                                if (original) {
                                  editDraft(original.text);
                                  if (chat) for (const mediaId of original.mediaIds ?? []) void command({ type: 'media.attach', id: chat.id, mediaId });
                                }
                              }}
                            >
                              Preparar nova tentativa
                            </button>
                          )}
                        </div>
                      )}
                      {m.role === 'assistant' && ['waiting', 'generating'].includes(run?.imageStatus ?? '') && <p role="status">Gerando imagem no provedor… O arquivo será mostrado quando for recebido.</p>}
                      {m.role === 'user' && voiceTurnFor(state, m.runId) && <small className="voice-mark">Fala transcrita localmente e enviada automaticamente · o provedor recebeu somente o texto</small>}
                      {m.role === 'assistant' && <SpeechControl message={m} run={run} autoRead={Boolean(chat?.autoRead) && !voiceActive} enabled={!capturing && !voiceActive} actions={mediaActions} />}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <div className="composer-area">
          <VoiceConversation chat={chat} actions={mediaActions} onActiveChange={setVoiceActive} resyncDraft={resyncDraft} />
          <div className="composer">
            <MediaComposer chat={chat} actions={mediaActions} micDisabled={voiceActive} onCaptureChange={(active) => {
              setCapturing(active);
              if (active) for (const job of state.jobs ?? []) if (job.kind === 'speech' && job.conversationId === selected && ['queued', 'running'].includes(job.status)) void mediaCommand({ type: 'media.cancel', id: job.id });
            }} />
            <textarea
              aria-label="Sua mensagem"
              placeholder={
                chat
                  ? 'Compartilhe uma ideia ou faça uma pergunta…'
                  : 'Crie uma conversa para começar…'
              }
              value={draft}
              disabled={!chat || working}
              maxLength={100000}
              onChange={(e) => editDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              rows={2}
            />
            <div className="composer-tools">
              {chat && <label className="auto-read"><input type="checkbox" checked={Boolean(chat.autoRead)} onChange={(e) => void command({ type: 'conversation.autoRead', id: chat.id, enabled: e.target.checked })} />Ler respostas</label>}
              <span className="composer-account">
                <span className={currentRun ? 'live-dot' : 'local-dot'} />
                {currentRun
                  ? currentRun.status === 'queued'
                    ? 'Na fila'
                    : `Respondendo · ${account?.name ?? 'conta selecionada'}`
                  : chat?.model
                    ? chat.accountId
                      ? state.accounts.find((a) => a.id === chat.accountId)?.name
                      : 'Conta automática'
                    : 'Escolha um modelo para enviar'}
              </span>
              {currentRun ? (
                <button
                  className="stop-button"
                  onClick={() => void command({ type: 'cancel', id: currentRun.id })}
                >
                  ■ Interromper
                </button>
              ) : (
                <>
                {chat?.provider === 'codex' && <button className="outline-button" disabled={!draft.trim() || working || capturing || voiceActive} title="Solicitar geração ao Codex. A disponibilidade depende da conta e do cliente." onClick={() => void send(false, true)}>Gerar imagem</button>}
                <button
                  className="send-button"
                  aria-label="Enviar mensagem"
                  disabled={!chat || (!draft.trim() && !(chat.draftMedia?.some((id) => state.media?.some((a) => a.id === id && a.kind === 'image')))) || working || capturing || voiceActive}
                  onClick={() => void send()}
                >
                  ↑
                </button>
                </>
              )}
            </div>
          </div>
          <div className="composer-caption">
            <span>Enter para enviar · Shift + Enter para nova linha</span>
            <span>Um pouco de contexto abre novas possibilidades.</span>
          </div>
        </div>
      </main>
      <LocalModels open={localOpen} state={state} chat={chat} command={command} close={() => setLocalOpen(false)}
        connect={() => { setLocalOpen(false); setDialog('connect'); }} useModel={useLocal} />
      {dialog && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
        >
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
            <button
              className="modal-close icon-button"
              onClick={() => setDialog(null)}
              aria-label="Fechar"
            >
              ×
            </button>
            {dialog === 'connect' ? (
              <form onSubmit={(e) => void connect(e)}>
                <div className="eyebrow">SUAS CONTAS, NO SEU ESPAÇO</div>
                <h2 id="dialog-title">Conectar uma conta</h2>
                <p>
                  Use o login oficial da sua assinatura. Cada conta terá um perfil próprio neste
                  dispositivo.
                </p>
                <label>
                  Provedor
                  <select value={provider} onChange={(e) => setProvider(e.target.value as any)}>
                    <option value="codex">Codex · ChatGPT</option>
                    <option value="claude">Claude · Claude Code</option>
                  </select>
                </label>
                <label>
                  Apelido da conta
                  <input
                    autoFocus
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Ex.: Pessoal, Trabalho"
                    maxLength={80}
                  />
                </label>
                <p className="field-hint">
                  {provider === 'claude'
                    ? 'O login abre no cliente oficial em um terminal. Conclua a autenticação e volte ao IAMaster.'
                    : 'O app prepara um link para você copiar e abrir no navegador da sua preferência.'}
                </p>
                <button className="primary-button" disabled={working} type="submit">
                  {working ? 'Abrindo…' : 'Continuar para o login'} →
                </button>
              </form>
            ) : dialog === 'rename' ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (chat)
                    void command({
                      type: 'conversation.rename',
                      id: chat.id,
                      title: renameTitle,
                    }).then((r) => {
                      if (r.ok) setDialog(null);
                    });
                }}
              >
                <h2 id="dialog-title">Renomear conversa</h2>
                <label>
                  Título
                  <input
                    autoFocus
                    maxLength={120}
                    value={renameTitle}
                    onChange={(e) => setRenameTitle(e.target.value)}
                  />
                </label>
                <button className="primary-button" disabled={!renameTitle.trim()}>
                  Salvar título
                </button>
              </form>
            ) : (
              <>
                <div className="eyebrow">IAMASTER · 0.1</div>
                <h2 id="dialog-title">Seu espaço local</h2>
                <p>
                  Conversas e rascunhos ficam salvos neste dispositivo. O texto é enviado apenas ao
                  cliente e à conta selecionados.
                </p>
                <p>
                  Esta versão está na etapa 3. Conversa por voz, imagens, mensagens por microfone e
                  voz local ainda precisam de validação completa neste computador e nas contas
                  conectadas.
                </p>
                <ThemeSetting />
                <MediaSettings actions={mediaActions} />
                <section className="voice-settings">
                  <h3>Diagnóstico do ambiente</h3>
                  <button onClick={() => void command({ type: 'diagnostics' })}>Verificar dependências</button>
                  {state.diagnostics && (
                    <ul className="diagnostics">
                      <li>WebView2: {state.diagnostics.webview ?? 'não encontrado — reinstale o IAMaster ou instale o WebView2 Runtime'}</li>
                      <li>Codex: {state.diagnostics.codex ?? 'cliente oficial não encontrado no PATH'}</li>
                      <li>Claude Code: {state.diagnostics.claude ?? 'cliente oficial não encontrado no PATH'}</li>
                      <li>Transcrição local: {state.diagnostics.stt ? 'instalada' : 'não instalada'} · Voz local: {state.diagnostics.tts ? 'instalada' : 'não instalada'}</li>
                      <li>IAMaster {state.diagnostics.appVersion} · {state.diagnostics.os} · verificado {date(state.diagnostics.checkedAt)}</li>
                    </ul>
                  )}
                </section>
                <p className="field-hint">
                  Os clientes oficiais Codex e Claude Code precisam estar instalados. O IAMaster não
                  conecta APIs cobradas separadamente.
                </p>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
function AccountCard({
  account: a,
  login,
  command,
}: {
  account: Account;
  login: State['login'];
  command(c: Command): Promise<Reply>;
}) {
  const [details, setDetails] = useState(false);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState(false);
  async function act(
    type:
      | 'account.login'
      | 'account.login.copy'
      | 'account.login.open'
      | 'account.login.cancel'
      | 'account.logout'
      | 'account.refresh',
  ) {
    setBusy(true);
    try {
      await command({ type, id: a.id });
    } finally {
      setBusy(false);
    }
  }
  return (
    a.provider === 'ollama' ? <div className="account-card">
      <strong>Ollama · {a.connected ? a.models.length + ' modelos locais' : 'Desconectado'}</strong>
      {a.problem && <p className="account-problem">{a.problem}</p>}
      <div className="account-actions"><button disabled={busy} onClick={() => void act('account.refresh')}>Atualizar conexão</button></div>
    </div> : <div className="account-card">
      <div className="account-title">
        <span className={`provider-icon ${a.provider}`}>{a.provider === 'codex' ? '◎' : '✳'}</span>
        <div>
          <strong>{a.name}</strong>
          <small>
            {names[a.provider]}
            {a.plan ? ` · ${a.plan}` : ''}
          </small>
        </div>
        <span
          className={a.connected ? 'local-dot' : 'offline-dot'}
          title={a.connected ? 'Conectada' : 'Desconectada'}
        />
      </div>
      <div className="account-identity">
        {a.identity ?? (a.connected ? 'Identidade não informada' : 'Aguardando login')}
      </div>
      {a.group && <div className="group-label">Grupo manual: {a.group}</div>}
      <div className="quotas">
        {!a.quotas.length ? (
          <span>Quota: não informada</span>
        ) : (
          a.quotas.map((q) => (
            <div className="quota" key={`${q.bucket}:${q.window}`}>
              <div>
                <span>
                  {q.bucket} · {q.window}
                </span>
                <strong>
                  {q.usedPercent === null ? 'Não informado' : `${Math.round(q.usedPercent)}% usado`}
                </strong>
              </div>
              {q.usedPercent !== null && <progress max={100} value={q.usedPercent} />}
              <small>
                {q.resetsAt ? `Renova ${date(q.resetsAt)}` : 'Renovação não informada'}
                <br />
                {q.source} · {date(q.observedAt)}
                {Date.now() - q.observedAt > 300000 ||
                (q.resetsAt !== null && q.resetsAt <= Date.now())
                  ? ' · Desatualizada'
                  : ''}
              </small>
            </div>
          ))
        )}
      </div>
      {a.problem && <p className="account-problem">{a.problem}</p>}
      {login && (
        <div className="login-panel" role="status">
          <strong>
            {login.phase === 'starting'
              ? 'Preparando login…'
              : login.phase === 'cancelling'
                ? 'Cancelando login…'
                : 'Login em andamento'}
          </strong>
          <p>
            {login.canCopyLink
              ? 'Copie o link e abra no navegador da sua preferência. Ele continua disponível enquanto esta tentativa estiver ativa.'
              : 'Conclua a autenticação no terminal oficial.'}
          </p>
          {login.canCopyLink && (
            <div className="login-link-actions">
              <button
                className="outline-button"
                disabled={busy || login.phase !== 'waiting'}
                onClick={() => void act('account.login.copy')}
              >
                Copiar link
              </button>
              <button
                className="outline-button"
                disabled={busy || login.phase !== 'waiting'}
                onClick={() => void act('account.login.open')}
              >
                Abrir no navegador padrão
              </button>
            </div>
          )}
          <button
            className="danger-button"
            disabled={login.phase === 'cancelling'}
            onClick={() => void act('account.login.cancel')}
          >
            Cancelar login
          </button>
        </div>
      )}
      <div className="account-actions">
        <button
          disabled={busy || !!login}
          onClick={() => void act(a.connected ? 'account.refresh' : 'account.login')}
        >
          {a.connected ? 'Atualizar conexão' : 'Entrar'}
        </button>
        {!a.connected && (
          <button disabled={busy} onClick={() => void act('account.refresh')}>
            Atualizar conexão
          </button>
        )}
        <button onClick={() => setDetails(!details)} aria-expanded={details}>
          Ajustes {details ? '⌃' : '⌄'}
        </button>
      </div>
      {details && (
        <div className="account-details">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={a.paused}
              onChange={(e) =>
                void command({
                  type: 'account.patch',
                  id: a.id,
                  patch: { paused: e.target.checked },
                })
              }
            />{' '}
            Pausar seleção automática
          </label>
          <label>
            Prioridade (maior primeiro)
            <input
              type="number"
              min={-100}
              max={100}
              defaultValue={a.priority}
              onBlur={(e) =>
                void command({
                  type: 'account.patch',
                  id: a.id,
                  patch: { priority: Number(e.target.value) },
                })
              }
            />
          </label>
          <label>
            Grupo de quota compartilhada
            <input
              placeholder="Vazio para conta independente"
              defaultValue={a.group ?? ''}
              maxLength={80}
              onBlur={(e) =>
                void command({
                  type: 'account.patch',
                  id: a.id,
                  patch: { group: e.target.value || null },
                })
              }
            />
          </label>
          <p className="field-hint">
            Use o mesmo grupo apenas para contas que compartilham a quota. A fila respeita esse
            vínculo; os percentuais não são somados.
          </p>
          {a.provider === 'claude' && (
            <>
              <label>
                ID completo do modelo
                <input
                  value={manual}
                  maxLength={120}
                  onChange={(e) => setManual(e.target.value)}
                  placeholder="claude-…"
                />
              </label>
              <button
                className="outline-button"
                disabled={!manual.trim()}
                onClick={() =>
                  void command({
                    type: 'account.patch',
                    id: a.id,
                    patch: { manualModel: manual.trim() },
                  }).then((r) => {
                    if (r.ok) setManual('');
                  })
                }
              >
                Adicionar modelo
              </button>
              <p className="field-hint">
                Informe o ID disponível na sua conta. O acesso será verificado no primeiro envio.
              </p>
            </>
          )}
          <button
            className="danger-button"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Desconectar ${a.name}? As conversas serão preservadas.`))
                void act('account.logout');
            }}
          >
            Desconectar conta
          </button>
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<App />);
