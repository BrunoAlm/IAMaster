import {Mic,Paperclip,Volume2,RefreshCw} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { Conversation, MediaAsset, MediaCommand, Message, Reply, Run, State } from '../shared/contracts';
import { importMedia, mediaCommand, readMedia } from './desktop';
import { startCapture, type Capture } from './recorder';
import './media.css';

type Actions = { state: State; apply(reply: Reply): void; notice(text: string): void };
type Preferences = { device: string; voice: string; speed: number; volume: number; silenceMs: number; voiceMode: 'auto' | 'push' };
/** Local pt-BR voices; Faber comes with the base voice component, the others are optional downloads. */
export const VOICES = [
  { id: 'faber-pt-BR', component: 'tts', label: 'Faber · qualidade média' },
  { id: 'jeff-pt-BR', component: 'voice-jeff', label: 'Jeff · qualidade média' },
  { id: 'cadu-pt-BR', component: 'voice-cadu', label: 'Cadu · qualidade média' },
  { id: 'miro-pt-BR', component: 'voice-miro', label: 'Miro · qualidade alta' },
  { id: 'dii-pt-BR', component: 'voice-dii', label: 'Dii · qualidade alta' },
  { id: 'edresson-pt-BR', component: 'voice-edresson', label: 'Edresson · qualidade baixa' },
];
const defaults: Preferences = { device: '', voice: 'faber-pt-BR', speed: 1, volume: 0.8, silenceMs: 1000, voiceMode: 'auto' };
export function preferences(): Preferences {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem('iamaster.voice') ?? '{}') }; } catch { return defaults; }
}
let playing: HTMLAudioElement | null = null;
export function stopPlayback() { if (playing) { playing.pause(); playing.currentTime = 0; playing = null; } }
export function claimPlayback(audio: HTMLAudioElement) {
  if (playing && playing !== audio) playing.pause(); playing = audio; audio.volume = preferences().volume;
}
async function act(command: MediaCommand, actions: Pick<Actions, 'apply' | 'notice'>) {
  const reply = await mediaCommand(command); actions.apply(reply); if (!reply.ok) actions.notice(reply.error); return reply;
}
function useAssetURL(asset: MediaAsset | undefined, thumbnail = false) {
  const [url, setURL] = useState(''); const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false; let current = ''; setURL(''); setError('');
    if (asset) void readMedia(asset.id, asset.mime, thumbnail).then((blob) => { if (disposed) return; current = URL.createObjectURL(blob); setURL(current); }).catch(() => { if (!disposed) setError('Mídia ausente. O texto foi preservado.'); });
    return () => { disposed = true; if (current) URL.revokeObjectURL(current); };
  }, [asset?.id, thumbnail]);
  return { url, error };
}
export async function importImages(files: File[], chat: Conversation | undefined, actions: Pick<Actions, 'apply' | 'notice'>) {
  if (!chat) { actions.notice('Crie uma conversa para anexar imagens.'); return; }
  if (files.length > 4) { actions.notice('Anexe no máximo quatro imagens por mensagem.'); return; }
  for (const file of files) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { actions.notice('Use PNG, JPEG ou WebP estático, até 12 MiB por arquivo.'); continue; }
    const reply = await importMedia(chat.id, file, 'image', file.name || 'Imagem colada'); actions.apply(reply); if (!reply.ok) actions.notice(reply.error);
  }
}
function ImageViewer({ asset, close, actions }: { asset: MediaAsset; close(): void; actions: Actions }) {
  const { url, error } = useAssetURL(asset); const [zoom, setZoom] = useState(1);
  return <div className="media-viewer" role="dialog" aria-modal="true" aria-label="Imagem ampliada" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
    <div className="viewer-tools">
      <span>{asset.width} × {asset.height}</span>
      <button autoFocus onClick={() => setZoom((n) => Math.max(0.25, n - 0.25))} aria-label="Diminuir zoom">−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button onClick={() => setZoom((n) => Math.min(4, n + 0.25))} aria-label="Aumentar zoom">＋</button>
      <button onClick={() => void act({ type: 'media.copy', id: asset.id }, actions)}>Copiar</button>
      <button onClick={() => void act({ type: 'media.save', id: asset.id }, actions)}>Salvar como</button>
      <button onClick={close} aria-label="Fechar imagem">×</button>
    </div>
    <div className="viewer-scroll">{error || (url && <img src={url} alt={asset.name || 'Imagem'} style={{ width: `${zoom * 100}%`, maxWidth: 'none' }} />)}</div>
  </div>;
}
export function MediaItem({ asset, actions, reuseIn }: { asset: MediaAsset; actions: Actions; reuseIn?: string }) {
  const { url, error } = useAssetURL(asset, asset.kind === 'image'); const [expanded, setExpanded] = useState(false);
  return <figure className={`media-item ${asset.kind}`}>
    {error ? <figcaption role="status">{error}</figcaption> : asset.kind === 'image'
      ? <button className="image-preview" onClick={() => setExpanded(true)} disabled={!url} aria-label="Ampliar imagem">{url && <img src={url} alt={asset.name || 'Imagem anexada'} />}</button>
      : <><audio controls preload="metadata" src={url || undefined} onPlay={(e) => claimPlayback(e.currentTarget)} /><figcaption>Áudio local · {Math.round((asset.durationMs ?? 0) / 1000)} s. O provedor recebe somente a transcrição revisada.</figcaption></>}
    <div className="media-actions">
      <button onClick={() => void act({ type: 'media.save', id: asset.id }, actions)}>Salvar</button>
      {asset.kind === 'image' && <button onClick={() => void act({ type: 'media.copy', id: asset.id }, actions)}>Copiar</button>}
      {reuseIn && asset.kind === 'image' && <button onClick={() => void act({ type: 'media.attach', id: reuseIn, mediaId: asset.id }, actions)}>Usar novamente</button>}
    </div>
    {expanded && <ImageViewer asset={asset} close={() => setExpanded(false)} actions={actions} />}
  </figure>;
}
export function MessageMedia({ message, actions, reuseIn }: { message: Message; actions: Actions; reuseIn?: string }) {
  return <div className="message-media">{(message.mediaIds ?? []).map((id) => {
    const asset = actions.state.media?.find((a) => a.id === id);
    return asset ? <MediaItem key={id} asset={asset} actions={actions} reuseIn={reuseIn} /> : <p key={id} role="status">Mídia não encontrada; o texto foi preservado.</p>;
  })}</div>;
}

