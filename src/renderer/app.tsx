import { version } from '../../package.json';
import { Channel, invoke } from '@tauri-apps/api/core';
import { isBlank, savedChats } from '../shared/blank';
import { userQuestion } from '../shared/guide';
import { LocalModels } from './LocalModels';
import { LocalImages } from './LocalImages';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { GoogleFlowCard } from './GoogleFlowCard';
import type {
  Account,
  Command,
  Conversation,
  DesktopAPI,
  MediaCommand,
  NewFlow,
  Reply,
  State,
} from '../shared/contracts';
import './theme.css';
import './style.css';
import { applyTheme } from './theme';
import { DialogHeader, ThemeSetting, Status } from './Controls';
import { ModelFolder } from './ModelFolder';
import { BrandIcon, BrandSelect } from './Brand';
import { VideoCard } from './VideoCard';
import { StepsEditor, StepsStatus } from './Steps';
import { MentionPanel, useMentions } from './Mentions';
import { findMention, toolsFor } from '../shared/mentions';
import { readableMark, splitSteps } from '../shared/steps';
import { desktop, mediaCommand } from './desktop';
import {
  importImages,
  MediaComposer,
  MediaSettings,
  MessageMedia,
  SpeechControl,
  stopPlayback,
} from './MediaTools';
import { VoiceConversation, voiceTurnFor } from './VoiceConversation';

