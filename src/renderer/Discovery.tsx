import { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, RefreshCw, Sparkles, Check } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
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
          <button className="pc-link" disabled={d.loading} onClick={d.refresh}>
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
              <small>{d.description || 'Responda a três perguntas para receber sugestões.'}</small>
            </span>
            <ChevronRight />
          </button>
          <input
            type="search"
            aria-label="Pesquisar modelos"
            placeholder="Pesquisar por nome ou uso"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="discover-bar">
            <select
              aria-label="Ordenar modelos"
              value={sort}
              onChange={(e) => order(e.target.value as typeof sort)}
            >
              {d.profile && <option value="matches">Para você</option>}
              <option value="popular">{d.data ? 'Populares' : 'Catálogo local'}</option>
              {d.data && <option value="recent">Recentes</option>}
            </select>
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
          {d.error && <small role="alert">{d.error}</small>}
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
        </>
      )}
    </div>
  );
}
