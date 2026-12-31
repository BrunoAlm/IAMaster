import { useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Clapperboard, Play } from 'lucide-react';
import type { Command, Message, Reply } from '../shared/contracts';

const status = {
  ready: 'Preço conferido',
  generating: 'Gerando no Flow. Pode levar alguns minutos.',
  uncertain: 'Resultado incerto',
  stopped: 'Não gerado',
  missing: 'Arquivo não encontrado',
  completed: 'Vídeo pronto',
};

/** Vídeo preparado no Flow. O código do botão vale uma vez e é conferido no núcleo. */
export function GoogleFlowCard({
  message,
  current,
  disabled,
  command,
}: {
  message: Message;
  current: boolean;
  disabled: boolean;
  command(c: Command): Promise<Reply>;
}) {
  const card = message.googleFlow!;
  const [busy, setBusy] = useState(false);
  const credits = `${card.credits.toLocaleString('pt-BR')} ${card.credits === 1 ? 'crédito' : 'créditos'}`;
  async function act(c: Command) {
    setBusy(true);
    try {
      await command(c);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="flow-card" aria-label="Vídeo no Flow">
      <header>
        <Clapperboard />
        <strong>Google Flow</strong>
        <span role="status">{status[card.status]}</span>
      </header>
      <p>{card.scene}</p>
      <small>
        {[card.model, card.duration, card.resolution, credits].filter(Boolean).join(' · ')}
      </small>
      {card.note && <p role={card.status === 'uncertain' ? 'alert' : 'status'}>{card.note}</p>}
      {card.file && <Film id={message.id} path={card.file} />}
      {card.status === 'ready' &&
        (current ? (
          <>
            <button
              className="primary-button"
              disabled={busy || disabled}
              onClick={() =>
                void act({ type: 'googleFlow.generate', id: message.id, code: card.code ?? '' })
              }
            >
              Gerar por {credits}
            </button>
            <small>
              O Claude confere o valor na tela e clica em Aprovar uma vez. Ele pode errar: acompanhe
              no Chrome.
            </small>
          </>
        ) : (
          <small>Este preço é antigo. Peça o vídeo de novo para ver o valor atual.</small>
        ))}
      {card.status === 'missing' && (
        <button
          className="outline-button"
          disabled={busy}
          onClick={() => void act({ type: 'googleFlow.find', id: message.id })}
        >
          Procurar de novo
        </button>
      )}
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
      const type = path.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4';
      current.current = URL.createObjectURL(new Blob([data], { type }));
      setUrl(current.current);
    } catch (e) {
      setError(typeof e === 'string' ? e : 'Não foi possível abrir o vídeo.');
    }
  }
  return (
    <div className="flow-film">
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
