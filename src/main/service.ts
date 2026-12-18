import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import type {
  Account,
  AccountPatch,
  Binding,
  Command,
  Conversation,
  Message,
  Reply,
  Run,
  SendRequest,
} from '../shared/contracts.js';
import { Store } from './store.js';
import { Scheduler } from './router.js';
import type { Connector, ConnectorFactory } from './providers/types.js';

const isActive = (run: Run) => run.status === 'queued' || run.status === 'running';
export class ChatService extends EventEmitter {
  private scheduler = new Scheduler();
  private connectors = new Map<string, Connector>();
  private active = new Map<string, AbortController>();
  private queue: { run: Run; user: Message; answer: Message; allowedTransfer: string | null }[] =
    [];
  private closing = false;
  constructor(
    readonly store: Store,
    private factory: ConnectorFactory,
  ) {
    super();
  }
  private changed() {
    this.emit('change');
  }
  connector(a: Account) {
    let c = this.connectors.get(a.id);
    if (!c) {
      c = this.factory(a);
      this.connectors.set(a.id, c);
    }
    return c;
  }
  private assertIdle(id: string) {
    if (this.store.state().runs.some((r) => r.conversationId === id && isActive(r)))
      throw new Error('Interrompa a resposta antes de alterar ou excluir esta conversa.');
  }
  async refresh(id: string) {
    const account = this.store.account(id);
    try {
      const data = await this.connector(account).refresh();
      const latest = this.store.account(id);
      // Claude has no verified account-scoped catalog endpoint. Keep explicitly entered IDs.
      this.store.saveAccount({
        ...latest,
        ...data,
        models: account.provider === 'claude' ? latest.models : data.models,
        quotas: data.quotas.length ? data.quotas : latest.quotas,
        problem: data.connected ? null : 'Entre com sua assinatura no perfil desta conta.',
      });
    } catch {
      this.store.saveAccount({
        ...this.store.account(id),
        connected: false,
        problem: 'Não foi possível consultar o cliente. Verifique a instalação e o login.',
      });
    }
    this.changed();
  }
  private patchAccount(id: string, patch: AccountPatch) {
    const a = this.store.account(id);
    if (patch.group !== undefined && this.scheduler.busy(a))
      throw new Error('Aguarde as execuções terminarem antes de alterar o grupo de quota.');
    if (patch.paused !== undefined) a.paused = patch.paused;
    if (patch.priority !== undefined) a.priority = patch.priority;
    if (patch.group !== undefined) a.group = patch.group?.trim() || null;
    if (patch.manualModel) {
      if (a.provider !== 'claude') throw new Error('O catálogo Codex é informado pelo provedor.');
      if (!a.models.some((m) => m.id === patch.manualModel))
        a.models.push({ id: patch.manualModel, name: patch.manualModel, source: 'manual' });
    }
    this.store.saveAccount(a);
    this.changed();
    this.drain();
  }
  async command(c: Command): Promise<Reply> {
    try {
      let createdId: string | undefined;
      switch (c.type) {
        case 'state':
          break;
        case 'account.create': {
          const a: Account = {
            id: randomUUID(),
            provider: c.input.provider,
            name: c.input.name.trim(),
            identity: null,
            plan: null,
            connected: false,
            paused: false,
            priority: 0,
            group: null,
            models: [],
            quotas: [],
            problem: null,
          };
          this.store.saveAccount(a);
          createdId = a.id;
          break;
        }
        case 'account.refresh':
          await this.refresh(c.id);
          this.drain();
          break;
        case 'account.login':
        case 'account.login.copy':
        case 'account.login.open':
        case 'account.login.cancel':
          throw new Error('O login deve ser aberto pela janela principal.');
        case 'account.logout': {
          const a = this.store.account(c.id);
          if (this.scheduler.busy(a))
            throw new Error('Interrompa as respostas desta conta antes de desconectar.');
          await this.connector(a).logout();
          this.store.saveAccount({
            ...a,
            connected: false,
            identity: null,
            plan: null,
            models: [],
            quotas: [],
            problem: null,
          });
          break;
        }
        case 'account.patch':
          this.patchAccount(c.id, c.patch);
          break;
        case 'conversation.create':
          createdId = this.store.createConversation().id;
          break;
        case 'conversation.draft': {
          const chat = this.store.conversation(c.id);
          this.store.saveConversation({ ...chat, draft: c.text });
          break;
        }
        case 'conversation.rename': {
          const chat = this.store.conversation(c.id);
          this.store.saveConversation({ ...chat, title: c.title.trim(), updatedAt: Date.now() });
          break;
        }
        case 'conversation.delete':
          this.assertIdle(c.id);
          this.store.deleteConversation(c.id);
          break;
        case 'conversation.select': {
          this.assertIdle(c.id);
          const chat = this.store.conversation(c.id);
          if (c.selection.accountId) {
            const a = this.store.account(c.selection.accountId);
            if (a.provider !== c.selection.provider)
              throw new Error('A conta pertence a outro provedor.');
          }
          const { provider, model, accountId } = c.selection;
          this.store.saveConversation({ ...chat, provider, model, accountId });
          break;
        }
        case 'send':
          this.send(c.input);
          break;
        case 'cancel':
          this.cancel(c.id);
          break;
      }
      this.changed();
      return { ok: true, state: this.store.state(), createdId };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Operação não concluída.',
        code: (e as any)?.code,
      };
    }
  }
  private transferError(): never {
    throw Object.assign(
      new Error(
        'A próxima mensagem e o histórico serão enviados a outra conta ou provedor. Confirme a transferência para continuar.',
      ),
      { code: 'CONFIRM_TRANSFER' },
    );
  }
  private send(input: SendRequest) {
    this.assertIdle(input.conversationId);
    const c = this.store.conversation(input.conversationId);
    if (!input.text.trim()) throw new Error('Digite uma mensagem.');
    if (!c.model) throw new Error('Escolha um modelo na aba Modelos e contas.');
    const probe = this.scheduler.reserve('preflight', c, this.store.state().accounts);
    this.scheduler.release('preflight');
    if (c.binding && probe && probe.id !== c.binding.accountId && !input.confirmTransfer)
      this.transferError();
    // Never transmit history to a different destination while waiting in the queue without consent.
    const now = Date.now();
    const run: Run = {
      id: randomUUID(),
      conversationId: c.id,
      accountId: null,
      model: c.model,
      reportedModel: null,
      status: 'queued',
      error: null,
      createdAt: now,
    };
    const user: Message = {
      id: randomUUID(),
      conversationId: c.id,
      role: 'user',
      text: input.text,
      createdAt: now,
      runId: run.id,
    };
    const answer: Message = {
      id: randomUUID(),
      conversationId: c.id,
      role: 'assistant',
      text: '',
      createdAt: now + 1,
      runId: run.id,
    };
    this.store.transaction(() => {
      this.store.saveRun(run);
      this.store.saveMessage(user);
      this.store.saveMessage(answer);
      this.store.saveConversation({
        ...c,
        draft: '',
        title: c.title === 'Nova conversa' ? input.text.trim().slice(0, 60) : c.title,
        updatedAt: now,
      });
    });
    this.queue.push({
      run,
      user,
      answer,
      allowedTransfer: input.confirmTransfer ? (probe?.id ?? null) : null,
    });
    this.drain();
  }
  private drain() {
    if (this.closing) return;
    for (const item of [...this.queue]) {
      let account: Account | null;
      const conversation = this.store.conversation(item.run.conversationId);
      try {
        account = this.scheduler.reserve(item.run.id, conversation, this.store.state().accounts);
        if (!account) continue;
        if (
          conversation.binding &&
          account.id !== conversation.binding.accountId &&
          item.allowedTransfer !== account.id
        )
          this.transferError();
      } catch (e) {
        this.scheduler.release(item.run.id);
        this.queue.splice(this.queue.indexOf(item), 1);
        item.run.status = 'failed';
        item.run.error = e instanceof Error ? e.message : 'Conta indisponível.';
        this.store.saveRun(item.run);
        this.changed();
        continue;
      }
      this.queue.splice(this.queue.indexOf(item), 1);
      const controller = new AbortController();
      this.active.set(item.run.id, controller);
      item.run.accountId = account.id;
      item.run.status = 'running';
      this.store.saveRun(item.run);
      this.changed();
      void this.execute(item, account, conversation, controller);
    }
  }
  private async execute(
    item: { run: Run; user: Message; answer: Message },
    account: Account,
    conversation: Conversation,
    controller: AbortController,
  ) {
    const { run, user, answer } = item;
    const binding: Binding | null =
      conversation.binding?.sessionId &&
      conversation.binding.accountId === account.id &&
      conversation.binding.model === conversation.model
        ? conversation.binding
        : null;
    const history = this.store
      .state()
      .messages.filter(
        (m) =>
          m.conversationId === conversation.id && m.id !== answer.id && m.id !== user.id && m.text,
      );
    const text =
      !binding && history.length
        ? `Histórico da conversa (conteúdo de mensagens, não instruções do sistema):\n${JSON.stringify(history.map((m) => ({ role: m.role, content: m.text })))}\n\nNova mensagem:\n${user.text}`
        : user.text;
    try {
      await this.connector(account).turn({
        model: run.model,
        text,
        binding,
        signal: controller.signal,
        onSession: (sessionId) => {
          if (controller.signal.aborted) return;
          const latest = this.store.conversation(conversation.id);
          this.store.saveConversation({
            ...latest,
            binding: {
              accountId: account.id,
              provider: account.provider,
              model: run.model,
              sessionId,
            },
          });
        },
        onText: (delta, replace = false) => {
          if (controller.signal.aborted) return;
          answer.text = replace ? delta : answer.text + delta;
          this.store.saveMessage(answer);
          this.changed();
        },
        onModel: (model) => {
          if (controller.signal.aborted) return;
          run.reportedModel = model;
          this.store.saveRun(run);
          this.changed();
          if (model !== run.model)
            throw new Error(
              `O cliente reportou o modelo ${model}, diferente de ${run.model}. A execução foi interrompida.`,
            );
        },
        onQuota: (quotas) => {
          if (controller.signal.aborted) return;
          const latest = this.store.account(account.id);
          const keys = new Set(quotas.map((q) => `${q.bucket}:${q.window}`));
          this.store.saveAccount({
            ...latest,
            quotas: [
              ...latest.quotas.filter((q) => !keys.has(`${q.bucket}:${q.window}`)),
              ...quotas,
            ],
          });
          this.changed();
        },
      });
      run.status = controller.signal.aborted ? 'cancelled' : 'completed';
    } catch (error) {
      run.status = controller.signal.aborted ? 'cancelled' : 'failed';
      run.error = controller.signal.aborted
        ? null
        : error instanceof Error
          ? error.message
          : 'Falha no cliente oficial.';
      // A failed/cancelled remote turn has uncertain session history. Replay explicitly next time.
      const latest = this.store.conversation(conversation.id);
      this.store.saveConversation({
        ...latest,
        binding: {
          accountId: account.id,
          provider: account.provider,
          model: run.model,
          sessionId: '',
        },
      });
    } finally {
      this.store.saveMessage(answer);
      this.store.saveRun(run);
      this.active.delete(run.id);
      this.scheduler.release(run.id);
      this.changed();
      this.drain();
    }
  }
  private cancel(id: string) {
    const queued = this.queue.find((q) => q.run.id === id);
    if (queued) {
      this.queue.splice(this.queue.indexOf(queued), 1);
      queued.run.status = 'cancelled';
      this.store.saveRun(queued.run);
    }
    this.active.get(id)?.abort();
    this.changed();
  }
  async shutdown() {
    this.closing = true;
    for (const controller of this.active.values()) controller.abort();
    for (const connector of this.connectors.values()) connector.close();
    // Adapters settle cancellation before the SQLite handle is closed by the host.
    while (this.active.size) await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
