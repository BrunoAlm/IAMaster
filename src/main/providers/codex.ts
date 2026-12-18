import { join } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './process.js';
import { Rpc } from './jsonl.js';
import type { Connector, Snapshot, TurnRequest } from './types.js';
import type { Quota } from '../../shared/contracts.js';

export const CODEX_CHAT_CONFIG = {
  web_search: 'disabled',
  approval_policy: 'on-request',
  sandbox_mode: 'read-only',
  'features.shell_tool': false,
  'features.code_mode': false,
  'features.code_mode_host': false,
  'features.apps': false,
  'features.plugins': false,
  'features.remote_plugin': false,
  'features.hooks': false,
  'features.multi_agent': false,
  'agents.enabled': false,
  'features.computer_use': false,
  'features.browser_use': false,
  'features.view_image': false,
  'features.image_generation': false,
  'features.memories': false,
  'features.goals': false,
  'features.shell_snapshot': false,
  'features.tool_suggest': false,
  'skills.bundled.enabled': false,
  'skills.include_instructions': false,
  mcp_servers: {},
};
export function codexQuotas(data: any, now = Date.now()): Quota[] {
  const buckets = data.rateLimitsByLimitId
    ? Object.values(data.rateLimitsByLimitId)
    : data.rateLimits
      ? [data.rateLimits]
      : [];
  return buckets.flatMap((bucket: any) =>
    ['primary', 'secondary'].flatMap((window) => {
      const q = bucket[window];
      if (!q) return [];
      return [
        {
          bucket: bucket.limitId ?? 'codex',
          window: q.windowDurationMins ? `${q.windowDurationMins} min` : window,
          usedPercent: typeof q.usedPercent === 'number' ? q.usedPercent : null,
          resetsAt: typeof q.resetsAt === 'number' ? q.resetsAt * 1000 : null,
          observedAt: now,
          source: 'Codex App Server',
        },
      ];
    }),
  );
}
export class CodexConnector implements Connector {
  private rpc: Rpc | null = null;
  private ready: Promise<Rpc> | null = null;
  private loginId: string | null = null;
  constructor(readonly profile: string) {
    mkdirSync(profile, { recursive: true });
  }
  private client(): Promise<Rpc> {
    if (this.ready) return this.ready;
    // Credentials remain scoped to CODEX_HOME; do not copy the user's default auth.
    writeFileSync(
      join(this.profile, 'config.toml'),
      'cli_auth_credentials_store = "file"\nforced_login_method = "chatgpt"\n',
    );
    const args = Object.entries(CODEX_CHAT_CONFIG).flatMap(([key, value]) => [
      '-c',
      `${key}=${typeof value === 'string' ? JSON.stringify(value) : JSON.stringify(value)}`,
    ]);
    // TOML inline tables use '='; an empty table is valid in both syntaxes.
    const rpc = new Rpc(launch('codex', this.profile, [...args, 'app-server']));
    this.rpc = rpc;
    rpc.on('closed', () => {
      if (this.rpc === rpc) {
        this.ready = null;
        this.rpc = null;
      }
    });
    this.ready = rpc
      .call('initialize', {
        clientInfo: { name: 'iamaster', title: 'IAMaster', version: '0.1.0' },
        capabilities: { experimentalApi: false },
      })
      .then(() => {
        rpc.write({ method: 'initialized', params: {} });
        return rpc;
      })
      .catch((e) => {
        rpc.close();
        this.ready = null;
        throw e;
      });
    return this.ready;
  }
  async refresh(): Promise<Snapshot> {
    const rpc = await this.client();
    const result = await rpc.call('account/read', { refreshToken: false });
    const a = result.account;
    if (!a || a.type !== 'chatgpt')
      return { connected: false, identity: null, plan: null, models: [], quotas: [] };
    const models: Snapshot['models'] = [];
    let cursor: string | null = null;
    do {
      const page = await rpc.call('model/list', { cursor, limit: 100 });
      for (const m of page.data ?? [])
        if (!m.hidden) models.push({ id: m.model, name: m.displayName, source: 'provider' });
      cursor = page.nextCursor ?? null;
    } while (cursor);
    let quotas: Quota[] = [];
    try {
      quotas = codexQuotas(await rpc.call('account/rateLimits/read'));
    } catch {
      /* quota query is optional */
    }
    return { connected: true, identity: a.email ?? null, plan: a.planType ?? null, models, quotas };
  }
  async login() {
    const r = await (await this.client()).call('account/login/start', { type: 'chatgpt' });
    this.loginId = r.loginId ?? null;
    return r.authUrl ?? null;
  }
  async cancelLogin() {
    if (!this.loginId) return;
    const loginId = this.loginId;
    this.loginId = null;
    try {
      await (await this.client()).call('account/login/cancel', { loginId }, 5000);
    } catch {
      // Closing this isolated unauthenticated client also ends its callback listener.
      this.close();
    }
  }
  async logout() {
    await (await this.client()).call('account/logout');
    this.close();
  }
  async turn(request: TurnRequest) {
    const rpc = await this.client();
    request.signal.throwIfAborted();
    const options = {
      model: request.model,
      cwd: join(this.profile, 'workspace'),
      sandbox: 'read-only',
      approvalPolicy: 'on-request',
      config: CODEX_CHAT_CONFIG,
      baseInstructions:
        'Você é um assistente de conversa e brainstorm. Responda em português quando apropriado. Não use ferramentas nem acesse arquivos.',
    };
    const started = request.binding
      ? await rpc.call('thread/resume', { threadId: request.binding.sessionId, ...options })
      : await rpc.call('thread/start', options);
    if (started.model) request.onModel(started.model);
    const threadId: string = started.thread.id;
    request.onSession(threadId);
    request.signal.throwIfAborted();
    await new Promise<void>((resolve, reject) => {
      let turnId: string | null = null;
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        rpc.off('notification', event);
        rpc.off('closed', closed);
        request.signal.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolve();
      };
      const abort = () => {
        if (turnId) void rpc.call('turn/interrupt', { threadId, turnId }).catch(() => {});
        else rpc.close(); // In-flight start has an uncertain outcome; close this account process.
        finish(new Error('Resposta cancelada.'));
      };
      const closed = () =>
        finish(new Error('Conexão com Codex encerrada. Resultado incerto; não reenviado.'));
      const event = (method: string, p: any) => {
        if (method === 'account/rateLimits/updated') {
          request.onQuota(codexQuotas(p));
          return;
        }
        if (p.threadId !== threadId) return;
        if (method === 'turn/started') turnId = p.turn.id;
        if (turnId && p.turnId && p.turnId !== turnId) return;
        if (method === 'item/agentMessage/delta' && typeof p.delta === 'string')
          request.onText(p.delta);
        if (method === 'turn/completed')
          finish(
            p.turn.status === 'completed'
              ? undefined
              : new Error('Codex não concluiu a resposta. O texto parcial foi preservado.'),
          );
        if (method === 'error' && !p.willRetry)
          finish(new Error('Codex reportou uma falha. Verifique a conexão ou reconecte a conta.'));
      };
      const timer = setTimeout(() => {
        rpc.close();
        finish(new Error('Tempo máximo excedido. Resultado incerto; tente novamente manualmente.'));
      }, 5 * 60_000);
      rpc.on('notification', event);
      rpc.on('closed', closed);
      request.signal.addEventListener('abort', abort, { once: true });
      void rpc
        .call('turn/start', {
          threadId,
          model: request.model,
          input: [{ type: 'text', text: request.text }],
        })
        .then((r) => {
          turnId = r.turn.id;
          if (request.signal.aborted) abort();
        })
        .catch((e) => finish(e));
    });
  }
  close() {
    this.rpc?.close();
    this.rpc = null;
    this.ready = null;
  }
}
