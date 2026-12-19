/** PCM 16-bit mono WAV at 16 kHz, the format accepted by the local transcription engine. */
export function encodeWav(parts: Float32Array[], count: number): Blob {
  const buffer = new ArrayBuffer(44 + count * 2); const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  ascii(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true); view.setUint32(28, 32000, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  ascii(36, 'data'); view.setUint32(40, count * 2, true); let offset = 44; let written = 0;
  for (const part of parts) for (const sample of part) {
    if (written++ >= count) break;
    const value = Math.max(-1, Math.min(1, sample)); view.setInt16(offset, Math.round(value * (value < 0 ? 32768 : 32767)), true); offset += 2;
  }
  return new Blob([buffer], { type: 'audio/wav' });
}
export interface Capture {
  stop(discard?: boolean): void;
}
export async function startCapture(deviceId: string, onProgress: (seconds: number, level: number) => void, onStop: (audio: Blob | null) => void): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: true, noiseSuppression: true }, video: false });
  let context: AudioContext | undefined;
  try {
    context = new AudioContext({ sampleRate: 16000 });
    if (context.sampleRate !== 16000) throw new Error('Este dispositivo não permitiu gravação a 16 kHz. Escolha outro microfone.');
    await context.audioWorklet.addModule(new URL('./capture-worklet.js', import.meta.url));
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, 'iamaster-capture', { processorOptions: { maxSamples: 16000 * 300 } });
    const muted = context.createGain(); muted.gain.value = 0;
    source.connect(node); node.connect(muted); muted.connect(context.destination);
    const parts: Float32Array[] = []; let count = 0; let finished = false; let discarded = false;
    const close = () => { stream.getTracks().forEach((track) => track.stop()); source.disconnect(); node.disconnect(); muted.disconnect(); void context?.close(); };
    const complete = () => {
      if (finished) return; finished = true; close();
      if (discarded || count === 0) { onStop(null); return; }
      onStop(encodeWav(parts, count));
    };
    node.port.onmessage = ({ data }) => {
      if (finished) return;
      if (data.type === 'samples') { const remaining = 16000 * 300 - count; const part = (data.samples as Float32Array).subarray(0, remaining); parts.push(part); count += part.length; onProgress(count / 16000, data.peak); }
      if (data.type === 'stopped') complete();
    };
    const stop = (discard = false) => { if (finished) return; discarded ||= discard; stream.getTracks().forEach((track) => track.stop()); node.port.postMessage('stop'); setTimeout(complete, 250); };
    for (const track of stream.getTracks()) track.addEventListener('ended', () => stop());
    await context.resume();
    return { stop };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop()); void context?.close(); throw error;
  }
}
