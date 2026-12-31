import { useState } from 'react';
import { Check, ChevronRight, Download, Search, UserRoundPlus } from 'lucide-react';
import { BrandIcon, BrandSelect } from './Brand';
import type { Account, Conversation, Selection } from '../shared/contracts';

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
  const [account, setAccount] = useState(
    accounts.find((a) => a.id === chat?.accountId && a.connected)?.id ?? '',
  );
  const connected = accounts.filter((a) => a.connected);
  const choices = connected
    .filter((a) => !account || a.id === account)
    .flatMap((a) => a.models.map((m) => ({ provider: a.provider, ...m })))
    .filter((m, i, all) => all.findIndex((n) => n.provider === m.provider && n.id === m.id) === i)
    .filter((m) =>
      [m.name, m.id, m.provider].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
    );
  return (
    <>
      {connected.length > 0 && (
        <>
          <label className="search">
            <Search />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar modelo ou provedor"
              aria-label="Buscar modelo ou provedor"
            />
          </label>
          <label className="route">
            Conta
            <BrandSelect
              value={account}
              pick={setAccount}
              options={[
                { value: '', label: 'Automática' },
                ...connected.map((a) => ({ value: a.id, label: a.name, provider: a.provider })),
              ]}
            />
          </label>
        </>
      )}
      <div className="choices">
        {choices.map((m) => (
          <button
            key={m.provider + m.id}
            onClick={() => pick({ provider: m.provider, model: m.id, accountId: account || null })}
          >
            <BrandIcon provider={m.provider} model={m.id} />
            <span>
              {m.name}
              <small>
                {
                  {
                    codex: 'Codex',
                    claude: 'Claude',
                    ollama: 'Ollama · Local',
                    comfyui: 'ComfyUI',
                  }[m.provider]
                }
                {m.id !== m.name ? ' · ' + m.id : ''}
              </small>
            </span>
            {m.provider === chat?.provider && m.id === chat.model ? <Check /> : <ChevronRight />}
          </button>
        ))}
        {!choices.length && (
          <p>
            {query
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
