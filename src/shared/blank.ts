import type { Conversation, State } from './contracts.js';

/**
 * Conversa que ainda não guarda nada do usuário. Ela não aparece nas listas e o núcleo a remove na
 * próxima abertura (`Store::drop_blank_chats` aplica a mesma regra).
 */
export function isBlank(state: State, c: Conversation) {
  return (
    c.title === 'Nova conversa' &&
    !c.draft.trim() &&
    !c.draftMedia?.length &&
    !c.flow &&
    !c.workspace?.pins?.length &&
    !c.workspace?.task &&
    !state.messages.some((m) => m.conversationId === c.id) &&
    !state.runs.some((r) => r.conversationId === c.id) &&
    !state.voiceSessions?.some((v) => v.conversationId === c.id) &&
    !state.entries?.some((e) => e.origin === c.id)
  );
}
export const savedChats = (state: State) => state.conversations.filter((c) => !isBlank(state, c));
