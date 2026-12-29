import {AudioLines} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import type { Conversation, Reply, State, VoiceSession, VoiceStopReason, VoiceTurn } from '../shared/contracts';
import { importVoice, mediaCommand, readMedia } from './desktop';
import { claimPlayback, preferences } from './MediaTools';
import {resolvedRelay} from './RelaySettings';
import { percentiles, startVoice, type Utterance, type VoiceEngine } from './voice';

type Actions = { state: State; apply(reply: Reply): void; notice(text: string): void };
const names = { codex: 'Codex', claude: 'Claude', ollama: 'Ollama', comfyui: 'ComfyUI' };
const narrationTurn = (session: VoiceSession | undefined) => session && [...session.turns].reverse().find((t) => t.runId);
const busyTurn = (turn: VoiceTurn | undefined) =>
  Boolean(turn && !turn.silenced && (['sent', 'responding'].includes(turn.status) || turn.chunks.some((c) => c.status === 'queued' || c.status === 'ready')));
function micMessage(error: unknown) {
  const name = error instanceof DOMException ? error.name : '';
  return name === 'NotAllowedError' ? 'Acesso ao microfone negado. Confira a permissão do aplicativo e a privacidade do Windows.'
    : name === 'NotFoundError' ? 'Nenhum microfone foi encontrado.'
    : name === 'NotReadableError' ? 'O microfone está ocupado ou foi desconectado.'
    : error instanceof Error ? error.message : 'Não foi possível abrir o microfone.';
}
function metric(values: number[]) {
  const p = percentiles(values);
  return p ? `${(p.median / 1000).toFixed(1)} s (p95 ${(p.p95 / 1000).toFixed(1)} s · ${p.count})` : '—';
}