export function MediaComposer({ chat, actions, onCaptureChange, micDisabled = false }: { chat: Conversation | undefined; actions: Actions; onCaptureChange(active: boolean): void; micDisabled?: boolean }) {
  const file = useRef<HTMLInputElement>(null); const recording = useRef<Capture | null>(null);
  const current = useRef(0); const mounted = useRef(true);
  const [phase, setPhase] = useState<'idle' | 'requesting' | 'recording' | 'saving'>('idle');
  const [seconds, setSeconds] = useState(0); const [level, setLevel] = useState(0);
  const [unsaved, setUnsaved] = useState<{ conversationId: string; blob: Blob } | null>(null);
  const actionRef = useRef(actions); actionRef.current = actions;
  const chatRef = useRef(chat?.id); chatRef.current = chat?.id;
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const captureCallback = useRef(onCaptureChange); captureCallback.current = onCaptureChange;
  async function preserve(conversationId: string, blob: Blob) {
    if (mounted.current && chatRef.current === conversationId && !recording.current) setPhase('saving');
    const reply = await importMedia(conversationId, blob, 'audio', 'Mensagem de voz.wav');
    actionRef.current.apply(reply);
    if (reply.ok && reply.createdId) {
      if (mounted.current) setUnsaved(null);
      await act({ type: 'media.transcribe', id: reply.createdId, conversationId }, actionRef.current);
    } else {
      if (mounted.current) setUnsaved({ conversationId, blob });
      actionRef.current.notice(reply.ok ? 'A gravação não foi confirmada. Tente salvar novamente.' : reply.error);
    }
    if (mounted.current && chatRef.current === conversationId && !recording.current) setPhase('idle');
  }
  useEffect(() => {
    current.current++; recording.current?.stop(); recording.current = null;
    setPhase('idle'); captureCallback.current(false);
  }, [chat?.id]);
  useEffect(() => () => { mounted.current = false; current.current++; recording.current?.stop(); captureCallback.current(false); }, []);
  async function toggle() {
    if (recording.current) { recording.current.stop(); return; }
    if (!chat || phaseRef.current !== 'idle') return;
    if ((chat.draftMedia ?? []).some((id) => actions.state.media?.some((a) => a.id === id && a.kind === 'audio'))) { actions.notice('Ouça ou descarte a gravação atual antes de gravar outra.'); return; }
    stopPlayback(); setPhase('requesting'); onCaptureChange(true); setSeconds(0); setLevel(0);
    const origin = chat.id; const generation = ++current.current;
    try {
      const capture = await startCapture(preferences().device,
        (seconds, level) => { if (mounted.current && current.current === generation) { setSeconds(seconds); setLevel(level); } },
        (blob) => {
          if (current.current === generation) { recording.current = null; captureCallback.current(false); }
          if (blob) void preserve(origin, blob); else if (mounted.current && current.current === generation) setPhase('idle');
        });
      if (!mounted.current || current.current !== generation) { capture.stop(true); return; }
      recording.current = capture; setPhase('recording');
    } catch (error) {
      if (current.current !== generation || !mounted.current) return;
      setPhase('idle'); onCaptureChange(false);
      const name = error instanceof DOMException ? error.name : '';
      actions.notice(name === 'NotAllowedError' ? 'Acesso ao microfone negado. Confira a permissão do aplicativo e a privacidade do Windows.' : name === 'NotFoundError' ? 'Nenhum microfone foi encontrado.' : name === 'NotReadableError' ? 'O microfone está ocupado ou foi desconectado.' : error instanceof Error ? error.message : 'Não foi possível gravar. Tente novamente.');
    }
  }
  const draftAssets = (chat?.draftMedia ?? []).map((id) => actions.state.media?.find((a) => a.id === id)).filter((a): a is MediaAsset => Boolean(a));
  return <div className="media-composer">
    <div className="attachment-tools">
      <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={(e) => { void importImages(Array.from(e.target.files ?? []), chat, actions); e.target.value = ''; }} />
      <button disabled={!chat||chat.provider==='ollama'} aria-label="Anexar imagem" title={chat?.provider==='ollama'?'O chat local aceita apenas texto':'Anexar imagem · até 4 de 12 MiB cada'} onClick={() => file.current?.click()}><Paperclip/></button>
      <button disabled={!chat || phase === 'saving' || (micDisabled && phase === 'idle')} aria-label={phase==='recording'?'Parar gravação':'Gravar áudio'} title={micDisabled ? 'Indisponível durante a conversa por voz' : 'Gravar áudio · até 5 min, sem envio automático'} className={phase === 'recording' ? 'recording' : ''} onClick={() => void toggle()}>{phase === 'requesting' ? 'Solicitando microfone…' : phase === 'recording' ? '■ Parar gravação' : phase === 'saving' ? 'Preservando áudio…' : <Mic/>}</button>
      {phase === 'recording' ? <><span role="status">{Math.floor(seconds / 60)}:{String(Math.floor(seconds % 60)).padStart(2, '0')} / 5:00</span><meter min={0} max={1} value={level} aria-label="Nível do microfone" /><button onClick={() => recording.current?.stop(true)}>Descartar captura</button></> : null}
    </div>
    {unsaved && <div role="status">Gravação ainda não salva. <button onClick={() => void preserve(unsaved.conversationId, unsaved.blob)}>Tentar salvar novamente</button><button onClick={() => setUnsaved(null)}>Descartar</button></div>}
    {draftAssets.length > 0 && <div className="draft-media">{draftAssets.map((asset) => {
      const job = actions.state.jobs?.find((j) => j.kind === 'transcribe' && j.targetId === asset.id && ['queued', 'running'].includes(j.status));
      return <div className="draft-asset" key={asset.id}>
        <MediaItem asset={asset} actions={actions} />
        <button className="remove-attachment" aria-label="Remover anexo" onClick={() => chat && void act({ type: 'media.detach', id: chat.id, mediaId: asset.id }, actions)}>Remover</button>
        {asset.kind === 'audio' && <>
          {job ? <div role="status">Transcrevendo localmente… <button onClick={() => void act({ type: 'media.cancel', id: job.id }, actions)}>Cancelar transcrição</button></div>
            : <button onClick={() => chat && void act({ type: 'media.transcribe', id: asset.id, conversationId: chat.id }, actions)}>{asset.transcript ? 'Transcrever novamente' : 'Transcrever'}</button>}
          {asset.transcriptionError && <p role="status">{asset.transcriptionError}</p>}
          {asset.transcript && <small>Transcrição adicionada ao rascunho. Revise antes de enviar.</small>}
        </>}
      </div>;
    })}</div>}
  </div>;
}

