//! Etapa 3: helpers for the continuous voice conversation.
//! The core owns the session state; this module holds pure functions and the Windows lock probe.

use crate::engines;

/// Reasons accepted from the interface when a voice session ends.
pub const STOP_REASONS: [&str; 7] = ["user", "chat-change", "window-closed", "suspended", "locked", "device-lost", "error"];
/// Chunks shorter than this are merged with the next sentence while the answer is still streaming.
const MIN_CHUNK_CHARS: usize = 40;
/// A line without punctuation is split at a word boundary once it grows past this size.
const MAX_PENDING_CHARS: usize = 600;

/// Splits newly streamed answer text into stable, user-facing narration chunks.
///
/// `text` starts at the first byte not yet chunked. Returns the readable chunks and how many bytes
/// were consumed; the rest is kept for the next delta. Code blocks are consumed but never narrated,
/// and only complete sentences/lines are emitted until `finished` flushes the remainder.
pub fn stable_chunks(text: &str, finished: bool, in_code: &mut bool) -> (Vec<String>, usize) {
    let mut chunks = Vec::new();
    let mut consumed = 0;
    let mut pending = String::new();
    let push = |chunks: &mut Vec<String>, raw: &str| {
        let (readable, _) = engines::readable_text(raw);
        let readable = readable.split_whitespace().collect::<Vec<_>>().join(" ");
        if readable.chars().any(char::is_alphanumeric) {
            chunks.push(readable);
        }
    };
    let mut offset = 0;
    while offset < text.len() {
        let rest = &text[offset..];
        let (line, complete) = match rest.find('\n') {
            Some(end) => (&rest[..=end], true),
            None => (rest, finished),
        };
        let line_end = offset + line.len();
        if line.trim_start().starts_with("```") {
            if !complete {
                break; // A fence marker may still be streaming.
            }
            if !pending.is_empty() {
                push(&mut chunks, &pending);
                pending.clear();
            }
            *in_code = !*in_code;
            offset = line_end;
            consumed = offset;
            continue;
        }
        if *in_code {
            if !complete {
                break;
            }
            offset = line_end;
            consumed = offset;
            continue;
        }
        if ["[[criar-pasta:", crate::higgsfield::MARK, "[[flow"].iter().any(|m| line.trim_start().starts_with(m)) {
            if !complete { break; }
            push(&mut chunks, &pending);
            pending.clear();
            offset = line_end;
            consumed = offset;
            continue;
        }
        // Emit sentences inside the line; the remainder stays pending.
        let mut start = 0;
        let chars: Vec<(usize, char)> = line.char_indices().collect();
        for (position, &(index, ch)) in chars.iter().enumerate() {
            let next = chars.get(position + 1).map(|(_, c)| *c);
            let boundary = matches!(ch, '.' | '!' | '?' | '…' | ';') && next.is_some_and(char::is_whitespace);
            if boundary {
                let end = index + ch.len_utf8();
                pending.push_str(&line[start..end]);
                start = end;
                if pending.trim().chars().count() >= MIN_CHUNK_CHARS {
                    push(&mut chunks, &pending);
                    pending.clear();
                    consumed = offset + end;
                }
            }
        }
        if complete {
            pending.push_str(&line[start..]);
            if !pending.trim().is_empty() {
                push(&mut chunks, &pending);
            }
            pending.clear();
            offset = line_end;
            consumed = offset;
            continue;
        }
        // Partial last line: keep it unless it is too long to wait for punctuation.
        let tail = &line[start..];
        if pending.chars().count() + tail.chars().count() > MAX_PENDING_CHARS {
            if let Some(space) = tail.rfind(char::is_whitespace) {
                pending.push_str(&tail[..space]);
                push(&mut chunks, &pending);
                pending.clear();
                consumed = offset + start + space;
            }
        }
        break;
    }
    (chunks, consumed)
}

/// Transcription errors that mean "no speech": the utterance is discarded instead of sent.
pub fn is_no_speech(error: &str) -> bool {
    error.starts_with("Não foi detectada fala") || error.starts_with("Não foi reconhecida fala")
}

pub const BRAINSTORM_STYLE: &str = "Estilo Brainstorm escolhido pelo usuário para esta conversa (orientação de formato, não conteúdo do usuário): responda de forma curta e conversacional, em português do Brasil, com poucas ideias por vez em pequenos grupos e no máximo uma pergunta ao final. Deixe o usuário conduzir os desvios; detalhe somente quando ele pedir. A resposta será lida em voz alta: evite tabelas, blocos de código e listas longas.";