/** Etapa 3: continuous voice conversation for brainstorming, anchored in the chat area. */
export function VoiceConversation({ chat, actions, onActiveChange, resyncDraft }: { chat: Conversation | undefined; actions: Actions; onActiveChange(active: boolean): void; resyncDraft(conversationId: string): void }) {
  const session = actions.state.voiceSessions?.find((s) => s.conversationId === chat?.id && s.status !== 'ended');
  const lastSession = [...(actions.state.voiceSessions ?? [])].reverse().find((s) => s.conversationId === chat?.id);
  const [confirming, setConfirming] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [level, setLevel] = useState(0);
  const [narrating, setNarrating] = useState(false);
  const [micError, setMicError] = useState('');
  const [unsent, setUnsent] = useState<{ conversationId: string; sessionId: string; utterance: Utterance } | null>(null);
  const [mode, setMode] = useState(preferences().voiceMode);
  const engine = useRef<VoiceEngine | null>(null);
  const stateRef = useRef(actions.state); stateRef.current = actions.state;
  const sessionRef = useRef(session); sessionRef.current = session;
  const actionsRef = useRef(actions); actionsRef.current = actions;
  const mutedRef = useRef(muted); mutedRef.current = muted;
  const audio = useRef<HTMLAudioElement | null>(null);
  const progress = useRef({ turn: '', next: 0, busy: false });
  const interrupted = useRef(new Set<string>());
  const active = session?.status === 'active';
  const currentRunId = narrationTurn(session)?.runId;
  const transferring = Boolean(currentRunId && actions.state.runs.some(r => r.id === currentRunId &&
    ((r.status === 'running' && r.preparingHandoff) || (r.status === 'queued' && r.handoffs?.length))));
  const micBlocked = useRef(false);
  micBlocked.current = muted || transferring;
  useEffect(() => { engine.current?.setMuted(muted || transferring); }, [muted, transferring]);

  function apply(reply: Reply) { actionsRef.current.apply(reply); return reply; }
  async function stop(reason: VoiceStopReason, id = sessionRef.current?.id) {
    haltAudio();
    if (id) apply(await mediaCommand({ type: 'voice.stop', id, reason }));
  }
  function haltAudio(): number | null {
    const current = audio.current;
    audio.current = null; progress.current.busy = false; setNarrating(false);
    if (!current) return null;
    current.onended = null; current.onerror = null; current.pause(); current.removeAttribute('src'); current.load();
    return Date.now();
  }
  // The user speaking during a pending or narrated answer stops the voice immediately and interrupts the turn.
  function bargeIn() {
    const s = sessionRef.current;
    if (!s || s.status !== 'active') return;
    const turn = narrationTurn(s);
    if (!turn || interrupted.current.has(turn.id) || (!busyTurn(turn) && !audio.current)) return;
    interrupted.current.add(turn.id);
    const stoppedAt = haltAudio();
    void mediaCommand({ type: 'voice.interrupt', id: s.id, audioStoppedAt: stoppedAt }).then(apply);
  }
  async function deliver(conversationId: string, sessionId: string, utterance: Utterance) {
    const reply = await importVoice(conversationId, sessionId, utterance.audio, utterance.speechEndAt, utterance.review);
    apply(reply);
    if (!reply.ok) setUnsent({ conversationId, sessionId, utterance });
    else setUnsent(null);
    if (utterance.review) resyncDraft(conversationId);
  }
  // Plays ready chunks of the current turn strictly in order; failed or skipped chunks are passed over.
  function pump() {
    const s = sessionRef.current;
    const turn = narrationTurn(s);
    if (!s || s.status !== 'active' || !turn || turn.silenced || interrupted.current.has(turn.id) || ['interrupted', 'failed'].includes(turn.status)) {
      if (audio.current) haltAudio();
      engine.current?.setPlayback(false);
      return;
    }
    if (progress.current.turn !== turn.id) { haltAudio(); progress.current = { turn: turn.id, next: 0, busy: false }; }
    engine.current?.setPlayback(Boolean(audio.current) || busyTurn(turn));
    if (progress.current.busy) return;
    let chunk = turn.chunks.find((c) => c.index === progress.current.next);
    while (chunk && (chunk.status === 'failed' || chunk.status === 'skipped' || chunk.status === 'played')) {
      progress.current.next++;
      chunk = turn.chunks.find((c) => c.index === progress.current.next);
    }
    if (!chunk || chunk.status !== 'ready' || !chunk.mediaId) return;
    const asset = stateRef.current.media?.find((a) => a.id === chunk!.mediaId);
    const index = chunk.index; const turnId = turn.id; const sessionId = s.id;
    if (!asset) { progress.current.next = index + 1; pump(); return; }
    progress.current.busy = true;
    const advance = () => { if (progress.current.turn === turnId) { progress.current.busy = false; progress.current.next = index + 1; } pump(); };
    void readMedia(asset.id, asset.mime).then((blob) => {
      if (progress.current.turn !== turnId || interrupted.current.has(turnId) || sessionRef.current?.status !== 'active') { progress.current.busy = false; return; }
      const url = URL.createObjectURL(blob);
      const element = new Audio(url);
      audio.current = element; claimPlayback(element); setNarrating(true);
      engine.current?.setPlayback(true);
      let reported = false;
      element.onplaying = () => { if (!reported) { reported = true; void mediaCommand({ type: 'voice.played', id: sessionId, turnId, index }).then(apply); } };
      element.onended = element.onerror = () => { URL.revokeObjectURL(url); if (audio.current === element) { audio.current = null; setNarrating(false); } advance(); };
      void element.play().catch(() => { element.onended?.(new Event('ended')); });
    }).catch(advance);
  }
  const handlers = useRef({ bargeIn, deliver, pump, stop }); handlers.current = { bargeIn, deliver, pump, stop };

  useEffect(() => { onActiveChange(Boolean(session)); }, [Boolean(session)]);
  useEffect(() => { handlers.current.pump(); }, [actions.state.voiceSessions, actions.state.media]);
  // A pause caused by a failure may have moved the utterance and transcript into the typed draft.
  useEffect(() => { if (chat && (session?.status === 'paused' || (!session && lastSession))) resyncDraft(chat.id); }, [session?.status, session?.id]);
  // Microphone only while the session is visibly active. Pausing or ending releases the device.
  useEffect(() => {
    if (!active || !session) return;
    let disposed = false; let local: VoiceEngine | null = null;
    const { id: sessionId, conversationId } = session;
    const prefs = preferences(); setMode(prefs.voiceMode);
    startVoice({ deviceId: prefs.device, silenceMs: prefs.silenceMs, mode: prefs.voiceMode }, {
      onLevel: (value, isSpeaking) => { if (!disposed) { setLevel(value); setSpeaking(isSpeaking); } },
      onSpeechStart: () => { if (!disposed) handlers.current.bargeIn(); },
      onUtterance: (utterance) => { if (!disposed) void handlers.current.deliver(conversationId, sessionId, utterance); },
      onDeviceLost: () => { if (disposed) return; actionsRef.current.notice('O microfone foi desconectado. A conversa por voz foi encerrada.'); void handlers.current.stop('device-lost', sessionId); },
    }).then((created) => {
      if (disposed) { created.close(); return; }
      local = created; engine.current = created; created.setMuted(micBlocked.current); setMicError('');
      handlers.current.pump();
    }).catch((error) => {
      if (disposed) return;
      setMicError(micMessage(error));
      void mediaCommand({ type: 'voice.pause', id: sessionId }).then(apply);
    });
    return () => { disposed = true; local?.close(); if (engine.current === local) engine.current = null; setSpeaking(false); setLevel(0); };
  }, [active, session?.id]);
  useEffect(() => { if (!active) haltAudio(); }, [active]);
  // Switching chats or closing the window ends the session; nothing is reactivated automatically.
  useEffect(() => {
    const id = chat?.id;
    setConfirming(false); setUnsent(null); interrupted.current.clear();
    return () => {
      const open = stateRef.current.voiceSessions?.find((s) => s.conversationId === id && s.status !== 'ended');
      if (open) void handlers.current.stop('chat-change', open.id);
    };
  }, [chat?.id]);
  useEffect(() => {
    const close = () => { const s = sessionRef.current; if (s) void mediaCommand({ type: 'voice.stop', id: s.id, reason: 'window-closed' }); };
    window.addEventListener('pagehide', close);
    // A long gap between timer ticks means the computer was suspended: end listening.
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (now - last > 8000 && sessionRef.current) { actionsRef.current.notice('O computador foi suspenso. A conversa por voz foi encerrada.'); void handlers.current.stop('suspended'); }
      last = now;
    }, 1000);
    return () => { window.removeEventListener('pagehide', close); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    if (!session) return;
    const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['TEXTAREA', 'INPUT', 'SELECT'].includes(target.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'm') { e.preventDefault(); toggleMute(); }
      else if (e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); void togglePause(); }
      else if (e.altKey && e.key.toLowerCase() === 'e') { e.preventDefault(); void stop('user'); }
      else if (e.code === 'Space' && mode === 'push' && active && !typing(e.target)) { e.preventDefault(); if (!e.repeat) engine.current?.push(true); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space' && mode === 'push' && !typing(e.target)) { e.preventDefault(); engine.current?.push(false); } };
    window.addEventListener('keydown', down); window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  });

  function toggleMute() { const next = !mutedRef.current; setMuted(next); engine.current?.setMuted(next || transferring); }
  async function togglePause() {
    const s = sessionRef.current; if (!s) return;
    if (s.status === 'active') { haltAudio(); apply(await mediaCommand({ type: 'voice.pause', id: s.id })); }
    else { setMicError(''); interrupted.current.clear(); apply(await mediaCommand({ type: 'voice.resume', id: s.id })); }
  }
  async function activate() {
    if (!chat) return;
    const prefs = preferences();
    const reply = apply(await mediaCommand({ type: 'voice.start', id: chat.id, speed: prefs.speed, voice: prefs.voice }));
    if (reply.ok) { setConfirming(false); setMuted(false); interrupted.current.clear(); }
  }

  if (!chat) return null;
  if (!session) {
    return <div className="voice-panel idle">
      {!confirming ? <>
        <button className="outline-button" disabled={!chat.model} title={chat.model ? 'Brainstorm por voz, sem clicar em Enviar' : 'Escolha um modelo primeiro'} onClick={() => setConfirming(true)} aria-label="Conversar por voz"><AudioLines/> Voz</button>
        {lastSession?.endReason && lastSession.endReason !== 'user' && <small role="status">Última sessão encerrada: {({ 'chat-change': 'troca de conversa', 'window-closed': 'janela fechada', suspended: 'computador suspenso', locked: 'Windows bloqueado', 'device-lost': 'microfone desconectado', 'app-closed': 'aplicativo fechado', error: 'falha' } as Record<string, string>)[lastSession.endReason] ?? lastSession.endReason}. Reative quando quiser.</small>}
      </> : <div className="voice-confirm" role="dialog" aria-label="Ativar conversa por voz">
        <strong>Conversar por voz com {names[chat.provider]} · {chat.model}</strong>
        {resolvedRelay(chat,actions.state)?.transcripts && <p>A troca automática pode enviar a transcrição e o histórico às contas de reserva autorizadas.</p>}
        <p>{mode === 'push' ? 'Enquanto você segurar o botão ou a barra de espaço, a fala será gravada; ao soltar,' : `Cada fala concluída após ${(preferences().silenceMs / 1000).toLocaleString('pt-BR')} s de silêncio`} será transcrita neste computador e <b>enviada automaticamente</b> ao modelo e à conta desta conversa. O áudio fica no histórico local. O modelo recebe dados do PC e pode criar a pasta solicitada diretamente.{chat.provider !== 'ollama' && ' A pesquisa na web está ativada.'}</p>
        <p>Falar enquanto a resposta é narrada interrompe a voz e a resposta. Com alto-falantes, prefira fones ou o modo apertar para falar se o aplicativo captar a própria voz.</p>
        <label className="checkbox-label"><input type="checkbox" checked={Boolean(chat.brainstorm)} onChange={(e) => void mediaCommand({ type: 'conversation.brainstorm', id: chat.id, enabled: e.target.checked }).then(apply)} /> Estilo Brainstorm · respostas curtas, uma pergunta por vez</label>
        <div className="voice-actions"><button className="primary-button" onClick={() => void activate()}>Ativar escuta</button><button onClick={() => setConfirming(false)}>Cancelar</button></div>
      </div>}
    </div>;
  }

  const last = session.turns.at(-1);
  const phase = session.status === 'paused' ? 'Pausado' : micError ? 'Falha' : transferring ? 'Trocando de modelo · microfone silenciado' : muted ? 'Microfone silenciado' : speaking ? 'Ouvindo você…'
    : last?.status === 'transcribing' ? 'Transcrevendo'
    : last?.status === 'held' ? 'Aguardando o fim da resposta anterior'
    : last?.status === 'sent' ? 'Aguardando resposta'
    : narrating || last?.status === 'responding' ? 'Respondendo' : 'Ouvindo';
  const timings = session.turns.map((t) => t.timing);
  const since = (key: 'transcribedAt' | 'firstChunkAt' | 'firstAudioAt') => timings.filter((t) => t.speechEndAt && t[key]).map((t) => t[key]! - t.speechEndAt!);
  const interruptions = session.turns.filter((t) => t.status === 'interrupted' && t.timing.interruptRequestedAt).length;
  return <div className={`voice-panel ${session.status}`} role="region" aria-label="Conversa por voz">
    <div className="voice-status">
      <span className={`voice-dot ${active && !muted && !transferring ? 'on' : ''}`} aria-hidden="true" />
      <strong role="status" aria-live="polite">{phase}</strong>
      {active && !muted && !transferring && <meter min={0} max={1} value={level} aria-label="Nível do microfone" />}
      <small>Falas concluídas são enviadas automaticamente{chat.brainstorm ? ' · estilo Brainstorm' : ''}</small>
    </div>
    {session.pauseReason && session.status === 'paused' && <p className="voice-reason" role="status">{session.pauseReason}</p>}
    {micError && <p className="voice-reason" role="status">{micError}</p>}
    {unsent && <p className="voice-reason" role="status">A última fala não foi entregue. <button onClick={() => void deliver(unsent.conversationId, unsent.sessionId, unsent.utterance)}>Tentar entregar</button><button onClick={() => setUnsent(null)}>Descartar</button></p>}
    <div className="voice-actions">
      {active && mode === 'push' && <button className="push-to-talk" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); engine.current?.push(true); }} onPointerUp={() => engine.current?.push(false)} onPointerCancel={() => engine.current?.push(false)}>{speaking ? 'Solte para enviar' : 'Segure para falar'}</button>}
      {active && mode === 'auto' && speaking && <button onClick={() => engine.current?.finish()}>Terminar fala</button>}
      {active && <button onClick={toggleMute} title="Alt+M">{muted ? 'Reativar microfone' : 'Silenciar'}</button>}
      <button onClick={() => void togglePause()} title="Alt+P">{session.status === 'active' ? 'Pausar' : 'Retomar escuta'}</button>
      {(narrating || busyTurn(narrationTurn(session))) && active && <button onClick={bargeIn}>Interromper resposta</button>}
      <button className="danger-button" onClick={() => void stop('user')} title="Alt+E">Encerrar</button>
    </div>
    {session.turns.length > 0 && <details className="voice-metrics">
      <summary>Latência medida nesta sessão</summary>
      <dl>
        <dt>Fim da fala → transcrição</dt><dd>{metric(since('transcribedAt'))}</dd>
        <dt>Fim da fala → primeiro trecho</dt><dd>{metric(since('firstChunkAt'))}</dd>
        <dt>Fim da fala → primeiro áudio</dt><dd>{metric(since('firstAudioAt'))}</dd>
        <dt>Interrupções</dt><dd>{interruptions}</dd>
      </dl>
      <small>Inclui a pausa configurada para concluir a fala. Respostas sem texto estável durante o streaming só são narradas ao final.</small>
    </details>}
  </div>;
}

/** Marks for the chat history: what was interrupted and which chunks were actually narrated. */
export function voiceTurnFor(state: State, runId: string | null | undefined) {
  if (!runId) return undefined;
  for (const session of state.voiceSessions ?? []) { const turn = session.turns.find((t) => t.runId === runId); if (turn) return turn; }
  return undefined;
}