export function SpeechControl({ message, run, autoRead, enabled = true, actions }: { message: Message; run: Run | undefined; autoRead: boolean; enabled?: boolean; actions: Actions }) {
  const asset = actions.state.media?.find((a) => a.id === message.speech?.mediaId);
  const { url, error } = useAssetURL(asset); const audio = useRef<HTMLAudioElement>(null); const ownedAudio = useRef<HTMLAudioElement | null>(null);
  const [wantPlay, setWantPlay] = useState(false); const previous = useRef(run?.status);
  const job = actions.state.jobs?.find((j) => j.kind === 'speech' && j.targetId === message.id && ['queued', 'running'].includes(j.status));
  const pendingJob = useRef<string | undefined>(undefined); pendingJob.current = job?.id;
  useEffect(() => () => { if (ownedAudio.current === playing) stopPlayback(); if (pendingJob.current) void mediaCommand({ type: 'media.cancel', id: pendingJob.current }); }, []);
  useEffect(() => { if (!enabled) { setWantPlay(false); if (ownedAudio.current === playing) stopPlayback(); if (pendingJob.current) void mediaCommand({ type: 'media.cancel', id: pendingJob.current }); } }, [enabled]);
  async function speak() {
    setWantPlay(true); const prefs = preferences();
    await act({ type: 'speech.start', id: message.id, voice: prefs.voice, speed: prefs.speed }, actions);
  }
  useEffect(() => {
    if (enabled && autoRead && run?.status === 'completed' && previous.current && previous.current !== 'completed') void speak();
    previous.current = run?.status;
  }, [run?.status, autoRead]);
  useEffect(() => {
    if (enabled && wantPlay && url && audio.current) { const target = audio.current; ownedAudio.current = target; claimPlayback(target); void target.play().catch(() => actions.notice('Áudio pronto. Clique em reproduzir para ouvir.')); setWantPlay(false); }
  }, [url, wantPlay, enabled]);
  if (!message.text || run?.status !== 'completed') return null;
  return <div className="speech-control">
    <button aria-label="Ouvir resposta" title="Ouvir resposta" disabled={!enabled || Boolean(job)} onClick={() => void speak()}>{job ? 'Preparando voz…' : <Volume2/>}</button>
    {job && <button onClick={() => { setWantPlay(false); void act({ type: 'media.cancel', id: job.id }, actions); }}>Cancelar voz</button>}
    {url && <><audio ref={audio} src={url} controls preload="metadata" onPlay={(e) => { ownedAudio.current = e.currentTarget; if (!enabled) e.currentTarget.pause(); else claimPlayback(e.currentTarget); }} /><button onClick={stopPlayback}>Parar voz</button><button onClick={() => asset && void act({ type: 'media.save', id: asset.id }, actions)}>Salvar áudio</button></>}
    {asset && <small>Voz sintética local · Piper Faber pt-BR{message.speech?.omittedCode ? ' · código e endereços de links omitidos' : ''}</small>}
    {error && <span role="status">{error}</span>}
  </div>;
}

