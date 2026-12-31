import { useState } from 'react';
import { BrandIcon, BrandSelect } from './Brand';
import type { Account, Conversation, Relay, State } from '../shared/contracts';

export function resolvedRelay(chat: Conversation, state: State): Relay | null {
  if (chat.workspace?.fixed) return null;
  if (chat.relay) return chat.relay;
  if (chat.workspace?.bypass) return null;
  const { project = '', agent = '' } = chat.workspace ?? {};
  const entries = state.entries ?? [];
  const role =
    agent &&
    (entries.find((e) => e.base === agent && e.project === project) ??
      entries.find((e) => e.id === agent));
  if (role && !role.disabled && role.extra && 'relay' in role.extra) return role.extra.relay;
  for (const scope of [project, '']) {
    const s = entries.find((e) => e.kind === 'settings' && e.project === scope && !e.disabled);
    if (s?.extra && 'relay' in s.extra) return s.extra.relay;
  }
  return null;
}

export function RelaySettings({
  chat,
  accounts,
  save,
}: {
  chat: Pick<Conversation, 'relay'>;
  accounts: Account[];
  save: (relay: Relay | null) => void;
}) {
  const [targets, setTargets] = useState(chat.relay?.targets ?? []);
  const [margin, setMargin] = useState(chat.relay?.margin ?? 1);
  const [transcripts, setTranscripts] = useState(chat.relay?.transcripts ?? false);
  const [images, setImages] = useState(chat.relay?.images ?? false);
  const choices = accounts
    .filter((a) => a.connected && !a.paused && !targets.some((t) => t.accountId === a.id))
    .flatMap((a) => a.models.map((m) => ({ accountId: a.id, model: m.id, identity: a.identity })));
  const providerOf = (t: Relay['targets'][number]) =>
    accounts.find((a) => a.id === t.accountId)?.provider;
  function label(t: Relay['targets'][number]) {
    const a = accounts.find((a) => a.id === t.accountId);
    return [a?.name ?? 'Conta ausente', t.identity, t.model].filter(Boolean).join(' · ');
  }
  return (
    <>
      <p>
        Quando a cota atingir a margem, o próximo modelo disponível assume o pedido e recebe a
        resposta parcial. A troca vale também para as próximas mensagens.
      </p>
      <label>
        Margem de cota restante ({margin}%)
        <input
          type="range"
          min="1"
          max="25"
          value={margin}
          onChange={(e) => setMargin(Number(e.target.value))}
        />
      </label>
      {targets.map((t, i) => (
        <div className="relay-row" key={t.accountId}>
          {i + 1}.{providerOf(t) && <BrandIcon provider={providerOf(t)!} model={t.model} />}
          <span>{label(t)}</span>
          <button
            disabled={!i}
            onClick={() => {
              const copy = [...targets];
              [copy[i - 1], copy[i]] = [t, copy[i - 1]];
              setTargets(copy);
            }}
          >
            Subir
          </button>
          <button onClick={() => setTargets(targets.filter((v) => v !== t))}>Remover</button>
        </div>
      ))}
      <label>
        Ordem das reservas
        <BrandSelect
          value=""
          disabled={targets.length >= 8 || !choices.length}
          pick={(value) => setTargets([...targets, choices[Number(value)]])}
          options={[
            {
              value: '',
              label: choices.length ? 'Adicionar conta e modelo' : 'Sem outras contas disponíveis',
              disabled: true,
            },
            ...choices.map((t, i) => ({
              value: String(i),
              label: label(t),
              provider: providerOf(t),
              model: t.model,
            })),
          ]}
        />
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={transcripts}
          onChange={(e) => setTranscripts(e.target.checked)}
        />
        Permitir transcrições de voz. O áudio fica neste computador.
      </label>
      <label className="checkbox-label">
        <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} />
        Permitir imagens do chat em modelos com visão.
      </label>
      <p>
        Se houver anexos sem autorização no histórico, a troca fica suspensa. A geração de imagens
        não muda de conta automaticamente. O percentual depende do provedor. Com cota disponível, a
        conta de origem pode fazer uma chamada extra para resumir o progresso antes da troca.
      </p>
      <p>
        Ao autorizar, você permite enviar o histórico desta conversa, os pedidos futuros e o
        contexto do computador às reservas acima, inclusive na nuvem. Cada uso consome a cota da
        conta escolhida.
      </p>
      <button
        className="primary-button"
        disabled={!targets.length}
        onClick={() => save({ margin, targets, transcripts, images })}
      >
        Autorizar troca automática
      </button>
      {chat.relay && <button onClick={() => save(null)}>Desativar troca automática</button>}
    </>
  );
}
