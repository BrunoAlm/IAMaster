import { useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Shuffle,
  UserRoundPlus,
} from 'lucide-react';
import { BrandIcon } from './Brand';
import type { Account, Conversation, Selection } from '../shared/contracts';

const providers = {
  codex: 'Codex',
  claude: 'Claude',
  ollama: 'Ollama · Local',
  comfyui: 'ComfyUI',
};

export function Mark() {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" fill="none" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="10" fill="#6752dc" />
      <path
        d="M7 16h3l3-8 6 16 3-8h3"
        stroke="white"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Ribbon() {
  return (
    <svg className="ribbon" viewBox="0 0 440 120" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="flow">
          <stop stopColor="#418afa" stopOpacity="0" />
          <stop offset=".24" stopColor="#508bfc" />
          <stop offset=".5" stopColor="#7954ee" />
          <stop offset=".75" stopColor="#ca66ec" />
          <stop offset="1" stopColor="#ff92bf" stopOpacity="0" />
        </linearGradient>
      </defs>
      {Array.from({ length: 30 }, (_, i) => {
        const t = i / 29;
        return (
          <path
            key={i}
            d={`M0 ${70 + 10 * t} C90 ${114 - 96 * t} 112 ${4 + 158 * t} 191 ${51 + 27 * t} C260 ${-30 + 165 * t} 270 ${150 - 160 * t} 335 ${58 + 15 * t} S415 55 440 60`}
            stroke="url(#flow)"
            strokeWidth=".95"
            opacity={0.85 - 0.28 * Math.sin(t * 3.14)}
          />
        );
      })}
    </svg>
  );
}

export function ModelPicker({
  accounts,
  chat,
  pick,
  manage,
  local,
}: {
  accounts: Account[];
  chat?: Conversation;
  pick: (value: Selection) => void;
  manage: () => void;
  local: () => void;
}) {
  const [query, setQuery] = useState('');
  /** null: escolhendo a conta. Vazio: conta automática. */
  const [account, setAccount] = useState<string | null>(null);
  const connected = accounts.filter((a) => a.connected);
  const open = connected.find((a) => a.id === account);
  const search = query.trim().toLowerCase();
  // Na lista de contas, a busca encontra modelos de todas elas.
  const choices = (open ? [open] : connected)
    .flatMap((a) =>
      a.models.map((m) => ({
        ...m,
        provider: a.provider,
        accountId: account === '' ? null : a.id,
        owner: account === '' ? providers[a.provider] : a.name,
      })),
    )
    .filter(
      (m, i, all) =>
        account !== '' || all.findIndex((n) => n.provider === m.provider && n.id === m.id) === i,
    )
    .filter((m) => [m.name, m.id, m.owner, m.provider].join(' ').toLowerCase().includes(search));
  const choose = (id: string | null) => {
    setAccount(id);
    setQuery('');
  };
  const current = (id: string | null) => !!chat?.model && chat.accountId === id;
  return (
    <>
      {connected.length > 0 && (
        <label className="search">
          <Search />
          <input
            key={account}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar modelo"
            aria-label="Buscar modelo"
          />
        </label>
      )}
      {account !== null && (
        <button className="picker-back" onClick={() => choose(null)}>
          <ChevronLeft />
          {open && <BrandIcon provider={open.provider} />}
          {open?.name ?? 'Conta automática'}
          <small>Trocar conta</small>
        </button>
      )}
      <div className="choices">
        {account === null && !search ? (
          <>
            {connected.map((a) => (
              <button key={a.id} onClick={() => choose(a.id)}>
                <BrandIcon provider={a.provider} />
                <span>
                  {a.name}
                  <small>
                    {[
                      providers[a.provider],
                      `${a.models.length} ${a.models.length === 1 ? 'modelo' : 'modelos'}`,
                      current(a.id) && chat?.model,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {current(a.id) ? <Check /> : <ChevronRight />}
              </button>
            ))}
            {connected.length > 1 && (
              <button onClick={() => choose('')}>
                <Shuffle />
                <span>
                  Automática
                  <small>O IAMaster escolhe a conta do modelo</small>
                </span>
                {current(null) ? <Check /> : <ChevronRight />}
              </button>
            )}
          </>
        ) : (
          choices.map((m) => (
            <button
              key={`${m.accountId ?? m.provider} ${m.id}`}
              onClick={() => pick({ provider: m.provider, model: m.id, accountId: m.accountId })}
            >
              <BrandIcon provider={m.provider} model={m.id} />
              <span>
                {m.name}
                <small>
                  {[!open && m.owner, m.id !== m.name && m.id].filter(Boolean).join(' · ')}
                </small>
              </span>
              {m.provider === chat?.provider && m.id === chat.model && current(m.accountId) && (
                <Check />
              )}
            </button>
          ))
        )}
        {(connected.length ? (account !== null || search) && !choices.length : true) && (
          <p>
            {connected.length
              ? 'Nenhum modelo encontrado.'
              : 'Conecte uma conta ou instale um modelo local para começar.'}
          </p>
        )}
      </div>
      <div className="picker-links">
        <button onClick={manage}>
          <UserRoundPlus />
          Contas
        </button>
        <button onClick={local}>
          <Download />
          Modelos locais
        </button>
      </div>
    </>
  );
}
