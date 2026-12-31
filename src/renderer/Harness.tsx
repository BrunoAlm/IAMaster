import { useState, useEffect } from 'react';
import { PageBlocks } from './PageBlocks';
import { invoke } from '@tauri-apps/api/core';
import {
  Folder,
  FolderPlus,
  Plus,
  X,
  Layers,
  FileText,
  ArrowLeft,
  Box,
  ChevronRight,
  MessageSquare,
  Pin,
  BookOpen,
  Search,
} from 'lucide-react';
import type {
  Entry,
  EntryKind,
  Conversation,
  Workspace,
  State,
  Command,
  MediaCommand,
  Reply,
} from '../shared/contracts';
import { isBlank, savedChats } from '../shared/blank';
import { readMedia } from './desktop';
import { BrandSelect } from './Brand';
import { TeamEditor, Task, ToolBox } from './HarnessActions';
import { fresh, visible, runTeam } from './teamRunner';
export { fresh } from './teamRunner';
import './harness.css';
import { RelaySettings } from './RelaySettings';

type Tab = EntryKind | 'history' | 'conversations' | 'context';
export type Location = { project: string; tab: Tab; item?: Entry; seed?: string; link?: boolean };
export type Dispatch = (cmd: Command | MediaCommand) => Promise<Reply>;
type Props = {
  state: State;
  chat?: Conversation;
  command: Dispatch;
  go: (loc: Location | null) => void;
  select: (id: string) => void;
};
const labels: Record<Tab, string> = {
  project: 'Projetos',
  conversations: 'Conversas',
  page: 'Conhecimento',
  folder: 'Pastas',
  asset: 'Assets',
  memory: 'Memórias',
  skill: 'Skills',
  agent: 'Agentes',
  instruction: 'Instruções',
  team: 'Equipes',
  tool: 'Ferramentas',
  settings: 'Preferências',
  proposal: 'Propostas',
  history: 'Histórico',
  task: 'Tarefas',
  context: 'Contexto ativo',
};
const singular: Record<EntryKind, string> = {
  project: 'Projeto',
  folder: 'Pasta',
  asset: 'Asset',
  memory: 'Memória',
  skill: 'Skill',
  agent: 'Agente',
  team: 'Equipe',
  instruction: 'Instrução',
  page: 'Página',
  settings: 'Preferências',
  proposal: 'Proposta',
  task: 'Tarefa',
  tool: 'Ferramenta',
};
const general: Tab[] = [
  'instruction',
  'memory',
  'skill',
  'agent',
  'team',
  'task',
  'tool',
  'settings',
  'proposal',
  'history',
];
const templates: Record<string, string[]> = {
  Livre: [],
  Livro: ['Manuscrito', 'Personagens', 'Cenários', 'Linha do tempo'],
  Software: ['Requisitos', 'Arquitetura', 'API', 'Testes'],
  Jogo: ['Design do jogo', 'Personagens', 'Mecânicas', 'Balanceamento'],
  Pesquisa: ['Perguntas', 'Fontes', 'Conclusões'],
  Vídeo: ['Roteiro', 'Cenas', 'Produção'],
  Serviço: ['Escopo', 'Processos', 'Entregas'],
};
const workflows: Record<string, string> = {
  Software:
    'Reproduza o problema, identifique a causa e proponha a menor mudança que a corrige. Liste um teste de regressão e separe resultados comprovados de verificações pendentes.',
  Jogo: 'Antes de editar, identifique engine, versão, cena e projeto alvo. Defina o comportamento esperado com base no documento de design. Descreva o teste em jogo e qualquer efeito no balanceamento.',
  Livro:
    'Confira a continuidade de personagens, cenários e datas no manuscrito. Ao revisar uma cena, cite a página de origem e sinalize contradições antes de alterar fatos estabelecidos.',
  Pesquisa:
    'Registre pergunta, fontes primárias, datas e conclusões. Diferencie evidências, inferências e lacunas e não invente citações.',
  Vídeo:
    'Decomponha o roteiro em cenas com duração, enquadramento, áudio e assets necessários. Confira a duração total e os arquivos ainda ausentes.',
  Serviço:
    'Especifique entradas, entregas, validações e critérios de aceite. Peça revisão antes de ações externas e registre o resultado de cada uma.',
};
const time = (t: number) =>
  new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
