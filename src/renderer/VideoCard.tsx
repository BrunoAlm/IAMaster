import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Play } from 'lucide-react';
import type { Command, Message, Reply } from '../shared/contracts';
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
  async function act(c: Command) {
    setBusy(true);
    try {
      await command(c);
    } finally {
      setBusy(false);
    }
  }
  const price = (next = card.model, options = card.options) =>
    act({ type: 'video.price', id, model: next, options });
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
        {card.status === 'ready' && card.cost != null && (
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => void act({ type: 'video.generate', id, cost: card.cost! })}
          >
            Gerar por {credits(card.cost)}
          </button>
        )}
        {open && card.needs === 'login' && (
          <button className="primary-button" disabled={busy} onClick={() => void signIn()}>
            Entrar no Higgsfield
          </button>
        )}
        {open && card.status !== 'pricing' && card.cost == null && (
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