import {
  Activity,
  AudioLines,
  Monitor,
  RefreshCw,
  Brush,
  AtSign,
  Clapperboard,
  UserPlus,
  ArrowUp,
  ChevronDown,
  CircleUserRound,
  Copy,
  Download,
  Ellipsis,
  FileDown,
  Lightbulb,
  ListChecks,
  MessageSquare,
  PanelLeft,
  PencilLine,
  PenLine,
  Plus,
  Search,
  Settings2,
  Sparkles,
  SquarePen,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { Mark, ModelPicker, Ribbon } from './Workspace';
import { RelaySettings, resolvedRelay } from './RelaySettings';
import './workspace.css';
import { Harness, ProjectRail, fresh, type Location as HarnessLocation } from './Harness';
window.iamaster = desktop;
applyTheme();

declare global {
  interface Window {
    iamaster: DesktopAPI;
  }
}
const empty: State = { accounts: [], conversations: [], messages: [], runs: [] };
const date = (time: number) =>
  new Date(time).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const names = { codex: 'Codex', claude: 'Claude', ollama: 'Ollama', comfyui: 'ComfyUI' };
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
/** Envio direto ao Ollama, decidido pelo usuário. */
function LocalSend({
  models,
  disabled,
  send,
}: {
  models: string[];
  disabled: boolean;
  send: (model: string) => void;
}) {
  if (!models.length) return null;
  return (
    <BrandSelect
      className="local-send"
      aria-label="Enviar ao modelo local"
      title="Envia só este texto a um modelo do Ollama. A resposta entra na conversa e o modelo principal a recebe na próxima mensagem."
      value=""
      disabled={disabled}
      pick={send}
      options={[
        { value: '', label: 'Modelo local', disabled: true },
        ...models.map((m) => ({ value: m, label: m, provider: 'ollama' as const, model: m })),
      ]}
    />
  );
}
function App() {
  const [localOpen, setLocalOpen] = useState(false);
  async function useLocal(model: string) {
    const r = await command({ type: 'conversation.create' });
    if (!r.ok || !r.createdId) return;
    const id = r.createdId;
    const s = await command({
      type: 'conversation.select',
      id,
      selection: { provider: 'ollama', accountId: null, model },
    });
    if (s.ok) {
      setSelected(id);
      setSearch('');
      requestAnimationFrame(() => input.current?.focus());
      setLocalOpen(false);
    }
  }
  const [full, setState] = useState<State>(empty);
  // O ComfyUI só gera imagens; fica fora das telas que escolhem contas e modelos de conversa.
  const state = useMemo(
    () => ({ ...full, accounts: full.accounts.filter((a) => a.provider !== 'comfyui') }),
    [full],
  );
  const comfy = full.accounts.find((a) => a.provider === 'comfyui');
  const localModelIds = full.accounts
    .filter((a) => a.provider === 'ollama' && a.connected)
    .flatMap((a) => a.models.map((m) => m.id));
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, openPanel] = useState<HarnessLocation | null>(null);
  const openChat = (id: string) => {
    setSelected(id);
    openPanel(null);
    setNotice('');
  };
  const [settings, setSettings] = useState('Geral');
  const input = useRef<HTMLTextAreaElement>(null);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        setLocalOpen(false);
        setDialog(null);
        if (menu.current) menu.current.open = false;
      }
      if (dialog || localOpen || panel) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCollapsed(false);
        requestAnimationFrame(() =>
          document.querySelector<HTMLInputElement>('.sidebar input')?.focus(),
        );
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        void newChat();
      }
    };
    const outside = (e: MouseEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false;
    };
    document.addEventListener('keydown', key);
    document.addEventListener('click', outside);
    return () => {
      document.removeEventListener('keydown', key);
      document.removeEventListener('click', outside);
    };
  });
  const [collapsed, setCollapsed] = useState(false);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [dialog, setDialog] = useState<
    'connect' | 'settings' | 'rename' | 'models' | 'accounts' | 'relay' | 'images' | 'steps' | null
  >(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [sidebarWidth, setSidebarWidth] = useState(274);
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
    const isMedia =
      c.type.startsWith('media.') ||
      c.type.startsWith('speech.') ||
      c.type === 'engine.install' ||
      c.type === 'engine.remove' ||
      c.type === 'conversation.export' ||
      c.type === 'conversation.autoRead';
    // Voice, Brainstorm and diagnostics commands are part of Command and use the same Tauri command.
    const r = await (isMedia
      ? mediaCommand(c as MediaCommand)
      : window.iamaster.command(c as Command));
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
            setSelected(savedChats(r.state).at(-1)?.id ?? null);
          }
        }
      });
    };
    refresh();
    return window.iamaster.onChange(refresh);
  }, []);
  const chat = state.conversations.find((c) => c.id === selected);
  const scope = chat?.workspace?.project ?? '';
  const projectName = state.entries?.find((e) => e.id === scope)?.title;
  const messages = state.messages.filter((m) => m.conversationId === selected);
  const currentRun = state.runs.find(
    (r) => r.conversationId === selected && ['running', 'queued'].includes(r.status),
  );
  const draft = chat ? (drafts[chat.id] ?? chat.draft) : (drafts.unsaved ?? '');
  const tools = useMemo(() => toolsFor(full.accounts), [full.accounts]);
  const mention = useMemo(() => findMention(draft, tools), [draft, tools]);
  const mentions = useMentions({ draft, tools, input, edit: editDraft });
  const suggested = useMemo(
    () => splitSteps(draft, state.accounts, chat),
    [draft, state.accounts, chat?.accountId, chat?.model],
  );
  useEffect(() => {
    if (!chat) {
      const saved = sessionStorage.getItem('iamaster.unsaved');
      if (saved) setDrafts((old) => ({ ...old, unsaved: saved }));
    }
  }, [chat?.id]);
  useEffect(() => {
    if (drafts.unsaved !== undefined) sessionStorage.setItem('iamaster.unsaved', drafts.unsaved);
  }, [drafts.unsaved]);
  const mediaActions = {
    state,
    apply: (r: Reply) => {
      if (r.ok) setState(r.state);
      else setNotice(r.error);
    },
    notice: setNotice,
  };
  // Server-side draft changes (an utterance kept for review) replace the local copy of that draft.
  const resyncDraft = (id: string) =>
    setDrafts((old) => {
      if (!(id in old)) return old;
      const next = { ...old };
      delete next[id];
      return next;
    });
  useEffect(() => {
    for (const job of state.jobs ?? []) {
      if (
        !['completed', 'failed', 'cancelled'].includes(job.status) ||
        seenMediaJobs.current.has(job.id)
      )
        continue;
      seenMediaJobs.current.add(job.id);
      if (job.status === 'failed' && job.error) setNotice(job.error);
      if (job.status === 'completed' && job.kind === 'transcribe' && job.conversationId) {
        const transcript = state.media?.find((a) => a.id === job.targetId)?.transcript;
        if (transcript)
          setDrafts((old) => {
            const id = job.conversationId!;
            const previous = old[id];
            return previous === undefined || previous.includes(transcript)
              ? old
              : { ...old, [id]: `${previous}${previous ? '\n' : ''}${transcript}` };
          });
      }
    }
  }, [state.jobs, state.media]);
  useEffect(() => {
    stopPlayback();
    return () => {
      stopPlayback();
    };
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
    // A conversa aberta ainda está vazia: ela já é a nova conversa.
    if (chat && !chat.workspace?.project && !draft.trim() && isBlank(state, chat)) {
      setSearch('');
      setNotice('');
      requestAnimationFrame(() => input.current?.focus());
      return;
    }
    const r = await command({ type: 'conversation.create' });
    if (r.ok && r.createdId) {
      // Sem herdar o modelo da conversa anterior: cada conversa começa pela escolha dele.
      if (!chat && draft) {
        await command({ type: 'conversation.draft', id: r.createdId, text: draft });
        setDrafts((old) => ({ ...old, unsaved: '' }));
      }
      setSelected(r.createdId);
      setSearch('');
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  function editDraft(text: string) {
    if (!chat) {
      setDrafts((old) => ({ ...old, unsaved: text }));
      return;
    }
    setDrafts((old) => ({ ...old, [chat.id]: text }));
    // Persist every edit, including while another chat is streaming.
    void command({ type: 'conversation.draft', id: chat.id, text });
  }
  /** O único envio da barra. O arroba decide para onde a mensagem vai. */
  async function submit() {
    if (currentRun || working || capturing || voiceActive) return;
    if (!mention) return send();
    const { tool, text } = mention;
    if (tool.id === 'comfyui' && !comfy?.models.length) return setDialog('images');
    if (!text) {
      setNotice(`Escreva o pedido junto com @${tool.token} e aperte Enter.`);
      return;
    }
    if (tool.id === 'comfyui') return generateLocal(text);
    if (tool.id === 'higgsfield') return createVideo(text);
    if (tool.model) return sendLocal(text, tool.model, true);
    const needs = tool.id === 'flow' ? 'claude' : 'codex';
    if (chat?.provider !== needs || !chat.model) {
      setNotice(
        `${tool.label} precisa de uma conversa com o ${names[needs]}. Escolha um modelo dele e aperte Enter de novo.`,
      );
      setDialog('models');
      return;
    }
    if (tool.id === 'codex') return send(text, true);
    if (!chat.googleFlow) {
      const on = await command({ type: 'conversation.googleFlow', id: chat.id, enabled: true });
      if (!on.ok) return;
    }
    return send(`Crie um vídeo no Google Flow: ${text}`);
  }
  async function send(text = draft, generateImage = false) {
    const hasImages = chat?.draftMedia?.some((id) =>
      state.media?.some((a) => a.id === id && a.kind === 'image'),
    );
    if (currentRun) return;
    if (!chat?.model) {
      setDialog('models');
      return;
    }
    if ((!text.trim() && !hasImages) || working || capturing || voiceActive) return;
    setWorking(true);
    setNotice('');
    const input = { conversationId: chat.id, text, generateImage };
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
  async function sendLocal(text: string, localModel: string, fromDraft = false) {
    if (currentRun || working || capturing || voiceActive || !text.trim()) return;
    setWorking(true);
    setNotice('');
    let id = chat?.id;
    if (!id) {
      const created = await command({ type: 'conversation.create' });
      if (created.ok) id = created.createdId;
    }
    if (id) {
      const r = await command({ type: 'send', input: { conversationId: id, text, localModel } });
      if (r.ok && fromDraft) editDraft('');
      setSelected(id);
    }
    setWorking(false);
  }
  async function runSteps(flow: NewFlow) {
    if (currentRun || working) return;
    setWorking(true);
    setNotice('');
    let id = chat?.id;
    if (!id) {
      const created = await command({ type: 'conversation.create' });
      if (created.ok) id = created.createdId;
    }
    if (id) {
      const r = await command({ type: 'flow.start', id, flow });
      if (r.ok) {
        setDrafts((old) => ({ ...old, [chat?.id ?? 'unsaved']: '' }));
        setDialog(null);
      }
      setSelected(id);
    }
    setWorking(false);
  }
  async function generateLocal(text: string) {
    setWorking(true);
    setNotice('');
    let id = chat?.id;
    if (!id) {
      const created = await command({ type: 'conversation.create' });
      if (created.ok) id = created.createdId;
    }
    if (id) {
      const input = { conversationId: id, text, localImage: true };
      const r = await command({ type: 'send', input });
      if (r.ok) editDraft('');
      setSelected(id);
    }
    setWorking(false);
  }
  /** Cria só o cartão. O preço aparece nele, e nada é gerado sem outro clique. */
  async function createVideo(prompt: string) {
    setWorking(true);
    setNotice('');
    let id = chat?.id;
    if (!id) {
      const created = await command({ type: 'conversation.create' });
      if (created.ok) id = created.createdId;
    }
    if (id) {
      const r = await command({ type: 'video.create', id, prompt });
      if (r.ok) editDraft('');
      setSelected(id);
    }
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
      setDialog('accounts');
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
  const filtered = savedChats(state)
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
  const account = full.accounts.find(
    (a) => a.id === (currentRun?.accountId ?? chat?.binding?.accountId),
  );
  /** Conversa aberta, ou uma nova com o rascunho atual. */
  async function ensureChat() {
    if (chat) return chat.id;
    const r = await command({ type: 'conversation.create' });
    if (!r.ok || !r.createdId) return;
    if (draft) await command({ type: 'conversation.draft', id: r.createdId, text: draft });
    setDrafts((old) => ({ ...old, unsaved: '' }));
    return r.createdId;
  }
  async function openContext() {
    const id = await ensureChat();
    if (!id) return;
    setSelected(id);
    openPanel({ project: scope, tab: 'context' });
  }
  async function pickModel(selection: import('../shared/contracts').Selection) {
    const id = await ensureChat();
    if (!id) return;
    const r = await command({ type: 'conversation.select', id, selection });
    if (r.ok) {
      setSelected(id);
      setDialog(null);
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  function localModels() {
    setDialog(null);
    setLocalOpen(true);
  }
  // Durante uma resposta, vale o modelo que está respondendo, mesmo após uma troca automática.
  const using =
    currentRun?.accountId && account
      ? { provider: account.provider, model: currentRun.model, account: account.name }
      : chat?.model
        ? {
            provider: chat.provider,
            model: chat.model,
            account:
              state.accounts.find((a) => a.id === chat.accountId)?.name ?? 'Conta automática',
          }
        : null;
  const opener = !messages.length && !currentRun;
  const sendLabel =
    mention?.tool.label ?? (chat?.model ? 'Enviar mensagem' : 'Escolher modelo antes de enviar');
  useEffect(() => {
    if (!dialog && !localOpen) return;
    if (!document.activeElement?.closest('.modal'))
      document.querySelector<HTMLButtonElement>('.modal .modal-close')?.focus();
  }, [dialog, localOpen]);
  const shortcuts = [
    { Icon: Lightbulb, label: 'Explorar ideias', text: 'Quero explorar ideias para ' },
    { Icon: PenLine, label: 'Escrever', text: 'Me ajude a escrever ' },
    { Icon: ListChecks, label: 'Planejar', text: 'Crie um plano passo a passo para ' },
  ];
  return (
    <div
      className={`workspace ${collapsed ? 'is-collapsed' : ''}`}
      style={collapsed ? undefined : { gridTemplateColumns: `${sidebarWidth}px minmax(0,1fr)` }}
    >
      {panel && (
        <Harness
          key={JSON.stringify([panel.tab, panel.project, panel.item?.id, panel.item?.kind])}
          loc={panel}
          state={state}
          chat={chat}
          command={command}
          go={openPanel}
          select={openChat}
        />
      )}
      <aside className="sidebar" inert={!!dialog || localOpen || !!panel}>
        <div className="brand">
          <Mark />
          IAMaster
          <button
            className="icon-button"
            title="Recolher barra lateral"
            onClick={() => setCollapsed(true)}
          >
            <PanelLeft />
          </button>
        </div>
        <button className="new-chat" onClick={() => void newChat()} title="Nova conversa (Ctrl+N)">
          <SquarePen />
          Nova conversa<kbd>Ctrl N</kbd>
        </button>
        <label className="search">
          <Search />
          <input
            placeholder="Buscar conversas"
            aria-label="Buscar conversas"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button title="Limpar busca" onClick={() => setSearch('')}>
              <X />
            </button>
          ) : (
            <kbd>Ctrl K</kbd>
          )}
        </label>
        <div className="sidebar-content">
          <ProjectRail state={state} go={openPanel} select={openChat} />
          <div className="section-label">Recentes</div>
          {!filtered.length && (
            <p className="sidebar-empty">{search ? 'Nenhum resultado' : 'Sem conversas ainda'}</p>
          )}
          {filtered.map((c) => (
            <button
              key={c.id}
              title={c.title}
              aria-current={selected === c.id}
              className="chat-item"
              onClick={() => {
                setSelected(c.id);
                setNotice('');
              }}
            >
              <MessageSquare />
              <span>
                {c.workspace?.project
                  ? state.entries?.find((e) => e.id === c.workspace?.project)?.title + ' · '
                  : ''}
                {c.title}
              </span>
              {state.runs.some(
                (r) => r.conversationId === c.id && ['running', 'queued'].includes(r.status),
              ) && <span className="live-dot" />}
            </button>
          ))}
        </div>
        <footer className="sidebar-footer">
          <button onClick={localModels}>
            <Download />
            Modelos locais
          </button>
          <button onClick={() => setDialog('images')}>
            <Brush />
            Imagem local
            {comfy?.connected && <span className="local-dot" />}
          </button>
          <button onClick={() => setDialog('accounts')}>
            <CircleUserRound />
            Contas
            {state.accounts.some((a) => a.connected && a.provider !== 'ollama') && (
              <span className="local-dot" />
            )}
          </button>
          <button onClick={() => setDialog('settings')}>
            <Settings2 />
            Configurações
            <small className="app-version" title={updateStatus}>
              v{version}
            </small>
          </button>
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
      <main
        inert={!!dialog || localOpen || !!panel}
        className={opener ? 'main-area initial' : 'main-area'}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) e.preventDefault();
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          void importImages(Array.from(e.dataTransfer.files), chat, mediaActions);
        }}
        onPaste={(e) => {
          const files = Array.from(e.clipboardData.files).filter((f) =>
            f.type.startsWith('image/'),
          );
          if (files.length) {
            e.preventDefault();
            void importImages(files, chat, mediaActions);
          }
        }}
      >
        <header className="chat-header">
          {collapsed && (
            <>
              <button
                className="icon-button"
                title="Expandir barra lateral"
                onClick={() => setCollapsed(false)}
              >
                <PanelLeft />
              </button>
              <button className="icon-button" title="Nova conversa" onClick={() => void newChat()}>
                <SquarePen />
              </button>
            </>
          )}
          {!opener && <h1>{chat?.title}</h1>}
          {chat && (
            <details className="chat-menu" ref={menu}>
              <summary aria-label="Ações da conversa" title="Ações da conversa">
                <Ellipsis />
              </summary>
              <div
                onClick={() => {
                  if (menu.current) menu.current.open = false;
                }}
              >
                <button
                  onClick={() => {
                    setRenameTitle(chat.title);
                    setDialog('rename');
                  }}
                >
                  <PencilLine />
                  Renomear
                </button>
                <button disabled={!!currentRun || voiceActive} onClick={() => setDialog('relay')}>
                  <Settings2 />
                  Troca automática{resolvedRelay(chat, state) ? ' · ativa' : ''}
                </button>
                <button
                  title="Permite que o modelo principal delegue partes a um modelo do Ollama"
                  onClick={() =>
                    void command({
                      type: 'conversation.localHelp',
                      id: chat.id,
                      enabled: chat.localHelp === false,
                    })
                  }
                >
                  <Settings2 />
                  Ajuda do modelo local{chat.localHelp === false ? '' : ' · ativa'}
                </button>
                {(chat.provider === 'claude' || chat.googleFlow) && (
                  <button
                    disabled={!!currentRun}
                    aria-pressed={!!chat.googleFlow}
                    title="O Claude usa o seu Chrome para preparar vídeos no Google Flow. A extensão precisa estar na mesma conta claude.ai."
                    onClick={() =>
                      void command({
                        type: 'conversation.googleFlow',
                        id: chat.id,
                        enabled: !chat.googleFlow,
                      })
                    }
                  >
                    <Clapperboard />
                    Vídeo pelo Flow{chat.googleFlow ? ' · ativo' : ''}
                  </button>
                )}
                <button
                  disabled={!!currentRun || voiceActive}
                  onClick={() =>
                    openPanel(
                      scope
                        ? { tab: 'conversations', project: scope }
                        : {
                            tab: 'project',
                            project: '',
                            item: fresh('project', '', chat.title),
                            link: true,
                          },
                    )
                  }
                >
                  <Plus />
                  {scope ? 'Abrir projeto' : 'Criar projeto com este chat'}
                </button>
                <button onClick={() => void command({ type: 'conversation.export', id: chat.id })}>
                  <FileDown />
                  Exportar
                </button>
                <button
                  className="danger-button"
                  disabled={!!currentRun}
                  onClick={() => {
                    if (window.confirm('Excluir esta conversa e seu histórico local?'))
                      void command({ type: 'conversation.delete', id: chat.id }).then((r) => {
                        if (r.ok) setSelected(savedChats(r.state).at(-1)?.id ?? null);
                      });
                  }}
                >
                  <Trash2 />
                  Excluir
                </button>
              </div>
            </details>
          )}
        </header>
        {notice && !dialog && !localOpen && (
          <div className="notice" role="status">
            <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Fechar aviso">
              ×
            </button>
          </div>
        )}
        <div className="messages" ref={scroll}>
          {opener ? (
            <div className="welcome">
              <Ribbon />
              <h2>Como posso ajudar?</h2>
            </div>
          ) : (
            <div className="message-column">
              {messages.map((m) => {
                const run = state.runs.find((r) => r.id === m.runId);
                const a = full.accounts.find((a) => a.id === run?.accountId);
                return (
                  <article key={m.id} className={`message ${m.role}`}>
                    <div className="message-avatar">{m.role === 'user' ? null : <Mark />}</div>
                    <div className="message-body">
                      {m.role === 'assistant' && (
                        <div className="message-meta">
                          {a && <BrandIcon provider={a.provider} model={run?.model} />}
                          <strong>
                            {a ? (run?.step ? a.name : names[a.provider]) : 'Assistente'}
                          </strong>
                          <span title={a?.name}>
                            {run?.reportedModel ??
                              (run?.model ? run.model + ' (não confirmado)' : '')}
                          </span>
                        </div>
                      )}
                      {m.role === 'assistant' &&
                        run?.status === 'running' &&
                        run.preparingHandoff && (
                          <div className="message-meta" role="status">
                            Preparando resumo para a próxima conta…
                          </div>
                        )}
                      {m.role === 'assistant' && run?.checkpoint && (
                        <details>
                          <summary>Resumo de continuidade</summary>
                          <p>{run.checkpoint}</p>
                        </details>
                      )}
                      {m.role === 'assistant' &&
                        run?.handoffs?.map((route, i) => (
                          <div key={i} className="message-meta">
                            Troca por cota · {route}
                          </div>
                        ))}
                      {m.role === 'assistant' && !!run?.context?.sources.length && (
                        <details>
                          <summary>Fontes do Harness ({run.context.sources.length})</summary>
                          {run.context.sources.map((id, i) => {
                            const e = state.entries?.find((e) => e.id === id);
                            return e ? (
                              <button
                                className="h-source"
                                key={i}
                                onClick={() => openPanel({ project: scope, tab: e.kind, item: e })}
                              >
                                {e.title}
                              </button>
                            ) : (
                              <small key={i}>Fonte removida</small>
                            );
                          })}
                        </details>
                      )}
                      <MessageMedia message={m} actions={mediaActions} reuseIn={chat?.id} />
                      {m.text ? (
                        <RichText
                          text={
                            m.role === 'user'
                              ? userQuestion(m.text)
                              : run?.step
                                ? readableMark(m.text)
                                : m.text.replace(
                                    /(?:^|\n)\[\[(?:criar-pasta:|higgsfield:|flow)[^\n]*$/,
                                    '',
                                  )
                          }
                        />
                      ) : (
                        <span className="pending-text">
                          {run?.status === 'queued'
                            ? 'Na fila · aguardando a conta ficar disponível'
                            : run?.status === 'running'
                              ? run.localImage
                                ? 'Gerando imagem neste PC…'
                                : a?.provider === 'ollama' && !run.reportedModel
                                  ? a.problem
                                    ? 'Abrindo o Ollama… A primeira resposta pode demorar alguns minutos.'
                                    : 'Carregando o modelo local. A primeira resposta pode demorar alguns minutos.'
                                  : 'Pensando…'
                              : 'Sem resposta textual.'}
                        </span>
                      )}
                      {m.video && <VideoCard message={m} command={command} />}
                      {m.googleFlow && (
                        <GoogleFlowCard
                          message={m}
                          current={!!chat?.googleFlow && m.id === messages.at(-1)?.id}
                          disabled={!!currentRun || working}
                          command={command}
                        />
                      )}
                      {m.role === 'assistant' && (
                        <div className="message-actions">
                          {m.text && (
                            <button
                              className="action-copy"
                              title="Copiar resposta"
                              aria-label="Copiar resposta"
                              onClick={() =>
                                void navigator.clipboard
                                  .writeText(m.text)
                                  .then(() => setNotice('Resposta copiada.'))
                                  .catch(() => setNotice('Não foi possível copiar.'))
                              }
                            >
                              <Copy />
                            </button>
                          )}
                          {!run?.localImage && (
                            <SpeechControl
                              message={m}
                              run={run}
                              autoRead={Boolean(chat?.autoRead) && !voiceActive}
                              enabled={!capturing && !voiceActive}
                              actions={mediaActions}
                            />
                          )}
                          {run?.status === 'cancelled' && (
                            <span>
                              {voiceTurnFor(state, run.id)?.status === 'interrupted'
                                ? 'Interrompida pela sua fala'
                                : 'Interrompida'}
                            </span>
                          )}
                          {(() => {
                            const turn = voiceTurnFor(state, run?.id);
                            if (!turn) return null;
                            const narrated = turn.chunks.filter(
                              (c) => c.status === 'played',
                            ).length;
                            return (
                              <span className="voice-mark">
                                Conversa por voz ·{' '}
                                {narrated
                                  ? `${narrated} de ${turn.chunks.length} trechos narrados`
                                  : 'nenhum trecho narrado'}
                                {turn.status === 'interrupted' && turn.chunks.length > narrated
                                  ? ' · o restante não foi ouvido'
                                  : ''}
                              </span>
                            );
                          })()}
                          {run?.status === 'interrupted' && (
                            <span>Interrompida ao fechar o aplicativo</span>
                          )}
                          {run?.error && <span className="run-error">{run.error}</span>}
                          {run &&
                            !run.localImage &&
                            !run.step &&
                            !['queued', 'running'].includes(run.status) && (
                              <LocalSend
                                models={localModelIds}
                                disabled={!!currentRun || working || capturing || voiceActive}
                                send={(model) => {
                                  const original = state.messages.find(
                                    (msg) => msg.runId === run.id && msg.role === 'user',
                                  );
                                  if (original) void sendLocal(original.text, model);
                                }}
                              />
                            )}
                          {run?.localHelper && run.status === 'completed' && chat?.model && (
                            <button
                              disabled={!!currentRun}
                              onClick={() => {
                                editDraft(
                                  'Continue a tarefa usando a resposta do modelo local acima. Confira antes de usar.',
                                );
                                input.current?.focus();
                              }}
                            >
                              Continuar com {chat.model}
                            </button>
                          )}
                          {run &&
                            !run.step &&
                            ['failed', 'cancelled', 'interrupted'].includes(run.status) && (
                              <button
                                disabled={!!currentRun}
                                onClick={() => {
                                  const original = state.messages.find(
                                    (msg) => msg.runId === run.id && msg.role === 'user',
                                  );
                                  if (original) {
                                    editDraft(original.text);
                                    if (chat)
                                      for (const mediaId of original.mediaIds ?? [])
                                        void command({
                                          type: 'media.attach',
                                          id: chat.id,
                                          mediaId,
                                        });
                                  }
                                }}
                              >
                                Preparar nova tentativa
                              </button>
                            )}
                        </div>
                      )}
                      {m.role === 'assistant' &&
                        !run?.localImage &&
                        ['waiting', 'generating'].includes(run?.imageStatus ?? '') && (
                          <p role="status">
                            Gerando imagem no provedor… O arquivo será mostrado quando for recebido.
                          </p>
                        )}
                      {m.role === 'user' && voiceTurnFor(state, m.runId) && (
                        <small className="voice-mark">
                          Fala transcrita localmente e enviada automaticamente · o provedor recebeu
                          somente o texto
                        </small>
                      )}
                      {chat && m.text && (!run || !['queued', 'running'].includes(run.status)) && (
                        <details className="h-keep">
                          <summary>Salvar em…</summary>
                          {(['memory', 'skill', 'agent', 'page'] as const).map((kind) => (
                            <button
                              key={kind}
                              disabled={kind === 'page' && !scope}
                              onClick={() => {
                                const snippet = window.getSelection()?.toString() || m.text;
                                openPanel({
                                  project: scope,
                                  tab: kind,
                                  item: {
                                    ...fresh(kind, scope, snippet.slice(0, 62)),
                                    body: snippet,
                                    origin: chat.id,
                                    localOnly: true,
                                  },
                                });
                              }}
                            >
                              {
                                {
                                  memory: 'Memória',
                                  skill: 'Skill',
                                  agent: 'Agente',
                                  page: scope ? 'Conhecimento' : 'Página (crie um projeto)',
                                }[kind]
                              }
                            </button>
                          ))}
                        </details>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
        <div className="composer-area">
          {chat?.flow && (
            <StepsStatus
              flow={chat.flow}
              accounts={state.accounts}
              busy={!!currentRun || working}
              stop={() => currentRun && void command({ type: 'cancel', id: currentRun.id })}
              resume={(action) => void command({ type: 'flow.resume', id: chat.id, action })}
              close={() => void command({ type: 'flow.close', id: chat.id })}
            />
          )}
          <div className="composer">
            <VoiceConversation
              chat={chat}
              actions={mediaActions}
              onActiveChange={setVoiceActive}
              resyncDraft={resyncDraft}
            />
            <MediaComposer
              chat={chat}
              actions={mediaActions}
              micDisabled={voiceActive}
              onCaptureChange={(active) => {
                setCapturing(active);
                if (active)
                  for (const job of state.jobs ?? [])
                    if (
                      job.kind === 'speech' &&
                      job.conversationId === selected &&
                      ['queued', 'running'].includes(job.status)
                    )
                      void mediaCommand({ type: 'media.cancel', id: job.id });
              }}
            />
            <textarea
              aria-label="Sua mensagem"
              ref={input}
              placeholder="Escreva uma mensagem… Use @ para gerar imagem ou vídeo"
              title="Enter para enviar · Shift + Enter para nova linha · @ para escolher a ferramenta"
              {...mentions.aria}
              value={draft}
              disabled={working}
              maxLength={100000}
              onChange={(e) => {
                editDraft(e.target.value);
                mentions.changed(e);
              }}
              onSelect={mentions.moved}
              onKeyDown={(e) => {
                if (mentions.key(e)) return;
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void submit();
                }
              }}
              rows={2}
            />
            <MentionPanel mentions={mentions} mention={mention} />
            <div className="composer-tools">
              <button
                className="model-summary"
                title={using ? `${using.account} · ${using.model}` : 'Escolher conta e modelo'}
                disabled={!!currentRun || voiceActive}
                onClick={() => setDialog('models')}
              >
                {using ? <BrandIcon provider={using.provider} model={using.model} /> : <Sparkles />}
                <span>{using?.model ?? 'Escolher modelo'}</span>
                <ChevronDown />
              </button>
              <button
                className="h-context"
                title="Contexto da conversa"
                onClick={() => void openContext()}
              >
                <Settings2 />
                <span>{projectName ?? 'Contexto'}</span>
              </button>
              {chat && (
                <button
                  className="icon-button"
                  aria-pressed={!!chat.autoRead}
                  title="Ler respostas em voz alta"
                  onClick={() =>
                    void command({
                      type: 'conversation.autoRead',
                      id: chat.id,
                      enabled: !chat.autoRead,
                    })
                  }
                >
                  <Volume2 />
                </button>
              )}
              {currentRun && (
                <span className="composer-account">
                  {currentRun.status === 'queued' ? 'Na fila' : account?.name}
                </span>
              )}
              {currentRun ? (
                <button
                  className="stop-button"
                  onClick={() => void command({ type: 'cancel', id: currentRun.id })}
                >
                  ■ Interromper
                </button>
              ) : (
                <>
                  <button
                    className="outline-button"
                    disabled={working || capturing || voiceActive}
                    title="Escolher ferramenta: imagem, vídeo ou modelo local (@)"
                    aria-label="Escolher ferramenta"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={mentions.open}
                  >
                    <AtSign />
                  </button>
                  <button
                    className="send-button"
                    aria-label={sendLabel}
                    title={`${sendLabel} (Enter)`}
                    disabled={
                      (!draft.trim() &&
                        !chat?.draftMedia?.some((id) =>
                          state.media?.some((a) => a.id === id && a.kind === 'image'),
                        )) ||
                      working ||
                      capturing ||
                      voiceActive
                    }
                    onClick={() => void submit()}
                  >
                    <ArrowUp />
                  </button>
                </>
              )}
            </div>
          </div>
          {suggested.length > 1 && !mention && !currentRun && (
            <button
              className="outline-button steps-offer"
              disabled={working || capturing || voiceActive}
              title="Cada modelo citado faz uma parte. Você confere tudo antes de executar."
              onClick={() => setDialog('steps')}
            >
              <ListChecks /> Dividir em etapas
            </button>
          )}
          {opener && !draft && (
            <div className="suggestions">
              {shortcuts.map(({ Icon, label, text }) => (
                <button
                  key={label}
                  onClick={() => {
                    editDraft(text);
                    input.current?.focus();
                  }}
                >
                  <Icon />
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </main>
      <LocalModels
        open={localOpen}
        state={state}
        chat={chat}
        command={command}
        close={() => setLocalOpen(false)}
        connect={() => {
          setLocalOpen(false);
          setDialog('connect');
        }}
        useModel={useLocal}
      />
      {dialog && (
        <div
          className="modal-backdrop"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDialog(null);
          }}
        >
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
            <DialogHeader
              close={() => setDialog(null)}
              {...{
                accounts: { title: 'Contas', icon: CircleUserRound },
                settings: { title: 'Configurações', icon: Settings2 },
                connect: { title: 'Conectar conta', icon: UserPlus },
                rename: { title: 'Renomear conversa', icon: PencilLine },
                models: { title: 'Escolher modelo', icon: Sparkles },
                relay: { title: 'Troca automática nesta conversa', icon: Settings2 },
                images: { title: 'Imagem local', icon: Brush },
                steps: { title: 'Dividir em etapas', icon: ListChecks },
              }[dialog]}
            />
            {notice && (
              <div className="notice" role="status">
                {notice}
                <button onClick={() => setNotice('')} aria-label="Fechar aviso">
                  ×
                </button>
              </div>
            )}
            {dialog === 'relay' ? (
              chat && (
                <>
                  {!chat.relay && resolvedRelay(chat, state) && (
                    <p>Reservas herdadas do Harness.</p>
                  )}
                  <RelaySettings
                    key={chat.id}
                    chat={{ relay: resolvedRelay(chat, state) }}
                    accounts={state.accounts}
                    save={(relay) =>
                      void command({ type: 'conversation.relay', id: chat.id, relay }).then((r) => {
                        if (r.ok) setDialog(null);
                      })
                    }
                  />
                  {chat.workspace?.fixed && (
                    <button
                      onClick={() =>
                        void command({
                          type: 'harness.chat',
                          id: chat.id,
                          workspace: { ...chat.workspace, fixed: false },
                        }).then((r) => {
                          if (r.ok) setDialog(null);
                        })
                      }
                    >
                      Voltar às reservas do Harness
                    </button>
                  )}
                </>
              )
            ) : dialog === 'steps' ? (
              <StepsEditor
                goal={draft}
                steps={suggested}
                accounts={state.accounts}
                busy={!!currentRun || working}
                run={(flow) => void runSteps(flow)}
              />
            ) : dialog === 'images' ? (
              <LocalImages account={comfy} command={command} />
            ) : dialog === 'models' ? (
              <ModelPicker
                accounts={state.accounts}
                chat={chat}
                pick={pickModel}
                manage={() => setDialog('accounts')}
                local={localModels}
              />
            ) : dialog === 'accounts' ? (
              <>
                {!state.accounts.some((a) => a.provider !== 'ollama') && (
                  <p>Conecte o Codex ou o Claude para usar sua assinatura.</p>
                )}
                {state.accounts
                  .filter((a) => a.provider !== 'ollama')
                  .map((a) => (
                    <AccountCard
                      key={a.id}
                      account={a}
                      login={state.login?.accountId === a.id ? state.login : null}
                      command={command}
                    />
                  ))}
                <button className="primary-button" onClick={() => setDialog('connect')}>
                  <Plus />
                  Conectar conta
                </button>
              </>
            ) : dialog === 'connect' ? (
              <form onSubmit={(e) => void connect(e)}>
                <label>
                  Provedor
                  <BrandSelect
                    value={provider}
                    pick={(value) => setProvider(value as typeof provider)}
                    options={[
                      { value: 'codex', label: 'Codex · ChatGPT', provider: 'codex' },
                      { value: 'claude', label: 'Claude · Claude Code', provider: 'claude' },
                    ]}
                  />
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
                <nav className="pref-tabs">
                  {[
                    { title: 'Geral', icon: Monitor },
                    { title: 'Áudio e voz', icon: AudioLines },
                    { title: 'Diagnóstico', icon: Activity },
                  ].map(({ title: t, icon: Icon }) => (
                    <button key={t} aria-pressed={settings === t} onClick={() => setSettings(t)}>
                      <Icon />
                      {t}
                    </button>
                  ))}
                </nav>
                {settings === 'Geral' ? (
                  <>
                    <ThemeSetting />
                    <ModelFolder />
                    <p>Conversas e rascunhos ficam salvos neste dispositivo.</p>
                  </>
                ) : settings === 'Áudio e voz' ? (
                  <MediaSettings actions={mediaActions} />
                ) : (
                  <section className="voice-settings">
                    <button onClick={() => void command({ type: 'diagnostics' })}>
                      <RefreshCw />
                      Verificar dependências
                    </button>
                    {state.diagnostics && (
                      <>
                        <ul className="diagnostics">
                          {[
                            {
                              name: 'WebView2',
                              info: state.diagnostics.webview,
                              help: 'Instale o WebView2 Runtime.',
                            },
                            {
                              name: 'Codex',
                              info: state.diagnostics.codex,
                              help: 'Cliente ausente no PATH.',
                            },
                            {
                              name: 'Claude Code',
                              info: state.diagnostics.claude,
                              help: 'Cliente ausente no PATH.',
                            },
                            { name: 'Transcrição local', info: state.diagnostics.stt, help: '' },
                            { name: 'Voz local', info: state.diagnostics.tts, help: '' },
                          ].map(({ name, info, help }) => (
                            <li key={name}>
                              <div>
                                <strong>{name}</strong>
                                {typeof info === 'string' ? (
                                  <small>{info}</small>
                                ) : !info && help ? (
                                  <small>{help}</small>
                                ) : null}
                              </div>
                              <Status active={!!info}>{info ? 'Disponível' : 'Ausente'}</Status>
                            </li>
                          ))}
                        </ul>
                        <small>
                          IAMaster {state.diagnostics.appVersion} · {state.diagnostics.os} ·{' '}
                          {date(state.diagnostics.checkedAt)}
                        </small>
                      </>
                    )}
                  </section>
                )}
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
  const [name, setName] = useState<string | null>(null);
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
    <div className="account-card">
      <div className="account-title">
        <span className="symbol">
          <BrandIcon provider={a.provider} />
        </span>
        <div>
          {name === null ? (
            <strong>
              {a.name}
              <button
                className="icon-button"
                aria-label={`Renomear ${a.name}`}
                title="Renomear"
                onClick={() => setName(a.name)}
              >
                <PencilLine />
              </button>
            </strong>
          ) : (
            <form
              className="account-rename"
              onSubmit={(e) => {
                e.preventDefault();
                void command({ type: 'account.patch', id: a.id, patch: { name } }).then(
                  (r) => r.ok && setName(null),
                );
              }}
            >
              <input
                autoFocus
                aria-label="Nome da conta"
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Escape') return;
                  // Cancela só a edição, sem fechar a janela de contas.
                  e.preventDefault();
                  setName(null);
                }}
              />
              <button className="outline-button" disabled={!name.trim()}>
                Salvar
              </button>
              <button type="button" className="outline-button" onClick={() => setName(null)}>
                Cancelar
              </button>
            </form>
          )}
          <small>
            {names[a.provider]}
            {a.plan ? ` · ${a.plan}` : ''}
          </small>
        </div>
        <Status active={a.connected}>
          {a.connected
            ? a.provider === 'ollama' && a.problem
              ? 'Fechado, abre ao usar'
              : 'Conectada'
            : 'Desconectada'}
        </Status>
      </div>
      {a.identity && <div className="account-identity">{a.identity}</div>}
      {a.group && <div className="group-label">Grupo manual: {a.group}</div>}
      <div className="quotas">
        {a.quotas.length > 0 &&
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
          ))}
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
          {a.connected && <RefreshCw />}
          {a.connected ? 'Atualizar' : 'Entrar'}
        </button>
        {!a.connected && (
          <button disabled={busy} onClick={() => void act('account.refresh')}>
            Atualizar conexão
          </button>
        )}
        <button onClick={() => setDetails(!details)} aria-expanded={details}>
          Ajustes <ChevronDown />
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
const root = createRoot(document.getElementById('root')!);
let updateStatus = 'Atualizações automáticas ao iniciar';
async function start() {
  const progress = new Channel<string>();
  progress.onmessage = (status) =>
    root.render(
      <div className="update-status" role="status">
        {status}
      </div>,
    );
  progress.onmessage('Verificando atualizações…');
  try {
    const checked = await invoke<boolean>('startup_update', { progress });
    updateStatus = checked
      ? 'Versão atual verificada no GitHub'
      : 'Atualizações automáticas desativadas nesta sessão';
  } catch (error) {
    updateStatus = 'Falha na atualização. O IAMaster tentará novamente ao iniciar.';
    console.warn('Atualização indisponível', error);
  }
  root.render(<App />);
}
void start();