export function ProjectRail({ state, go, select }: Pick<Props, 'state' | 'go' | 'select'>) {
  const projects = state.entries?.filter((e) => e.kind === 'project' && !e.disabled) ?? [];
  return (
    <>
      <button
        className="chat-item"
        onClick={() => go({ project: '', tab: 'project', item: fresh('project') })}
      >
        <FolderPlus />
        Novo projeto
      </button>
      <button className="chat-item" onClick={() => go({ project: '', tab: 'memory' })}>
        <Layers />
        Harness global
      </button>
      <button
        className="section-label h-projects"
        onClick={() => go({ project: '', tab: 'project' })}
      >
        Projetos <ChevronRight />
      </button>
      {projects.map((p) => (
        <details key={p.id} className="h-tree">
          <summary>
            <span />
            <button
              className="chat-item"
              onClick={(ev) => {
                ev.preventDefault();
                go({ project: p.id, tab: 'conversations' });
              }}
            >
              <Folder />
              <span>{p.title}</span>
            </button>
          </summary>
          {(['asset', 'page', 'memory'] as Tab[]).map((t) => (
            <button key={t} className="chat-item" onClick={() => go({ project: p.id, tab: t })}>
              {t === 'memory' ? 'Harness' : labels[t]}
            </button>
          ))}
          {savedChats(state)
            .filter((c) => c.workspace?.project === p.id)
            .map((c) => (
              <button key={c.id} className="chat-item" onClick={() => select(c.id)}>
                <MessageSquare />
                <span>{c.title}</span>
              </button>
            ))}
        </details>
      ))}
    </>
  );
}
function Preview({ row, state }: { row: Entry; state: State }) {
  const asset = state.media?.find((m) => m.id === row.media);
  const [url, set] = useState('');
  useEffect(() => {
    set('');
    if (
      !asset ||
      (asset.kind === 'file' && !/\.(wav|mp3|m4a|ogg|flac|mp4|webm|gif)$/i.test(row.title))
    )
      return;
    let active = true;
    let u = '';
    void readMedia(asset.id, asset.mime, asset.kind === 'image')
      .then((blob) => {
        if (active) {
          u = URL.createObjectURL(
            asset.kind === 'file'
              ? blob.slice(
                  0,
                  blob.size,
                  /\.gif$/i.test(row.title)
                    ? 'image/gif'
                    : /\.webm$/i.test(row.title)
                      ? 'video/webm'
                      : /\.mp4$/i.test(row.title)
                        ? 'video/mp4'
                        : 'audio/' + (row.title.split('.').pop() || 'mpeg'),
                )
              : blob,
          );
          set(u);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (u) URL.revokeObjectURL(u);
    };
  }, [asset?.id]);
  return url ? (
    /\.(mp4|webm)$/i.test(row.title) ? (
      <video style={{ maxWidth: '100%' }} src={url} controls />
    ) : asset?.kind === 'audio' || (asset?.kind === 'file' && !/\.gif$/i.test(row.title)) ? (
      <audio controls src={url} />
    ) : (
      <img src={url} alt={row.title} />
    )
  ) : (
    <Box />
  );
}
function Fields({
  value,
  set,
  rows,
  state,
}: {
  value: Entry;
  set: (delta: Partial<Entry>) => void;
  rows: Entry[];
  state: State;
}) {
  const e = value,
    x = e.extra ?? {},
    extra = (d: Record<string, unknown>) => set({ extra: { ...x, ...d } });
  const kinds = e.kind === 'page' ? 'page' : 'folder';
  const target = rows.filter((r) => r.project === e.project && r.kind === kinds && r.id !== e.id);
  const agents = rows.filter((r) => r.kind === 'agent' && !r.disabled);
  const toggles = (choices: Entry[]) =>
    choices.map((r) => (
      <label className="h-check" key={r.id}>
        <input
          type="checkbox"
          checked={x.links?.includes(r.id) ?? false}
          onChange={(ev) =>
            extra({
              links: ev.target.checked
                ? [...(x.links ?? []), r.id]
                : (x.links ?? []).filter((k: string) => k !== r.id),
            })
          }
        />
        {singular[r.kind]} · {r.title}
      </label>
    ));
  return (
    <>
      {e.kind !== 'settings' && (
        <label>
          Nome
          <input
            autoFocus
            maxLength={180}
            placeholder={singular[e.kind]}
            value={e.title}
            onChange={(a) => set({ title: a.target.value })}
          />
        </label>
      )}
      {e.kind === 'project' && !e.id && (
        <label>
          Estrutura inicial
          <select
            value={x.template ?? 'Livre'}
            onChange={(a) => extra({ template: a.target.value })}
          >
            {Object.keys(templates).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
      )}
      {e.kind === 'project' && (
        <div className="h-folder-picker">
          <label>
            Pasta de referência (opcional)
            <input
              placeholder="Nenhuma pasta selecionada"
              value={x.path ?? ''}
              onChange={(a) => extra({ path: a.target.value })}
            />
          </label>
          <button
            type="button"
            onClick={() =>
              void invoke<string | null>('harness_pick_folder')
                .then((path) => path && extra({ path }))
                .catch((err) => alert(String(err)))
            }
          >
            Escolher pasta…
          </button>
        </div>
      )}
      {['page', 'folder', 'asset'].includes(e.kind) && (
        <label>
          Local
          <select value={e.parent} onChange={(a) => set({ parent: a.target.value })}>
            <option value="">Raiz</option>
            {target.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {e.kind === 'page' && <PageBlocks key={e.id} body={e.body} save={(body) => set({ body })} />}
      {!['folder', 'settings', 'tool', 'page'].includes(e.kind) && (
        <label>
          {e.kind === 'page'
            ? 'Conteúdo · Markdown'
            : e.kind === 'project' || e.kind === 'asset'
              ? 'Descrição'
              : 'Conteúdo e instruções'}
          <textarea
            rows={e.kind === 'page' ? 14 : 5}
            value={e.body}
            onChange={(a) => set({ body: a.target.value })}
          />
        </label>
      )}
      {['settings', 'agent'].includes(e.kind) && (
        <details className="h-routes">
          <summary>
            Modelos de reserva{' '}
            {x.relay?.targets?.length ? '· ' + x.relay.targets.length : '· sem lista própria'}
          </summary>
          <p>
            Estas autorizações serão aplicadas a{' '}
            {e.kind === 'agent'
              ? 'todos os chats deste agente'
              : e.project
                ? 'todos os chats deste projeto'
                : 'todos os chats e projetos que herdam o padrão global'}
            . Salve o item após configurar.
          </p>
          <RelaySettings
            accounts={state.accounts}
            chat={{ relay: x.relay }}
            save={(relay) => extra({ relay })}
          />
          {x.relay === null && <small>Troca desativada neste nível. </small>}
          {x.relay !== undefined && (
            <button
              onClick={() => {
                const config = { ...x };
                delete config.relay;
                set({ extra: config });
              }}
            >
              Remover configuração própria
            </button>
          )}
        </details>
      )}
      {e.kind === 'settings' ? (
        <>
          <label>
            Aprendizado
            <select
              value={x.learning ?? 'manual'}
              onChange={(a) => extra({ learning: a.target.value })}
            >
              <option value="manual">Manual</option>
              <option value="assisted">Assistido · revisar propostas</option>
              <option value="auto">Automático · memórias explícitas do projeto</option>
            </select>
          </label>
          <small>
            No modo automático, “lembre que…” salva uma memória local no projeto. Outras sugestões
            aguardam revisão. O modo manual pausa o aprendizado.
          </small>
          <label>
            Modelo local de embeddings (opcional)
            <input
              placeholder="Nome exato no Ollama"
              value={x.embedding ?? ''}
              onChange={(a) => extra({ embedding: a.target.value.trim() })}
            />
          </label>
          <small>
            Se o modelo não estiver instalado ou a consulta falhar, a busca textual segue
            disponível.
          </small>
        </>
      ) : (
        <label>
          Tags
          <input value={e.tags} onChange={(a) => set({ tags: a.target.value })} />
        </label>
      )}
      {e.kind === 'memory' && (
        <>
          <label>
            Privacidade do agente
            <select value={x.owner ?? ''} onChange={(a) => extra({ owner: a.target.value })}>
              <option value="">Todos do escopo</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Validade opcional
            <input
              type="date"
              value={e.expires ? new Date(e.expires).toISOString().slice(0, 10) : ''}
              onChange={(a) =>
                set({ expires: a.target.value ? Date.parse(a.target.value + 'T23:59:59Z') : 0 })
              }
            />
          </label>
        </>
      )}
      {e.kind === 'agent' && (
        <>
          <label>
            Modelo preferido
            <BrandSelect
              value={x.route ?? ''}
              pick={(route) => extra({ route })}
              options={[
                { value: '', label: 'Usar modelo da conversa' },
                ...state.accounts.flatMap((a) =>
                  a.models.map((m) => ({
                    value: JSON.stringify([a.id, m.id, a.identity]),
                    label: `${a.name} · ${m.id}`,
                    provider: a.provider,
                    model: m.id,
                  })),
                ),
              ]}
            />
          </label>
          <details>
            <summary>Skills, memórias e ferramentas</summary>
            {toggles(
              rows.filter((r) => ['skill', 'tool', 'memory'].includes(r.kind) && !r.disabled),
            )}
          </details>
        </>
      )}
      {e.kind === 'page' && (
        <details>
          <summary>Vincular páginas e assets</summary>
          {toggles(rows.filter((r) => ['page', 'asset'].includes(r.kind) && r.id !== e.id))}
        </details>
      )}
      {e.kind === 'team' && <TeamEditor state={state} agents={agents} entry={e} extra={extra} />}
      {e.kind === 'tool' && <ToolBox entry={e} extra={extra} />}
      {['page', 'memory', 'skill', 'instruction', 'agent', 'asset'].includes(e.kind) && (
        <>
          <label className="h-check">
            <input
              type="checkbox"
              checked={e.localOnly}
              onChange={(a) => set({ localOnly: a.target.checked })}
            />
            Somente contexto local (Ollama)
          </label>
          {!['agent', 'instruction'].includes(e.kind) && (
            <label className="h-check">
              <input
                type="checkbox"
                checked={e.pinned}
                onChange={(a) => set({ pinned: a.target.checked })}
              />
              Sempre incluir no contexto
            </label>
          )}
        </>
      )}
    </>
  );
}

export function Harness({ loc, state, chat, command, go, select }: Props & { loc: Location }) {
  const { project, tab } = loc;
  const all = state.entries ?? [],
    rows = visible(state, project);
  const current = all.find((e) => e.id === project);
  const [editing, edit] = useState<Entry | undefined>(loc.item);
  const [parent, folder] = useState('');
  const [query, search] = useState('');
  const [error, alert] = useState('');
  const [busy, working] = useState(false);
  const [filter, filterBy] = useState('');
  const [link, bind] = useState(!!loc.link);
  const [openTask, task] = useState('');
  const [list, layout] = useState(false);
  const [objective, objectiveText] = useState('');
  const chats = state.conversations.filter((c) => (c.workspace?.project ?? '') === project);
  const listed = chats.filter((c) => !isBlank(state, c));
  const loose = savedChats(state).filter((c) => !c.workspace?.project);
  const active = chat && chats.some((c) => c.id === chat.id) ? chat : undefined;
  const nav = (t: Tab, p = project, item?: Entry) => {
    if (t === tab && p === project && !item) {
      edit(undefined);
      task('');
      return;
    }
    go({ tab: t, project: p, item });
  };
  const show = (e: Entry) => {
    if (e.kind === 'project') nav('conversations', e.id);
    else if (e.kind === 'task') {
      task(e.id);
    } else edit(e);
  };
  const update = (delta: Partial<Entry>) => edit((old) => (old ? { ...old, ...delta } : undefined));
  const add = (k: EntryKind) =>
    edit({
      ...fresh(k, k === 'project' ? '' : project, k === 'settings' ? 'Preferências' : ''),
      parent,
    });
  const root = (e: Entry) => (e.kind === 'folder' ? 'asset' : e.kind);
  const saved = async (e: Entry) => {
    const r = await command({ type: 'harness.save', entry: e });
    if (!r.ok) throw Error(r.error);
    return r.createdId!;
  };
  async function action(fn: () => Promise<unknown>) {
    if (busy) return;
    working(true);
    alert('');
    try {
      await fn();
    } catch (err) {
      alert(err instanceof Error ? err.message : String(err));
    } finally {
      working(false);
    }
  }
  async function workspace(c: Conversation, patch: Workspace) {
    const r = await command({
      type: 'harness.chat',
      id: c.id,
      workspace: { ...c.workspace, ...patch },
    });
    if (!r.ok) throw Error(r.error);
  }
  async function linkChat(c: Conversation, p: string) {
    if (
      !window.confirm(
        'Vincular “' +
          c.title +
          '”? O histórico e as imagens desta conversa ficarão disponíveis no destino.',
      )
    )
      return;
    await workspace(c, { project: p, agent: '', pins: [], bypass: false });
    nav('conversations', p);
  }
  async function start() {
    // A conversa aberta neste projeto ainda está vazia: ela já é a nova conversa.
    if (active && isBlank(state, active)) {
      select(active.id);
      return;
    }
    const r = await command({ type: 'conversation.create' });
    if (!r.ok) throw Error(r.error);
    const id = r.createdId!;
    if (chat?.model)
      await command({
        type: 'conversation.select',
        id,
        selection: { provider: chat.provider, model: chat.model, accountId: chat.accountId },
      });
    await workspace(
      r.state.conversations.find((c) => c.id === id)!,
      { project },
    );
    select(id);
  }
  async function forget(e: Entry, ask = true) {
    if (
      ask &&
      !window.confirm(
        e.kind === 'project'
          ? 'Excluir o projeto, as páginas e os assets definitivamente? As conversas ficarão avulsas.'
          : 'Excluir este item, suas versões e personalizações definitivamente? Os chats originais e backups permanecem.',
      )
    )
      return;
    const r = await command({ type: 'harness.forget', id: e.id, revision: e.revision });
    if (!r.ok) throw Error(r.error);
    edit(undefined);
    if (e.kind === 'project') nav('project', '');
  }
  async function commit(e: Entry) {
    if (!e.title.trim()) throw Error('Informe um nome.');
    const key = await saved(e);
    if (e.kind === 'project') {
      if (!e.id) {
        for (const title of templates[e.extra?.template ?? 'Livre'] ?? [])
          await saved(fresh('page', key, title));
        if (chat && link) await workspace(chat, { project: key, agent: '', pins: [] });
      }
      nav('conversations', key);
      return;
    }
    if (e.author === 'Revisado' && e.extra?.proposal) {
      const old = all.find((p) => p.id === e.extra?.proposal);
      if (old) await forget(old, false);
    }
    edit(undefined);
    if (root(e) !== tab) nav(root(e), e.project);
  }
  async function use(e: Entry) {
    if (!active) return;
    if (e.kind === 'agent') {
      if (e.extra?.route) {
        const [id, model, identity] = JSON.parse(e.extra.route);
        const a = state.accounts.find(
          (a) => a.id === id && a.identity === identity && a.models.some((m) => m.id === model),
        );
        if (!a) throw Error('Confira o modelo preferido deste agente.');
        const r = await command({
          type: 'conversation.select',
          id: active.id,
          selection: { provider: a.provider, model, accountId: id },
        });
        if (!r.ok) throw Error(r.error);
      }
      await workspace(active, { agent: e.id });
    } else if (e.kind === 'asset' && e.media) {
      if (e.localOnly)
        throw Error(
          'Este asset está restrito ao contexto local. Remova a restrição antes de anexar a um chat com suporte a imagens.',
        );
      const r = await command({ type: 'media.attach', id: active.id, mediaId: e.media });
      if (!r.ok) throw Error(r.error);
    } else {
      const pins = active.workspace?.pins ?? [];
      await workspace(active, {
        pins: pins.includes(e.id) ? pins.filter((k) => k !== e.id) : [...pins, e.id],
      });
    }
    select(active.id);
  }
  async function importAssets(files: File[], replace?: Entry) {
    const folders = new Map<string, string>();
    const eligible = files.filter(
      (f) =>
        !/(^|\/)(\.git|\.env[^/]*|node_modules|Library|Temp|obj|target|\.aws)(\/|$)|\.(pem|key|pfx)$/i.test(
          f.webkitRelativePath || f.name,
        ),
    );
    if (!eligible.length)
      throw Error('Nenhum arquivo elegível. Pastas geradas e credenciais ficam de fora.');
    if (eligible.some((f) => f.size > 32 * 1024 * 1024 || !f.size))
      throw Error('A seleção contém arquivo vazio ou maior que 32 MiB.');
    for (const f of eligible) {
      let destination = parent;
      for (const name of (f.webkitRelativePath || '').split('/').slice(0, -1)) {
        const path = destination + '/' + name;
        destination =
          folders.get(path) ??
          rows.find((e) => e.parent === destination && e.title === name && e.kind === 'folder')
            ?.id ??
          (await saved({ ...fresh('folder', project, name), parent: destination }));
        folders.set(path, destination);
      }
      if (f.size > 32 * 1024 * 1024 || !f.size) throw Error('Arquivo vazio ou acima de 32 MiB.');
      const kind =
        ['image/jpeg', 'image/png', 'image/webp'].includes(f.type) && f.size <= 12 * 1024 * 1024
          ? 'image'
          : 'file';
      const send = (format: string) =>
        f.arrayBuffer().then((b) =>
          invoke<Reply>('iamaster_media_import', new Uint8Array(b), {
            headers: {
              'x-conversation-id': project,
              'x-media-kind': 'library-' + format,
              'x-media-name': f.name.replace(/[^ -~]/g, '_').slice(0, 120),
            },
          }),
        );
      let r = await send(kind);
      if (!r.ok && kind === 'image') r = await send('file');
      if (!r.ok) throw Error(r.error);
      const row = r.state.entries!.find((e) => e.id === r.createdId)!;
      const body =
        /\.(txt|md|csv|json|ts|cs|lua|py|rs|gd)$/i.test(f.name) && f.size < 250000
          ? await f.text()
          : '';
      const version = {
        ...(replace ?? row),
        parent: replace?.parent ?? destination,
        title: f.name.slice(0, 180),
        media: row.media,
        body: body || replace?.body || '',
      };
      await saved(version);
      if (replace) await forget(row, false);
    }
    await command({ type: 'state' });
  }
  async function importSkill(f: File) {
    if (f.size > 300000) throw Error('SKILL.md excede 300 KB.');
    const body = await f.text();
    const title = /^name:\s*(.+)$/m.exec(body)?.[1] ?? f.name;
    edit({ ...fresh('skill', project, title), body, tags: 'Importado · ' + f.name });
  }
  const q = query.toLowerCase();
  const find = (e: Entry) =>
    [
      e.title,
      e.body,
      e.tags,
      e.origin,
      chats.find((c) => c.id === e.origin)?.title,
      time(e.updated),
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  const [history, setHistory] = useState<Entry[]>([]);
  const historyKey =
    tab === 'history'
      ? all
          .filter((e) => e.project === project)
          .map((e) => e.id + ':' + e.revision)
          .join(',')
      : '';
  useEffect(() => {
    if (tab !== 'history') return;
    let live = true;
    void window.iamaster.command({ type: 'harness.history', project }).then((r) => {
      if (!live) return;
      if (r.ok) setHistory(r.state.revisions ?? []);
      else alert(r.error);
    });
    return () => {
      live = false;
    };
  }, [tab, project, historyKey]);
  const revisions = history.filter((e) => e.project === project && find(e)).reverse();
  const path: Entry[] = [];
  let cursor = parent;
  while (cursor && !path.some((a) => a.id === cursor)) {
    const r = rows.find((a) => a.id === cursor);
    if (!r) break;
    path.unshift(r);
    cursor = r.parent;
  }
  const shown = rows
    .filter(
      (e) =>
        (e.kind === tab || (tab === 'asset' && e.kind === 'folder')) &&
        find(e) &&
        (!['page', 'asset'].includes(tab) || q || filter === 'all' || e.parent === parent) &&
        (!filter ||
          filter === 'all' ||
          e.kind === 'folder' ||
          (state.media ?? []).some((m) => m.id === e.media && m.kind === filter)),
    )
    .sort(
      (a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || b.updated - a.updated,
    );
  const selectedTask = all.find((e) => e.id === openTask);
  const doc = editing;
  const inherited = !!doc && !!project && !doc.project && doc.kind !== 'project';
  const projectTabs: Tab[] = project ? ['conversations', 'asset', 'page'] : ['project'];
  const pinned = (id: string) => active?.workspace?.pins?.includes(id);
  const latest = state.runs.filter((r) => r.conversationId === active?.id).at(-1);
  const [saving, setSaving] = useState('');
  const automatic = all.filter(
    (e) =>
      e.project === project &&
      e.kind === 'memory' &&
      e.author === 'Automático' &&
      e.revision === 1 &&
      !e.disabled &&
      find(e),
  );
  function leave(next: () => void) {
    if (busy || saving === 'Salvando…') return;
    if (!doc || doc.kind !== 'page' || inherited) return next();
    const original = all.find((e) => e.id === doc.id);
    if (original && JSON.stringify(original) === JSON.stringify(doc)) return next();
    if (!doc.id || !doc.title.trim()) {
      if (
        (!doc.title.trim() && !doc.body.trim()) ||
        window.confirm('Descartar esta edição sem salvar?')
      )
        next();
      return;
    }
    void action(async () => {
      await saved(doc);
      next();
    });
  }
  useEffect(() => {
    if (!editing?.id || editing.kind !== 'page' || !editing.title.trim() || busy) return;
    const old = all.find((e) => e.id === editing.id);
    if (
      !old ||
      old.revision !== editing.revision ||
      JSON.stringify(old) === JSON.stringify(editing)
    )
      return;
    const d = editing;
    const timer = setTimeout(async () => {
      setSaving('Salvando…');
      const r = await command({ type: 'harness.save', entry: d });
      if (!r.ok) {
        alert(r.error);
        setSaving('');
        return;
      }
      const next = r.state.entries!.find((e) => e.id === d.id)!;
      edit((x) =>
        x?.id === d.id
          ? x === d
            ? next
            : { ...x, revision: next.revision, updated: next.updated }
          : x,
      );
      setSaving('Salvo');
    }, 1000);
    return () => clearTimeout(timer);
  }, [editing, busy]);
  return (
    <div
      className="h-shade"
      onKeyDown={(e) => {
        if (e.key === 'Escape') leave(() => go(null));
      }}
    >
      <section className="h-panel" role="dialog" aria-modal="true" aria-label="Projetos e Harness">
        <header>
          <Layers />
          <b>{current?.title ?? 'IAMaster'}</b>
          <span>{project ? 'Projeto' : 'Global'}</span>
          <button aria-label="Fechar painel" onClick={() => leave(() => go(null))}>
            <X />
          </button>
        </header>
        <div className="h-body">
          <nav>
            {[...projectTabs, ...(active ? ['context' as Tab] : []), ...general].map((t) => (
              <button
                className={tab === t ? 'chosen' : ''}
                key={t}
                onClick={() => leave(() => nav(t))}
              >
                {labels[t]}
                {t === 'proposal' ? ' · ' + rows.filter((r) => r.kind === t).length : ''}
              </button>
            ))}
            {current && (
              <>
                <hr />
                <button onClick={() => leave(() => edit(current))}>Editar projeto</button>
                <button onClick={() => leave(() => nav('project', ''))}>Todos os projetos</button>
              </>
            )}
          </nav>
          <section className="h-content">
            {error && (
              <p role="alert" className="h-error">
                {error}
              </p>
            )}
            {doc ? (
              <>
                <div className="h-row">
                  <button onClick={() => leave(() => edit(undefined))}>
                    <ArrowLeft /> Voltar
                  </button>
                  <strong>{singular[doc.kind]}</strong>
                  <small>
                    {doc.id ? 'v' + doc.revision + ' · ' + time(doc.updated) : 'Novo item'}{' '}
                    {doc.kind === 'page' ? saving : ''}
                  </small>
                </div>
                {inherited && (
                  <div className="h-info">
                    Herdado do Harness global.{' '}
                    <button
                      onClick={() => edit({ ...doc, project, base: doc.id, id: '', revision: 0 })}
                    >
                      Personalizar neste projeto
                    </button>{' '}
                    <button
                      onClick={() =>
                        void action(async () => {
                          await saved({
                            ...doc,
                            project,
                            base: doc.id,
                            id: '',
                            revision: 0,
                            disabled: true,
                          });
                          edit(undefined);
                        })
                      }
                    >
                      Desativar aqui
                    </button>
                  </div>
                )}
                {doc.kind === 'project' && !doc.id && chat && (
                  <label className="h-check">
                    <input
                      type="checkbox"
                      checked={link}
                      onChange={(a) => bind(a.target.checked)}
                    />
                    Vincular “{chat.title}” com o histórico e as imagens
                  </label>
                )}
                {doc.kind === 'asset' && doc.id && (
                  <label className="h-action">
                    Enviar nova versão
                    <input
                      type="file"
                      hidden
                      onChange={(ev) => {
                        const f = ev.target.files?.[0];
                        if (f) void action(() => importAssets([f], doc));
                      }}
                    />
                  </label>
                )}
                {doc.media && (
                  <div className="h-preview">
                    <Preview row={doc} state={state} />
                    <button onClick={() => void command({ type: 'media.save', id: doc.media })}>
                      Exportar original
                    </button>
                  </div>
                )}
                {doc.kind === 'page' && !doc.id && doc.origin && (
                  <select
                    value=""
                    onChange={(ev) => {
                      const old = rows.find((r) => r.id === ev.target.value);
                      if (old)
                        edit({
                          ...old,
                          body: old.body + '\n\n' + doc.body,
                          localOnly: old.localOnly || doc.localOnly,
                        });
                    }}
                  >
                    <option value="">Criar nova página ou acrescentar em…</option>
                    {rows
                      .filter((r) => r.kind === 'page')
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                        </option>
                      ))}
                  </select>
                )}
                <fieldset disabled={busy || inherited}>
                  <Fields value={doc} set={update} state={state} rows={rows} />
                </fieldset>
                {doc.extra?.links?.map((id: string) => {
                  const target = rows.find((r) => r.id === id);
                  return target ? (
                    <button key={id} onClick={() => leave(() => edit(target))}>
                      ↗ {target.title}
                    </button>
                  ) : (
                    <small key={id}>Referência indisponível</small>
                  );
                })}
                {doc.origin && chats.some((c) => c.id === doc.origin) && (
                  <button onClick={() => leave(() => select(doc.origin))}>
                    Abrir conversa de origem
                  </button>
                )}
                {doc.kind === 'skill' && (
                  <small>
                    Instruções em texto. Confira a licença, dependências e permissões. Scripts
                    anexos não são executados pela importação.
                  </small>
                )}
                <div className="h-row h-save">
                  {!inherited && (
                    <button
                      className="h-primary"
                      disabled={busy || saving === 'Salvando…'}
                      onClick={() => void action(() => commit(doc))}
                    >
                      Salvar
                    </button>
                  )}
                  {doc.id && !inherited && (
                    <>
                      <button
                        onClick={() =>
                          void action(() => commit({ ...doc, disabled: !doc.disabled }))
                        }
                      >
                        {doc.disabled
                          ? 'Ativar'
                          : doc.kind === 'project'
                            ? 'Arquivar'
                            : 'Desativar'}
                      </button>
                      {!['settings', 'project'].includes(doc.kind) && (
                        <button
                          onClick={() =>
                            edit({
                              ...doc,
                              title: doc.title + ' (cópia)',
                              id: '',
                              revision: 0,
                              base: '',
                            })
                          }
                        >
                          Duplicar
                        </button>
                      )}
                      {doc.project &&
                        ['skill', 'agent', 'instruction', 'memory', 'team'].includes(doc.kind) && (
                          <button
                            onClick={() =>
                              nav(doc.kind, '', {
                                ...doc,
                                id: '',
                                project: '',
                                base: '',
                                parent: '',
                                revision: 0,
                                origin: '',
                                extra: {},
                                localOnly: true,
                              })
                            }
                          >
                            Revisar para promover ao global
                          </button>
                        )}
                      <button className="h-danger" onClick={() => void action(() => forget(doc))}>
                        {doc.base ? 'Voltar ao padrão global' : 'Excluir definitivamente'}
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : selectedTask ? (
              <Task
                task={selectedTask}
                state={state}
                select={select}
                command={command}
                back={() => task('')}
              />
            ) : (
              <>
                <div className="h-row">
                  <h2>{labels[tab]}</h2>
                  {tab === 'conversations' ? (
                    <button className="h-primary" onClick={() => void action(start)}>
                      <Plus /> Nova conversa
                    </button>
                  ) : tab === 'asset' ? (
                    <>
                      <button onClick={() => add('folder')}>
                        <FolderPlus /> Subpasta
                      </button>
                      <button onClick={() => add('asset')}>Referência</button>
                      <label className="h-action">
                        Importar pasta
                        <input
                          ref={(el) => el?.setAttribute('webkitdirectory', '')}
                          type="file"
                          multiple
                          hidden
                          onChange={(a) => {
                            const files = Array.from(a.target.files ?? []);
                            a.target.value = '';
                            if (
                              files.length &&
                              window.confirm(
                                'Copiar ' +
                                  files.length +
                                  ' arquivos para a biblioteca local? Nenhum arquivo externo será modificado.',
                              )
                            )
                              void action(() => importAssets(files));
                          }}
                        />
                      </label>
                      <label className="h-action">
                        Importar
                        <input
                          type="file"
                          multiple
                          hidden
                          onChange={(a) => {
                            const files = Array.from(a.target.files ?? []);
                            a.target.value = '';
                            void action(() => importAssets(files));
                          }}
                        />
                      </label>
                    </>
                  ) : (
                    !['context', 'history', 'task', 'proposal'].includes(tab) &&
                    (!shown.length || tab !== 'settings') && (
                      <button className="h-primary" onClick={() => add(tab as EntryKind)}>
                        <Plus />
                        {singular[tab as EntryKind]}
                      </button>
                    )
                  )}
                  {tab === 'skill' && (
                    <label className="h-action">
                      Importar SKILL.md
                      <input
                        hidden
                        type="file"
                        accept=".md"
                        onChange={(a) => {
                          const f = a.target.files?.[0];
                          if (f) void action(() => importSkill(f));
                        }}
                      />
                    </label>
                  )}
                </div>
                {tab !== 'context' && (
                  <div className="h-row">
                    <Search />
                    <input
                      placeholder="Buscar neste espaço"
                      value={query}
                      onChange={(a) => search(a.target.value)}
                    />
                    {tab === 'asset' && (
                      <>
                        <select value={filter} onChange={(a) => filterBy(a.target.value)}>
                          <option value="">Pasta atual</option>
                          <option value="all">Todos os assets</option>
                          <option value="image">Imagens</option>
                          <option value="audio">Áudios</option>
                          <option value="file">Outros arquivos</option>
                        </select>
                        <button onClick={() => layout(!list)}>{list ? 'Galeria' : 'Lista'}</button>
                      </>
                    )}
                  </div>
                )}
                {['asset', 'page'].includes(tab) && (
                  <div className="h-row">
                    <button onClick={() => folder('')}>Raiz</button>
                    {path.map((e) => (
                      <button key={e.id} onClick={() => folder(e.id)}>
                        › {e.title}
                      </button>
                    ))}
                  </div>
                )}

                {tab === 'conversations' ? (
                  <>
                    {loose.length > 0 && (
                      <select
                        aria-label="Vincular conversa"
                        value=""
                        onChange={(e) => {
                          const c = state.conversations.find((c) => c.id === e.target.value);
                          if (c) void action(() => linkChat(c, project));
                        }}
                      >
                        <option value="">Vincular conversa avulsa…</option>
                        {loose.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    )}
                    {listed
                      .filter((c) => c.title.toLowerCase().includes(q))
                      .map((c) => (
                        <div key={c.id} className="h-card">
                          <button onClick={() => select(c.id)}>
                            <MessageSquare />
                            {c.title}
                          </button>
                          <small>
                            {c.model} · {time(c.updatedAt)}
                          </small>
                          <button onClick={() => void action(() => linkChat(c, ''))}>
                            Desvincular
                          </button>
                        </div>
                      ))}
                    {!listed.length && (
                      <p>
                        Comece uma conversa ou vincule uma existente. As páginas e os assets ficam
                        no projeto.
                      </p>
                    )}
                  </>
                ) : tab === 'context' && active ? (
                  <>
                    <h3>{active.title}</h3>
                    {(['bypass', 'localOnly'] as const).map((k) => (
                      <label key={k} className="h-check">
                        <input
                          type="checkbox"
                          checked={!!active.workspace?.[k]}
                          onChange={() =>
                            void action(() => workspace(active, { [k]: !active.workspace?.[k] }))
                          }
                        />
                        {k === 'bypass'
                          ? 'Ignorar Harness e pausar aprendizado'
                          : 'Restringir esta conversa ao Ollama'}
                      </label>
                    ))}
                    {active.workspace?.agent && (
                      <button onClick={() => void action(() => workspace(active, { agent: '' }))}>
                        Remover agente da conversa
                      </button>
                    )}
                    <p>
                      Última resposta ·{' '}
                      {latest?.context?.semantic ? 'Busca híbrida' : 'Busca textual'}
                    </p>
                    {latest?.context?.localOnly && (
                      <small>
                        Conteúdo local. Este turno não será compartilhado em outra conta na nuvem.
                      </small>
                    )}
                    {latest?.context?.sources.map((id, i) => {
                      const e = rows.find((e) => e.id === id);
                      return e ? (
                        <button key={i} onClick={() => edit(e)}>
                          <BookOpen />
                          {e.title}
                        </button>
                      ) : (
                        <small key={i}>Fonte removida</small>
                      );
                    })}
                    {latest?.context?.skipped.map((id) => (
                      <small key={id}>
                        Omitido por privacidade ou espaço ·{' '}
                        {rows.find((e) => e.id === id)?.title ?? 'Item removido'}
                      </small>
                    ))}
                    <h3>Fixar no próximo turno</h3>
                    {rows
                      .filter(
                        (r) =>
                          ['skill', 'memory', 'page', 'instruction'].includes(r.kind) &&
                          !r.disabled,
                      )
                      .map((e) => (
                        <label key={e.id} className="h-check">
                          <input
                            type="checkbox"
                            checked={!!pinned(e.id)}
                            onChange={() => {
                              const pins = active.workspace?.pins ?? [];
                              void action(() =>
                                workspace(active, {
                                  pins: pins.includes(e.id)
                                    ? pins.filter((id) => id !== e.id)
                                    : [...pins, e.id],
                                }),
                              );
                            }}
                          />
                          {e.title}
                        </label>
                      ))}
                  </>
                ) : tab === 'history' ? (
                  <>
                    {!revisions.length && <p>Nenhuma versão salva neste espaço.</p>}
                    {automatic.length > 0 && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void action(async () => {
                            if (
                              !window.confirm(
                                'Desativar as memórias automáticas listadas? Você pode restaurá-las no histórico.\n\n' +
                                  automatic.map((e) => e.title).join('\n'),
                              )
                            )
                              return;
                            const r = await command({
                              type: 'harness.undoLearning',
                              project,
                              ids: automatic.map((e) => e.id),
                            });
                            if (!r.ok) throw Error(r.error);
                          })
                        }
                      >
                        Desfazer aprendizado automático ({automatic.length})
                      </button>
                    )}
                    {revisions.map((v) => {
                      const current = all.find((e) => e.id === v.id);
                      return (
                        <details className="h-card" key={v.id + ':' + v.revision}>
                          <summary>
                            {v.title} · v{v.revision} · {v.author} · {time(v.updated)}
                          </summary>
                          {v.media && (
                            <div className="h-preview">
                              <Preview row={v} state={state} />
                              <button
                                onClick={() => void command({ type: 'media.save', id: v.media })}
                              >
                                Exportar esta versão
                              </button>
                            </div>
                          )}
                          <div className="h-compare">
                            <pre>
                              {v.body || v.title}
                              {'\n' + JSON.stringify(v.extra, null, 2)}
                            </pre>
                            <pre>
                              {current?.body || current?.title}
                              {'\n' + JSON.stringify(current?.extra, null, 2)}
                            </pre>
                          </div>
                          {current && current.revision !== v.revision && (
                            <button
                              onClick={() =>
                                void action(async () => {
                                  if (
                                    window.confirm('Restaurar esta versão e preservar as demais?')
                                  )
                                    await saved({ ...v, revision: current.revision });
                                })
                              }
                            >
                              Restaurar como nova versão
                            </button>
                          )}
                        </details>
                      );
                    })}
                  </>
                ) : (
                  <>
                    {tab === 'team' && (
                      <>
                        <p>
                          Defina os papéis e contas. Cada etapa usa a fila e a cota do modelo
                          selecionado.
                        </p>
                        {!!shown.length && (
                          <label>
                            Objetivo da equipe
                            <textarea
                              value={objective}
                              onChange={(ev) => objectiveText(ev.target.value)}
                              rows={4}
                              placeholder="Descreva o trabalho e os resultados esperados…"
                            />
                          </label>
                        )}
                      </>
                    )}
                    {tab === 'skill' && (
                      <details className="h-card">
                        <summary>Procedimentos prontos para adaptar</summary>
                        {Object.keys(workflows).map((name) => (
                          <button
                            key={name}
                            onClick={() =>
                              edit({
                                ...fresh('skill', project, 'Revisão · ' + name),
                                body: workflows[name],
                                tags: name,
                              })
                            }
                          >
                            {name}
                          </button>
                        ))}
                      </details>
                    )}
                    {tab === 'proposal' && (
                      <p>Aceite, edite ou descarte o que foi sugerido no chat.</p>
                    )}
                    {!shown.length && (
                      <div className="h-empty">
                        <Layers />
                        <p>{q ? 'Nenhum resultado.' : 'Nenhum item por aqui ainda.'}</p>
                        {tab === 'settings' && (
                          <small>Crie preferências para configurar o aprendizado e o Ollama.</small>
                        )}
                      </div>
                    )}
                    <div className={tab === 'asset' && !list ? 'h-grid' : 'h-stack'}>
                      {shown.map((e) => (
                        <article
                          key={e.id}
                          className={'h-card' + (e.disabled ? ' inactive' : '')}
                          draggable={['page', 'asset', 'folder'].includes(e.kind)}
                          onDragStart={(ev) => ev.dataTransfer.setData('text/h-id', e.id)}
                          onDragOver={(ev) => ev.preventDefault()}
                          onDrop={(ev) => {
                            ev.preventDefault();
                            const dragged = rows.find(
                              (r) => r.id === ev.dataTransfer.getData('text/h-id'),
                            );
                            if (dragged && ['folder', 'page'].includes(e.kind))
                              void action(() => saved({ ...dragged, parent: e.id }));
                          }}
                        >
                          {e.kind === 'asset' && <Preview state={state} row={e} />}
                          <button
                            className="h-title"
                            onClick={() => (e.kind === 'folder' ? folder(e.id) : show(e))}
                          >
                            {e.kind === 'folder' || e.kind === 'project' ? (
                              <Folder />
                            ) : e.pinned ? (
                              <Pin />
                            ) : (
                              <FileText />
                            )}
                            {e.title}
                          </button>
                          <small>
                            {e.disabled
                              ? 'Desativado · '
                              : e.expires && e.expires < Date.now()
                                ? 'Expirou · '
                                : ''}
                            {e.base ? 'Personalizado' : e.project ? 'Do projeto' : 'Global'} · v
                            {e.revision} {e.localOnly ? '· Local' : ''} {e.tags}
                          </small>
                          {e.body && e.kind !== 'task' && <p>{e.body.slice(0, 150)}</p>}
                          <div className="h-row">
                            {e.kind === 'page' && (
                              <button onClick={() => folder(e.id)}>
                                Subpáginas ({rows.filter((a) => a.parent === e.id).length})
                              </button>
                            )}
                            {['project', 'folder'].includes(e.kind) && (
                              <button onClick={() => edit(e)}>Editar</button>
                            )}
                            {active &&
                              !e.disabled &&
                              (['skill', 'agent', 'page', 'memory'].includes(e.kind) ||
                                (e.kind === 'asset' &&
                                  state.media?.some(
                                    (m) => m.id === e.media && m.kind !== 'file',
                                  ))) && (
                                <button onClick={() => void action(() => use(e))}>
                                  {pinned(e.id) ? 'Desafixar' : 'Usar no chat atual'}
                                </button>
                              )}
                            {e.kind === 'proposal' && (
                              <>
                                <button
                                  onClick={() =>
                                    edit({
                                      ...fresh(e.extra?.suggested ?? 'memory', project, e.title),
                                      body: e.body,
                                      author: 'Revisado',
                                      origin: e.origin,
                                      extra: { proposal: e.id },
                                      localOnly: true,
                                    })
                                  }
                                >
                                  Revisar e aceitar
                                </button>
                                <button onClick={() => void action(() => forget(e, false))}>
                                  Recusar
                                </button>
                              </>
                            )}
                            {e.kind === 'tool' && !e.disabled && (
                              <ToolBox
                                entry={e}
                                state={state}
                                command={command}
                                project={project}
                              />
                            )}
                            {e.kind === 'team' && !e.disabled && (
                              <button
                                className="h-primary"
                                onClick={() => {
                                  const question = objective;
                                  if (!question.trim()) {
                                    alert('Preencha o objetivo da equipe.');
                                    return;
                                  }
                                  if (question?.trim())
                                    void action(async () => {
                                      const key = await runTeam(
                                        e,
                                        project,
                                        state,
                                        command,
                                        question,
                                      );
                                      task(key);
                                    });
                                }}
                              >
                                Executar equipe
                              </button>
                            )}
                          </div>
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </>
            )}
          </section>
        </div>
      </section>
    </div>
  );
}
