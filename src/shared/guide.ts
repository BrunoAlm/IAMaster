import type { State } from './contracts.js';

const divider = '\n\nMensagem do usuário:\n';
export function guidePrefix(model: string) {
  return 'Instalação guiada de ' + model + ' via Ollama no IAMaster para Windows.';
}
export function userQuestion(text: string) {
  const split = text.indexOf(divider);
  return text.startsWith('Instalação guiada de ') && split >= 0
    ? text.slice(split + divider.length)
    : text;
}

// Only resume an installation thread with its original provider, subscription and local target.
export function guideThread(state: State, accountId: string, assistant: string, target: string) {
  const candidates = new Set(
    state.conversations
      .filter((c) => c.accountId === accountId && c.model === assistant && c.provider !== 'ollama')
      .map((c) => c.id),
  );
  const first = new Set<string>();
  let id: string | undefined;
  for (const m of state.messages) {
    if (m.role !== 'user' || !candidates.has(m.conversationId) || first.has(m.conversationId))
      continue;
    first.add(m.conversationId);
    if (!m.text.startsWith(guidePrefix(target)) || !m.text.includes(divider)) continue;
    const original = state.runs.find((run) => run.id === m.runId);
    if (
      original &&
      original.conversationId === m.conversationId &&
      original.model === assistant &&
      (!original.accountId || original.accountId === accountId)
    )
      id = m.conversationId;
  }
  return id;
}
export function guidePrompt(target: string, summary: string, question: string) {
  return (
    guidePrefix(target) +
    ' ' +
    summary +
    ' Você é o assistente de instalação do IAMaster. Responda em português, de forma breve, à mensagem abaixo. Tire dúvidas sobre uso, hardware e alternativas. Para pedidos de instalação, avalie os requisitos. Se for adequado, informe que o IAMaster fará o download quando o usuário confirmar no cartão de instalação. Apenas o modelo selecionado pode ser baixado. Para outro, peça para mudar a seleção. Se o Ollama não estiver conectado, explique como baixar, abrir e clicar em Atualizar. Nunca execute comandos, simule progresso ou diga que instalou algo. Considere o estado atual informado acima.' +
    divider +
    question
  );
}
