import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Play } from 'lucide-react';
import type { Command, Message, Reply, VideoSpace } from '../shared/contracts';
import type { Brand } from '../shared/brand';
import models from '../shared/video-models.json';
import { BrandIcon, BrandSelect } from './Brand';

const status: Record<string, string> = {
  pricing: 'Consultando o preço…',
  sending: 'Enviando o pedido…',
  generating: 'Gerando no Higgsfield. Pode levar alguns minutos.',
  checking: 'Procurando o pedido na sua conta…',
  completed: 'Vídeo pronto',
};
const credits = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'crédito' : 'créditos'}`;
const spaceLabel = (s: VideoSpace) =>
  [
    s.name ?? `Espaço privado (final ${s.id.slice(-4)})`,
    s.plan && `plano ${s.plan === 'free' ? 'gratuito' : s.plan}`,
    s.credits != null && credits(s.credits),
    s.selected && 'selecionado no Higgsfield',
  ]
    .filter(Boolean)
    .join(' · ');

/** Pedido de vídeo no Higgsfield. O preço e o envio são conferidos no núcleo, não aqui. */
export function VideoCard({
  message,
  command,
}: {
  message: Message;
  command(c: Command): Promise<Reply>;
}) {
  const card = message.video!;
  const id = message.id;
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState('');
  const model = models.find((m) => m.id === card.model) ?? models[0];
  const open = ['ready', 'pricing', 'failed', 'missing'].includes(card.status);
  const spaces = card.spaces ?? [];
  const space = spaces.find((s) => s.id === card.space);
  async function act(c: Command) {
    setBusy(true);
    try {
      await command(c);
    } finally {
      setBusy(false);
    }
  }
  const price = (next = card.model, options = card.options, pays?: string) =>
    act({ type: 'video.price', id, model: next, options, space: pays });
  async function signIn() {
    setBusy(true);
    setLogin('Conclua o login no navegador que abriu.');
    try {
      await invoke('higgsfield_login');
      setLogin('');
      await price();
    } catch (e) {
      setLogin(typeof e === 'string' ? e : 'O login não foi concluído. Tente de novo.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="video-card" aria-label="Vídeo no Higgsfield">
      <header>
        <BrandIcon brand="higgsfield" />
        <strong>Higgsfield</strong>
        {status[card.status] && <span role="status">{status[card.status]}</span>}
      </header>
      <p>{card.prompt}</p>
      {open && (spaces.length > 1 || (spaces.length === 1 && !space)) ? (
        <div className="video-options">
          <label>
            Espaço que paga
            <select
              value={space?.id ?? ''}
              disabled={busy}
              onChange={(e) => void price(card.model, card.options, e.target.value)}
            >
              {!space && (
                <option value="" disabled>
                  Escolha o espaço
                </option>
              )}
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {spaceLabel(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        space && <small>Espaço que paga: {spaceLabel(space)}</small>
      )}
      {open ? (
        <div className="video-options">
          <label>
            Modelo
            <BrandSelect
              value={card.model}
              disabled={busy}
              pick={(next) => void price(next, {})}
              options={models.map((m) => ({ value: m.id, label: m.name, brand: m.brand as Brand }))}
            />
          </label>
          {model.options.map((o) => (
            <label key={o.flag}>
              {o.label}
              <select
                value={card.options[o.flag] ?? o.values[0][0]}
                disabled={busy}
                onChange={(e) =>
                  void price(card.model, { ...card.options, [o.flag]: e.target.value })
                }
              >
                {o.values.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <small className="video-choice">
          <BrandIcon brand={model.brand as Brand} />
          {[
            model.name,
            ...model.options.map(
              (o) => o.values.find(([value]) => value === card.options[o.flag])?.[1],
            ),
          ].join(' · ')}
        </small>
      )}
      {card.status === 'uncertain' && (
        <p role="alert">
          <strong>Não sei se foi cobrado.</strong> A resposta do Higgsfield se perdeu. Confira na
          sua conta antes de gerar de novo. A consulta não gasta créditos.
        </p>
      )}
      {card.status === 'missing' && (
        <p role="status">
          Este pedido não aparece entre os mais recentes da sua conta. Confira também o saldo no
          site antes de gerar de novo.
        </p>
      )}
      {card.error && (
        <p className="video-error" role="alert">
          {card.error}
        </p>
      )}
      {card.needs === 'install' && (
        <p>
          Para instalar, use no terminal: <code>npm install -g @higgsfield/cli</code>. Gerar vídeos
          exige um plano pago do Higgsfield.
        </p>
      )}
      {card.note && <p role="status">{card.note}</p>}
      {login && <p role="status">{login}</p>}
      {card.file && <Film id={id} path={card.file} />}
      <footer>
        {card.status === 'ready' && card.cost != null && space && (
          <button
            className="primary-button"
            disabled={busy}
            onClick={() =>
              void act({ type: 'video.generate', id, cost: card.cost!, space: space.id })
            }
          >
            Gerar por {credits(card.cost)}
          </button>
        )}
        {open && card.needs === 'login' && (
          <button className="primary-button" disabled={busy} onClick={() => void signIn()}>
            Entrar no Higgsfield
          </button>
        )}
        {open &&
          card.status !== 'pricing' &&
          card.needs !== 'space' &&
          (card.cost == null || !space) && (
            <button className="outline-button" disabled={busy} onClick={() => void price()}>
              Consultar o preço
            </button>
          )}
        {(card.status === 'uncertain' || (card.status === 'generating' && card.error)) && (
          <button
            className="outline-button"
            disabled={busy}
            onClick={() => void act({ type: 'video.check', id })}
          >
            {card.status === 'uncertain' ? 'Conferir na minha conta' : 'Conferir agora'}
          </button>
        )}
      </footer>
    </section>
  );
}

/** Lê o arquivo só quando a pessoa pede para tocar. */
function Film({ id, path }: { id: string; path: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const current = useRef('');
  useEffect(() => () => URL.revokeObjectURL(current.current), []);
  async function play() {
    setError('');
    try {
      const data = await invoke<ArrayBuffer>('video_read', { id });
      const type = path.endsWith('.webm') ? 'video/webm' : 'video/mp4';
      current.current = URL.createObjectURL(new Blob([data], { type }));
      setUrl(current.current);
    } catch (e) {
      setError(typeof e === 'string' ? e : 'Não foi possível abrir o vídeo.');
    }
  }
  return (
    <div className="video-film">
      {url ? (
        <video src={url} controls autoPlay />
      ) : (
        <button className="outline-button" onClick={() => void play()}>
          <Play /> Assistir aqui
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      <small>Salvo em {path}</small>
    </div>
  );
}