/// True while the interactive Windows session is locked. `None` when the state cannot be read.
#[cfg(windows)]
pub fn session_locked() -> Option<bool> {
    use windows::core::PWSTR;
    use windows::Win32::System::RemoteDesktop::{
        WTSFreeMemory, WTSQuerySessionInformationW, WTSSessionInfoEx, WTSINFOEXW, WTS_CURRENT_SERVER_HANDLE, WTS_CURRENT_SESSION,
    };
    const WTS_SESSIONSTATE_LOCK: i32 = 0;
    let mut buffer = PWSTR::null();
    let mut bytes = 0u32;
    // SAFETY: the API allocates the buffer; it is checked for size and released with WTSFreeMemory.
    unsafe {
        WTSQuerySessionInformationW(Some(WTS_CURRENT_SERVER_HANDLE), WTS_CURRENT_SESSION, WTSSessionInfoEx, &mut buffer, &mut bytes).ok()?;
        if buffer.is_null() {
            return None;
        }
        let result = if bytes as usize >= std::mem::size_of::<WTSINFOEXW>() {
            let info = &*(buffer.0 as *const WTSINFOEXW);
            (info.Level == 1).then(|| info.Data.WTSInfoExLevel1.SessionFlags == WTS_SESSIONSTATE_LOCK)
        } else {
            None
        };
        WTSFreeMemory(buffer.0 as *mut core::ffi::c_void);
        result
    }
}
#[cfg(not(windows))]
pub fn session_locked() -> Option<bool> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all(text: &str) -> Vec<String> {
        let mut code = false;
        stable_chunks(text, true, &mut code).0
    }

    #[test]
    fn streaming_emits_only_complete_sentences_and_keeps_the_rest() {
        let mut code = false;
        let text = "Primeira ideia com bastante contexto para narrar agora. Segunda ideia ainda em";
        let (chunks, consumed) = stable_chunks(text, false, &mut code);
        assert_eq!(chunks, vec!["Primeira ideia com bastante contexto para narrar agora."]);
        assert_eq!(&text[consumed..], " Segunda ideia ainda em");
        let rest = format!("{} construção, agora concluída.\n", &text[consumed..]);
        let (chunks, consumed) = stable_chunks(&rest, false, &mut code);
        assert_eq!(chunks, vec!["Segunda ideia ainda em construção, agora concluída."]);
        assert_eq!(consumed, rest.len());
    }

    #[test]
    fn short_sentences_are_merged_until_the_line_ends() {
        let mut code = false;
        let (chunks, consumed) = stable_chunks("Sim. Claro. Vamos", false, &mut code);
        assert!(chunks.is_empty());
        assert_eq!(consumed, 0);
        assert_eq!(all("Sim. Claro.\nPróxima linha."), vec!["Sim. Claro.", "Próxima linha."]);
    }

    #[test]
    fn folder_actions_are_not_spoken() {
        let text="Confirme a pasta.\n[[criar-pasta:C:\\nome. confidencial]]";
        assert_eq!(stable_chunks(text,true,&mut false).0,vec!["Confirme a pasta."]);
        assert_eq!(engines::readable_text(text).0, "Confirme a pasta.");
        assert!(stable_chunks("[[criar-pasta:C:\\nome. ",false,&mut false).0.is_empty());
    }
    #[test]
    fn code_blocks_and_links_are_not_narrated_even_across_deltas() {
        let mut code = false;
        let first = "Veja o exemplo:\n```rust\nsegredo();\n";
        let (chunks, consumed) = stable_chunks(first, false, &mut code);
        assert_eq!(chunks, vec!["Veja o exemplo:"]);
        assert!(code);
        assert_eq!(consumed, first.len());
        let (chunks, _) = stable_chunks("mais_codigo();\n```\nDepois do código, leia [o guia](https://example.org).\n", false, &mut code);
        assert!(!code);
        assert_eq!(chunks, vec!["Depois do código, leia o guia."]);
    }

    #[test]
    fn utf8_boundaries_and_long_unpunctuated_text_are_safe() {
        let mut code = false;
        let long = "ação ".repeat(200);
        let (chunks, consumed) = stable_chunks(&long, false, &mut code);
        assert_eq!(chunks.len(), 1);
        assert!(long.is_char_boundary(consumed));
        assert!(all("…").is_empty());
        assert_eq!(all("Olá… tudo bem? Ótimo!"), vec!["Olá… tudo bem? Ótimo!"]);
    }

    #[test]
    fn silence_errors_are_recognized() {
        assert!(is_no_speech("Não foi reconhecida fala. A gravação foi preservada."));
        assert!(is_no_speech("Não foi detectada fala. Ouça a gravação ou grave novamente."));
        assert!(!is_no_speech("O motor local não concluiu."));
    }
}
