import { encodeWav } from './recorder';

/**
 * Etapa 3: continuous listening for the voice conversation.
 *
 * Only finalized utterances leave this module (as WAV through the binary bridge); samples never
 * cross the Tauri bridge as JSON. Speech detection is local and replaceable: this first detector
 * uses adaptive energy, zero crossings and hysteresis. Silero VAD remains to be evaluated.
 */
export type VoiceMode = 'auto' | 'push';
export interface VoiceSettings { deviceId: string; silenceMs: number; mode: VoiceMode }
export interface Utterance { audio: Blob; speechEndAt: number; review: boolean; durationMs: number }
export interface VoiceCallbacks {
  onLevel(level: number, speaking: boolean): void;
  /** Speech started; while an answer is playing, the caller treats it as an interruption. */
  onSpeechStart(): void;
  onUtterance(utterance: Utterance): void;
  onDeviceLost(): void;
}
export interface VoiceEngine {
  setMuted(muted: boolean): void;
  /** While the app is speaking, detection requires louder and longer speech to resist echo. */
  setPlayback(active: boolean): void;
  push(down: boolean): void;
  finish(): void;
  close(): void;
}

const RATE = 16000;
const FRAME = 512;
const FRAME_MS = (FRAME / RATE) * 1000;
const PREROLL_FRAMES = Math.ceil(400 / FRAME_MS);
const MAX_SAMPLES = RATE * 300;
const MIN_SPEECH_MS = 250;

export class SpeechDetector {
  floor = 0.004;
  speaking = false;
  lastVoiced = false;
  private voiced = 0;
  private silent = 0;
  constructor(public silenceMs: number) {}
  reset() { this.speaking = false; this.voiced = 0; this.silent = 0; this.lastVoiced = false; }
  frame(samples: Float32Array, playback: boolean): 'start' | 'end' | null {
    let sum = 0; let crossings = 0;
    for (let i = 0; i < samples.length; i++) {
      sum += samples[i] * samples[i];
      if (i > 0 && (samples[i] >= 0) !== (samples[i - 1] >= 0)) crossings++;
    }
    const rms = Math.sqrt(sum / Math.max(1, samples.length));
    const zcr = crossings / Math.max(1, samples.length);
    const voiced = rms > Math.max(this.floor * (playback ? 6 : 3), playback ? 0.03 : 0.01) && zcr > 0.01 && zcr < 0.35;
    this.lastVoiced = voiced;
    if (!this.speaking && !voiced) this.floor = Math.min(0.05, Math.max(0.001, this.floor * 0.95 + rms * 0.05));
    if (voiced) { this.voiced++; this.silent = 0; } else { this.silent++; if (!this.speaking) this.voiced = Math.max(0, this.voiced - 1); }
    if (!this.speaking && this.voiced >= (playback ? 8 : 3)) { this.speaking = true; return 'start'; }
    if (this.speaking && this.silent * FRAME_MS >= this.silenceMs) { this.speaking = false; this.voiced = 0; return 'end'; }
    return null;
  }
}

export async function startVoice(settings: VoiceSettings, callbacks: VoiceCallbacks): Promise<VoiceEngine> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { deviceId: settings.deviceId ? { exact: settings.deviceId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  });
  let context: AudioContext | undefined;
  try {
    context = new AudioContext({ sampleRate: RATE });
    if (context.sampleRate !== RATE) throw new Error('Este dispositivo não permitiu captura a 16 kHz. Escolha outro microfone.');
    await context.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'iamaster-capture', { processorOptions: { maxSamples: Infinity, frame: FRAME } });
    const sink = context.createGain(); sink.gain.value = 0;
    source.connect(node); node.connect(sink); sink.connect(context.destination);
    const detector = new SpeechDetector(Math.max(400, Math.min(3000, settings.silenceMs)));
    const preroll: Float32Array[] = [];
    let parts: Float32Array[] = [];
    let count = 0;
    let voicedFrames = 0;
    let capturing = false;
    let muted = false; let playback = false; let pushing = false; let closed = false;
    const begin = (withPreroll: boolean) => {
      capturing = true; voicedFrames = 0;
      parts = withPreroll ? preroll.splice(0) : []; count = parts.reduce((n, p) => n + p.length, 0);
      callbacks.onSpeechStart();
    };
    const emit = (review: boolean, trailingMs: number) => {
      if (!capturing) return;
      capturing = false;
      const durationMs = (count / RATE) * 1000;
      const spoken = settings.mode === 'push' ? durationMs : voicedFrames * FRAME_MS;
      const audio = count ? encodeWav(parts, count) : null;
      parts = []; count = 0;
      // Coughs and clicks shorter than a syllable are dropped locally and never sent.
      if (!audio || (!review && spoken < MIN_SPEECH_MS)) return;
      callbacks.onUtterance({ audio, review, durationMs, speechEndAt: Date.now() - trailingMs });
    };
    const append = (frame: Float32Array) => {
      const room = MAX_SAMPLES - count;
      const part = frame.length > room ? frame.subarray(0, room) : frame;
      parts.push(part); count += part.length;
      if (detector.lastVoiced) voicedFrames++;
      // The five-minute limit applies per utterance: stop and hand it over for review, never split it.
      if (count >= MAX_SAMPLES) { detector.reset(); pushing = false; emit(true, 0); }
    };
    node.port.onmessage = ({ data }) => {
      if (closed || data.type !== 'samples') return;
      const frame = data.samples as Float32Array;
      if (muted) { callbacks.onLevel(0, false); return; }
      if (settings.mode === 'push') {
        callbacks.onLevel(data.peak, pushing);
        if (pushing) { detector.lastVoiced = true; append(frame); }
        return;
      }
      const event = detector.frame(frame, playback);
      callbacks.onLevel(data.peak, detector.speaking);
      if (!capturing) { preroll.push(frame); if (preroll.length > PREROLL_FRAMES) preroll.shift(); }
      if (event === 'start') { begin(true); voicedFrames = Math.min(PREROLL_FRAMES, playback ? 8 : 3); }
      else if (capturing) append(frame);
      if (event === 'end') emit(false, detector.silenceMs);
    };
    const close = () => {
      if (closed) return;
      closed = true; capturing = false; parts = []; preroll.length = 0;
      stream.getTracks().forEach((track) => track.stop());
      node.port.onmessage = null; source.disconnect(); node.disconnect(); sink.disconnect(); void context?.close();
    };
    for (const track of stream.getTracks()) track.addEventListener('ended', () => { if (!closed) { close(); callbacks.onDeviceLost(); } });
    await context.resume();
    return {
      setMuted(value) {
        muted = value;
        stream.getAudioTracks().forEach((track) => { track.enabled = !value; });
        if (value) { capturing = false; parts = []; count = 0; preroll.length = 0; pushing = false; detector.reset(); }
      },
      setPlayback(value) { playback = value; },
      push(down) {
        if (settings.mode !== 'push' || muted || closed) return;
        if (down && !pushing) { pushing = true; begin(false); }
        else if (!down && pushing) { pushing = false; emit(false, 0); }
      },
      finish() { if (capturing) { detector.reset(); pushing = false; emit(false, 0); } },
      close,
    };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop()); void context?.close();
    throw error;
  }
}

/** Median and 95th percentile of the measured values, in milliseconds. */
export function percentiles(values: number[]): { median: number; p95: number; count: number } | null {
  const sorted = values.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)];
  return { median: at(0.5), p95: at(0.95), count: sorted.length };
}