export function MediaSettings({ actions }: { actions: Actions }) {
  const [prefs, setPrefs] = useState(preferences); const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const preview = actions.state.media?.find((a) => a.id === actions.state.previewSpeech);
  const { url } = useAssetURL(preview);
  const previewAudio = useRef<HTMLAudioElement>(null); const requestedPreview = useRef(false);
  const previewJob = actions.state.jobs?.find((j) => j.kind === 'preview' && ['queued', 'running'].includes(j.status));
  const previewJobId = useRef<string | undefined>(undefined); previewJobId.current = previewJob?.id;
  useEffect(() => { if (url && requestedPreview.current && previewAudio.current) { claimPlayback(previewAudio.current); void previewAudio.current.play().catch(() => actions.notice('Teste pronto. Clique em reproduzir.')); requestedPreview.current = false; } }, [url]);
  useEffect(() => () => { if (previewAudio.current === playing) stopPlayback(); if (previewJobId.current) void mediaCommand({ type: 'media.cancel', id: previewJobId.current }); }, []);
  const engines = actions.state.engines ?? [];
  const selected = VOICES.find((v) => v.id === prefs.voice) ?? VOICES[0];
  const voiceEngine = engines.find((e) => e.id === selected.component);
  const baseReady = Boolean(engines.find((e) => e.id === 'tts')?.installed);
  const voiceReady = baseReady && Boolean(voiceEngine?.installed);
  const voiceJob = selected.component === 'tts' ? undefined : actions.state.jobs?.find((j) => j.kind === 'install' && j.targetId === selected.component && ['queued', 'running'].includes(j.status));
  const sampleAfterDownload = useRef<string | undefined>(undefined);
  function sample() { requestedPreview.current = true; void act({ type: 'speech.preview', speed: prefs.speed, voice: selected.id }, actions); }
  // The sample plays as soon as the voice the user asked for finishes downloading.
  useEffect(() => { if (voiceReady && sampleAfterDownload.current === selected.component) { sampleAfterDownload.current = undefined; sample(); } }, [voiceReady, selected.component]);
  function update(patch: Partial<Preferences>) { const next = { ...prefs, ...patch }; setPrefs(next); localStorage.setItem('iamaster.voice', JSON.stringify(next)); if (playing) playing.volume = next.volume; }
  async function enumerate() {
    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); try { setDevices((await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')); } finally { stream.getTracks().forEach((t) => t.stop()); } }
    catch { actions.notice('Não foi possível listar os microfones. Confira as permissões do Windows.'); }
  }
  return <section className="voice-settings">
    <details open><summary>Microfone e reprodução</summary>
    <div className="device-field"><label>Microfone<select value={prefs.device} onChange={(e) => update({ device: e.target.value })}><option value="">Padrão do Windows</option>{devices.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `Microfone ${i + 1}`}</option>)}</select></label>
    <button aria-label="Listar microfones" title="Listar microfones" onClick={() => void enumerate()}><RefreshCw/></button></div>
    <label>Voz<select value={prefs.voice} onChange={(e) => update({ voice: e.target.value })}>{VOICES.map((v) => { const ready = engines.find((e) => e.id === v.component)?.installed; return <option key={v.id} value={v.id}>{v.label}{ready ? '' : ' · não baixada'}</option>; })}</select></label>
    <div className="voice-choice">
      {voiceJob ? <><progress value={voiceJob.completedBytes} max={voiceJob.totalBytes ?? voiceEngine?.downloadBytes} /><button onClick={() => void act({ type: 'media.cancel', id: voiceJob.id }, actions)}>Cancelar download</button></>
        : voiceReady ? <>
            <button disabled={Boolean(previewJob)} onClick={() => sample()}>{previewJob ? 'Gerando amostra…' : 'Ouvir amostra'}</button>
            {previewJob && <button onClick={() => void act({ type: 'media.cancel', id: previewJob.id }, actions)}>Cancelar</button>}
            {selected.component !== 'tts' && <button onClick={() => { update({ voice: 'faber-pt-BR' }); void act({ type: 'engine.remove', id: selected.component }, actions); }}>Remover voz</button>}
          </>
        : selected.component === 'tts' ? <small>Instale a voz Faber em Componentes locais.</small>
        : <><button disabled={!baseReady} onClick={() => { sampleAfterDownload.current = selected.component; void act({ type: 'engine.install', id: selected.component }, actions); }}>Baixar voz e ouvir amostra · {Math.ceil((voiceEngine?.downloadBytes ?? 0) / 1024 / 1024)} MiB</button>
            {!baseReady && <small>Instale primeiro a voz Faber em Componentes locais.</small>}</>}
    </div>
    {url && <audio ref={previewAudio} src={url} controls onPlay={(e) => claimPlayback(e.currentTarget)} />}
    <div className="audio-levels"><label>Velocidade<select value={prefs.speed} onChange={(e) => update({ speed: Number(e.target.value) })}>{[0.7, 0.85, 1, 1.15, 1.3, 1.5].map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
    <label><span>Volume <output>{Math.round(prefs.volume*100)}%</output></span><input aria-label="Volume" type="range" min={0} max={1} step={0.05} value={prefs.volume} onChange={(e) => update({ volume: Number(e.target.value) })} /></label></div>
    </details><details><summary>Conversa por voz</summary>
    <label>Modo de escuta<select value={prefs.voiceMode} onChange={(e) => update({ voiceMode: e.target.value as Preferences['voiceMode'] })}><option value="auto">Automático · envia ao terminar de falar</option><option value="push">Apertar para falar · segure o botão ou a barra de espaço</option></select></label>
    <label>Pausa que conclui a fala<select value={prefs.silenceMs} onChange={(e) => update({ silenceMs: Number(e.target.value) })}>{[600, 800, 1000, 1300, 1600, 2000, 2500].map((ms) => <option key={ms} value={ms}>{(ms / 1000).toLocaleString('pt-BR')} s</option>)}</select></label>
    <p>Pausas maiores dão tempo para pensar sem enviar a fala pela metade. Com alto-falantes, use fones ou o modo apertar para falar se o aplicativo captar a própria voz. Mudanças valem na próxima ativação.</p>

    </details><details><summary>Componentes locais</summary>
    {engines.filter((engine) => engine.id === 'stt' || engine.id === 'tts').map((engine) => {
      const job = actions.state.jobs?.find((j) => j.kind === 'install' && j.targetId === engine.id && ['queued', 'running'].includes(j.status));
      return <div className="engine-card" key={engine.id}><strong>{engine.name}</strong><span>{engine.installed ? 'Instalado' : `${Math.ceil(engine.downloadBytes / 1024 / 1024)} MiB de download; reserve pelo menos 1 GiB em disco`}</span>
        {job ? <><progress value={job.completedBytes} max={job.totalBytes ?? engine.downloadBytes} /><button onClick={() => void act({ type: 'media.cancel', id: job.id }, actions)}>Cancelar download</button></>
          : <button onClick={() => void act({ type: 'engine.install', id: engine.id }, actions)}>{engine.installed ? 'Reinstalar' : 'Baixar e instalar'}</button>}
      </div>;
    })}
    </details>
  </section>;
}
