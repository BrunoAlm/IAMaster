import type { Command } from '../shared/contracts.js';
function record(v: unknown): asserts v is Record<string, any> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Operação inválida.');
}
function str(v: unknown, max = 200, empty = false): asserts v is string {
  if (typeof v !== 'string' || v.length > max || (!empty && !v.trim()))
    throw new Error('Texto inválido.');
}
function id(v: unknown) {
  str(v, 36);
  if (!/^[a-f0-9-]{36}$/i.test(v as string)) throw new Error('Identificador inválido.');
}
function provider(v: unknown) {
  if (v !== 'claude' && v !== 'codex') throw new Error('Provedor inválido.');
}
export function validateCommand(value: unknown): Command {
  record(value);
  const c = value;
  switch (c.type) {
    case 'state':
    case 'conversation.create':
      break;
    case 'account.create':
      record(c.input);
      provider(c.input.provider);
      str(c.input.name, 80);
      break;
    case 'account.refresh':
    case 'account.login':
    case 'account.login.copy':
    case 'account.login.open':
    case 'account.login.cancel':
    case 'account.logout':
    case 'conversation.delete':
    case 'cancel':
      id(c.id);
      break;
    case 'account.patch':
      id(c.id);
      record(c.patch);
      if (
        Object.keys(c.patch).some(
          (k) => !['paused', 'priority', 'group', 'manualModel'].includes(k),
        )
      )
        throw new Error('Configuração inválida.');
      if (c.patch.paused !== undefined && typeof c.patch.paused !== 'boolean')
        throw new Error('Pausa inválida.');
      if (
        c.patch.priority !== undefined &&
        (!Number.isInteger(c.patch.priority) || Math.abs(c.patch.priority) > 100)
      )
        throw new Error('Prioridade inválida.');
      if (c.patch.group !== undefined && c.patch.group !== null) str(c.patch.group, 80, true);
      if (c.patch.manualModel !== undefined) {
        str(c.patch.manualModel, 120);
        if (!/^claude-[a-z0-9][a-z0-9.-]+$/.test(c.patch.manualModel))
          throw new Error('Informe o ID completo do modelo Claude, começando com claude-.');
      }
      break;
    case 'conversation.draft':
      id(c.id);
      str(c.text, 100_000, true);
      break;
    case 'conversation.rename':
      id(c.id);
      str(c.title, 120);
      break;
    case 'conversation.select':
      id(c.id);
      record(c.selection);
      provider(c.selection.provider);
      str(c.selection.model, 120, true);
      if (c.selection.accountId !== null) id(c.selection.accountId);
      break;
    case 'send':
      record(c.input);
      id(c.input.conversationId);
      str(c.input.text, 100_000);
      if (c.input.confirmTransfer !== undefined && typeof c.input.confirmTransfer !== 'boolean')
        throw new Error('Confirmação inválida.');
      break;
    default:
      throw new Error('Operação desconhecida.');
  }
  return value as Command;
}
