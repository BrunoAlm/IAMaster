import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Command, DesktopAPI, MediaCommand, Reply } from '../shared/contracts';

export async function mediaCommand(command: MediaCommand | Command): Promise<Reply> {
  try { return await invoke<Reply>('iamaster_command', { command }); }
  catch { return { ok: false, error: 'Não foi possível concluir a operação local de mídia.' }; }
}
export async function importMedia(conversationId: string, file: Blob, kind: 'image' | 'audio', name: string): Promise<Reply> {
  if (file.size === 0 || file.size > (kind === 'image' ? 12 : 32) * 1024 * 1024) return { ok: false, error: 'Tamanho inválido: até 12 MiB por imagem e cinco minutos por gravação.' };
  try {
    return await invoke<Reply>('iamaster_media_import', new Uint8Array(await file.arrayBuffer()), {
      headers: { 'x-conversation-id': conversationId, 'x-media-kind': kind, 'x-media-name': name.replace(/[^\x20-\x7e]/g, '_').slice(0, 120) },
    });
  } catch { return { ok: false, error: 'Não foi possível preservar a mídia local. Tente novamente.' }; }
}
/** Finalized utterance of the active voice session. The core rejects it if the session is paused or ended. */
export async function importVoice(conversationId: string, sessionId: string, audio: Blob, speechEndAt: number, review: boolean): Promise<Reply> {
  if (audio.size === 0 || audio.size > 32 * 1024 * 1024) return { ok: false, error: 'Fala vazia ou longa demais. Nada foi enviado.' };
  try {
    return await invoke<Reply>('iamaster_media_import', new Uint8Array(await audio.arrayBuffer()), {
      headers: { 'x-conversation-id': conversationId, 'x-media-kind': 'voice', 'x-media-name': 'voice.wav', 'x-voice-session': sessionId, 'x-voice-speech-end': String(Math.round(speechEndAt)), 'x-voice-review': review ? '1' : '0' },
    });
  } catch { return { ok: false, error: 'Não foi possível entregar a fala ao núcleo local. Nada foi enviado.' }; }
}
export async function readMedia(id: string, mime: string, thumbnail = false): Promise<Blob> {
  const data = await invoke<ArrayBuffer | number[]>('iamaster_media_read', { id, thumbnail });
  return new Blob([data instanceof ArrayBuffer ? data : new Uint8Array(data)], { type: thumbnail ? 'image/png' : mime });
}

export const desktop: DesktopAPI = {
  async command(command): Promise<Reply> {
    try {
      return await invoke<Reply>('iamaster_command', { command });
    } catch {
      return { ok: false, error: 'Não foi possível comunicar com o núcleo local. Abra o IAMaster pelo iniciador Tauri.' };
    }
  },
  onChange(listener) {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen('iamaster:change', listener)
      .then((stop) => { if (disposed) stop(); else unlisten = stop; })
      .catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  },
};
