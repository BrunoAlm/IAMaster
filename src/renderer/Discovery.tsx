import { useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, ChevronRight, RefreshCw, Sparkles, Check } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { BrandIcon } from './Brand';
import { assess, gb, type Hardware } from '../shared/hardware';
import {
  goals,
  priorities,
  limits,
  limitLabel,
  mergeCatalog,
  rankModels,
  recommendedRam,
  type Entry,
  type Model,
  type Profile,
} from '../shared/discovery';
import {
  communityResults,
  communitySearch,
  mediaTypes,
  type HubModel,
  type Medium,
} from '../shared/community';
import base from '../shared/local-models.json';

const profileKey = 'local-profile-v1',
  cacheKey = 'local-library-v1';
function read(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Session only */
  }
}
function savedProfile(): Profile | null {
  const p = read(profileKey);
  return p && goals.includes(p.goal) && priorities.includes(p.priority) && limits.includes(p.limit)
    ? p
    : null;
}
type Cache = { popular: Entry[]; recent: Entry[]; time: number };
function cached(): Cache | null {
  const c = read(cacheKey);
  return c && Array.isArray(c.popular) && Array.isArray(c.recent) ? c : null;
}
export function useDiscovery(
  open: boolean,
  pc: Hardware | null,
  connected: boolean,
  installed: string[],
) {
  const [profile, save] = useState(savedProfile);
  const [data, update] = useState(cached);
  const [loading, load] = useState(false),
    [offline, fail] = useState(false);
  const [selected, select] = useState<Model>(base[0]);
  const [checking, check] = useState(false),
    [error, report] = useState('');
  async function refresh() {
    load(true);
    try {
      const [popular, recent] = await Promise.all(
        [false, true].map((recent) => invoke<Entry[]>('ollama_catalog', { recent })),
      );
      if (!popular?.length || !recent?.length) throw Error();
      const next = { popular, recent, time: Date.now() };
      write(cacheKey, next);
      update(next);
      fail(false);
    } catch {
      fail(true);
    } finally {
      load(false);
    }
  }
  useEffect(() => {
    if (open && (!data || Date.now() - data.time > 86400000)) void refresh();
  }, [open]);
  const models = mergeCatalog(base, data?.popular ?? [], data?.recent ?? []);
  const ranked = profile ? rankModels(models, profile, pc, connected, installed) : [];
  async function pick(m: Model) {
    report('');
    if (m.dynamic && !installed.includes(m.id)) {
      check(true);
      try {
        const mb = await invoke<number>('ollama_size', { model: m.id });
        if (!mb) throw Error();
        m = { ...m, mb, ram: recommendedRam(mb) };
        if (profile?.limit && mb > profile.limit)
          return report(
            'O download real de ' +
              gb(mb * 1e6) +
              ' ultrapassa seu limite. Escolha outro modelo ou edite o perfil.',
          );
      } catch {
        return report('Não foi possível confirmar esta versão no Ollama. Tente outra opção.');
      } finally {
        check(false);
      }
    }
    select(m);
    return true;
  }
  const description = profile
    ? [profile.goal, profile.priority, limitLabel(profile.limit)].join(' · ')
    : '';
  return {
    pc,
    connected,
    installed,
    profile,
    setProfile: (p: Profile | null) => {
      save(p);
      write(profileKey, p);
    },
    data,
    loading,
    offline,
    refresh,
    models,
    ranked,
    pick,
    checking,
    error,
    report,
    selected,
    description,
  };
}
export function Discovery({ d, done }: { d: ReturnType<typeof useDiscovery>; done: () => void }) {
  const [step, go] = useState(3);
  const [draft, set] = useState(d.profile ?? { goal: goals[0], priority: priorities[1], limit: 0 });
  const [query, search] = useState('');
  const [filter, toggle] = useState(false);
  const [medium, selectMedium] = useState<Medium>('Todos');
  const typed = communitySearch(query);
  const active = filter || typed.active;
  const [hub, setHub] = useState<HubModel[]>([]);
  const [hubStatus, setHubStatus] = useState('');
  const [revision, reload] = useState(0);
  useEffect(() => {
    if (!active) return;
    let current = true;
    const cached = read('community-v1');
    if (Array.isArray(cached?.models)) {
      setHub(cached.models);
      if (!revision && Date.now() - cached.time < 86400000) {
        setHubStatus('');
        return;
      }
    }
    setHubStatus('Atualizando…');
    invoke<HubModel[]>('community_models')
      .then((models) => {
        if (!models?.length) throw Error();
        write('community-v1', { models, time: Date.now() });
        if (current) {
          setHub(models);
          setHubStatus('');
        }
      })
      .catch(() => {
        if (current) setHubStatus('Lista salva');
      });
    return () => {
      current = false;
    };
  }, [active, revision]);
  const [sort, order] = useState<'matches' | 'popular' | 'recent'>(
    d.profile ? 'matches' : 'popular',
  );
  const questions = ['O que você quer fazer?', 'O que é mais importante?', 'Quanto quer baixar?'];
  const choices = [goals, priorities, limits.map(limitLabel)];
  const notes = [
    'O chat local gera texto, inclusive prompts para imagens e vídeos.',
    'Usamos o tamanho como estimativa de desempenho.',
    'O limite vale por modelo. O Ollama ocupa espaço adicional.',
  ];
  function answer(i: number) {
    const next = {
      ...draft,
      ...[{ goal: goals[i] }, { priority: priorities[i] }, { limit: limits[i] }][step],
    };
    set(next);
    if (step === 2) {
      d.setProfile(next);
      order('matches');
      search('');
    }
    go(step + 1);
  }
  const results = (
    sort === 'matches'
      ? d.ranked.map((r) => r.m)
      : d.models
          .filter((m) => !d.data || m[sort] !== undefined)
          .sort((a, b) => (a[sort] ?? 0) - (b[sort] ?? 0))
  ).filter((m) => (m.id + ' ' + m.use).toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <div className="discovery" inert={d.checking}>
      <div className="discover-bar">
        <button
          className="pc-link"
          onClick={() => {
            d.report('');
            step < 3 ? go(step ? step - 1 : 3) : done();
          }}
        >
          <ArrowLeft /> Voltar
        </button>
        {step < 3 ? (
          <small>{step + 1} de 3</small>
        ) : (
          <button
            className="pc-link"
            disabled={d.loading}
            onClick={() => {
              void d.refresh();
              if (active) reload((r) => r + 1);
            }}
          >
            <RefreshCw />
            {d.loading ? 'Atualizando…' : 'Atualizar catálogo'}
          </button>
        )}
      </div>
      {step < 3 ? (
        <>
          <progress value={step + 1} max={3} />
          <strong>{questions[step]}</strong>
          <small>{notes[step]}</small>
          {choices[step].map((label, i) => (
            <button key={label} className="discover-item" onClick={() => answer(i)}>
              {label}
              {d.profile &&
              label === [draft.goal, draft.priority, limitLabel(draft.limit)][step] ? (
                <Check />
              ) : (
                <ChevronRight />
              )}
            </button>
          ))}
        </>
      ) : (
        <>
          {!active && (
            <button
              className="discover-item profile-card"
              onClick={() => {
                go(0);
                d.report('');
              }}
            >
              <Sparkles />
              <span>
                {d.profile ? 'Editar perfil' : 'Encontrar meu modelo'}
                <small>
                  {d.description || 'Responda a três perguntas para receber sugestões.'}
                </small>
              </span>
              <ChevronRight />
            </button>
          )}
          <input
            type="search"
            aria-label="Pesquisar modelos"
            placeholder="Pesquisar por nome ou uso"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="discover-bar">
            {active ? (
              <strong>Comunidade</strong>
            ) : (
              <select
                aria-label="Ordenar modelos"
                value={sort}
                onChange={(e) => order(e.target.value as typeof sort)}
              >
                {d.profile && <option value="matches">Para você</option>}
                <option value="popular">{d.data ? 'Populares' : 'Catálogo local'}</option>
                {d.data && <option value="recent">Recentes</option>}
              </select>
            )}
            <button
              className="community-filter"
              aria-pressed={active}
              title="Modelos descritos pelos autores como sem censura ou com menos restrições"
              onClick={() => {
                toggle(!active);
                search(typed.rest);
                selectMedium('Todos');
                d.report('');
              }}
            >
              Sem censura {active && <Check />}
            </button>
          </div>
          {active ? (
            <>
              <div className="media-filter" role="group" aria-label="Tipo de conteúdo">
                {mediaTypes.map((type) => (
                  <button
                    key={type}
                    aria-pressed={medium === type}
                    onClick={() => {
                      selectMedium(type);
                      d.report('');
                    }}
                  >
                    {type}
                  </button>
                ))}
              </div>
              <small>
                {hubStatus && hubStatus + ' · '}Classificação dos autores. Imagem e áudio exigem
                ferramentas externas.
              </small>
            </>
          ) : (
            <>
              <div className="discover-bar">
                {d.profile && (
                  <button
                    className="pc-link"
                    onClick={() => {
                      d.setProfile(null);
                      order('popular');
                      d.report('');
                    }}
                  >
                    Apagar perfil
                  </button>
                )}
              </div>
              <small>
                {d.offline ? 'Sem conexão · ' : ''}
                {d.data
                  ? 'Ollama · ' + new Date(d.data.time).toLocaleDateString('pt-BR')
                  : 'Lista integrada'}{' '}
                · Tamanhos estimados
              </small>
            </>
          )}
          {d.error && <small role="alert">{d.error}</small>}
          {active ? (
            <CommunityList
              key={medium + query}
              rows={communityResults(d.models, hub, medium, typed.rest)}
              d={d}
              done={done}
            />
          ) : (
            <div className="discover-results" key={sort + query}>
              {!results.length && (
                <small>Nenhum resultado. Revise a busca ou os filtros do perfil.</small>
              )}
              {results.map((m) => {
                const ready = d.connected && d.installed.includes(m.id);
                const verdict = d.pc ? assess(d.pc, m, d.connected, ready) : null;
                return (
                  <button
                    className="discover-item"
                    key={m.id}
                    title={verdict?.reason || 'Ver requisitos e abrir o assistente'}
                    onClick={async () => {
                      if (await d.pick(m)) done();
                    }}
                  >
                    <BrandIcon provider="ollama" model={m.id} />
                    <span>
                      {m.id}
                      <small>
                        {m.use} · {ready ? 'Instalado' : gb(m.mb * 1e6)} · {m.ram} GB RAM
                      </small>
                      <small className={verdict?.title === 'Compatível' ? 'pc-ok' : ''}>
                        {verdict?.title ?? 'PC não verificado'}
                        {sort === 'matches' && d.ranked.find((r) => r.m.id === m.id)?.fit
                          ? ' · Uso indicado'
                          : ''}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function CommunityList({
  rows,
  d,
  done,
}: {
  rows: ReturnType<typeof communityResults>;
  d: ReturnType<typeof useDiscovery>;
  done: () => void;
}) {
  return (
    <div className="discover-results">
      {!rows.length && <small>Nenhum resultado. Tente outro nome ou tipo de conteúdo.</small>}
      {rows.map(({ id, kind, label, model }) => {
        const ready = d.connected && d.installed.includes(id);
        const verdict = model && d.pc ? assess(d.pc, model, d.connected, ready) : null;
        return (
          <button
            key={id}
            className="discover-item"
            title={
              model
                ? 'Ver requisitos e abrir o assistente'
                : 'Abrir a página do modelo no Hugging Face'
            }
            onClick={async () => {
              d.report('');
              if (model) {
                if (await d.pick(model)) done();
                return;
              }
              try {
                await invoke('open_model_page', { id });
              } catch {
                d.report('Não foi possível abrir a página do modelo.');
              }
            }}
          >
            {model && <BrandIcon provider="ollama" model={id} />}
            <span>
              <small>
                {kind} · {label}
              </small>
              {id}
              <small>
                {model
                  ? (ready
                      ? 'Instalado'
                      : '≈ ' + gb(model.mb * 1e6) + ' · ' + model.ram + ' GB RAM') +
                    (verdict ? ' · ' + verdict.title : '')
                  : 'Abrir no Hugging Face'}
              </small>
            </span>
            {model ? <ChevronRight /> : <ExternalLink />}
          </button>
        );
      })}
    </div>
  );
}
