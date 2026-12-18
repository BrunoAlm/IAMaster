import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { capture, launch } from './process.js';
import { JsonLines } from './jsonl.js';
import type { Connector, Snapshot, TurnRequest } from './types.js';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { Quota } from '../../shared/contracts.js';

export const CLAUDE_CHAT_ARGS = [
  '--safe-mode',
  '--restricted',
  '--print',
  '--verbose',
  '--output-format',
  'stream-json',
  '--input-format',
  'stream-json',
  '--include-partial-messages',
  '--tools',
  '',
  '--strict-mcp-config',
  '--mcp-config',
  '{"mcpServers":{}}',
  '--disable-slash-commands',
  '--permission-mode',
  'dontAsk',
  '--permission-prompts',
  'none',
  '--setting-sources',
  '',
  '--settings',
  '{"disableAllHooks":true,"enabledPlugins":{},"forceLoginMethod":"claudeai"}',
];
export function claudeQuota(event: any): Quota[] {
  const info = event.rate_limit_info;
  if (!info) return [];
  return [
    {
      bucket: info.rateLimitType ?? 'claude',
      window: info.rateLimitType ?? 'Não informada',
      usedPercent: typeof info.utilization === 'number' ? info.utilization * 100 : null,
      resetsAt: typeof info.resetsAt === 'number' ? info.resetsAt * 1000 : null,
      observedAt: Date.now(),
      source: 'Claude Code rate_limit_event',
      blocked: info.status === 'rejected',
    },
  ];
}
export class ClaudeConnector implements Connector {
  private active = new Set<ChildProcessWithoutNullStreams>();
  constructor(readonly profile: string) {
    mkdirSync(profile, { recursive: true });
  }
  async refresh(): Promise<Snapshot> {
    const { stdout } = await capture('claude', this.profile, ['auth', 'status', '--json']);
    let data: any;
    try {
      data = JSON.parse(stdout);
    } catch {
      throw new Error('Resposta de autenticação do Claude incompatível.');
    }
    return {
      connected: data.loggedIn === true && data.authMethod === 'claude.ai',
      identity: data.email ?? null,
      plan: data.subscriptionType ?? null,
      models: [],
      quotas: [],
    };
  }
  // Official login may require a visible terminal to paste the browser code.
  async login(): Promise<string | null> {
    return null;
  }
  async logout() {
    const result = await capture('claude', this.profile, ['auth', 'logout']);
    if (result.code !== 0) throw new Error('Claude não confirmou o logout.');
  }
  async turn(request: TurnRequest) {
    request.signal.throwIfAborted();
    const sessionId = request.binding?.sessionId ?? randomUUID();
    const p = launch('claude', this.profile, [
      ...CLAUDE_CHAT_ARGS,
      '--model',
      request.model,
      ...(request.binding ? ['--resume', sessionId] : ['--session-id', sessionId]),
    ]);
    this.active.add(p);
    await new Promise<void>((resolve, reject) => {
      const decoder = new JsonLines();
      let done = false;
      let resultSeen = false;
      let streamed = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        request.signal.removeEventListener('abort', abort);
        this.active.delete(p);
        p.kill();
        if (error) reject(error);
        else resolve();
      };
      const abort = () => finish(new Error('Resposta cancelada.'));
      const timer = setTimeout(
        () => finish(new Error('Claude excedeu o tempo máximo. Resultado incerto; não reenviado.')),
        5 * 60_000,
      );
      request.signal.addEventListener('abort', abort, { once: true });
      p.stdout.setEncoding('utf8');
      p.stderr.resume();
      p.on('error', () => finish(new Error('Não foi possível iniciar o cliente Claude.')));
      p.stdin.on('error', () => finish(new Error('Conexão com Claude encerrada.')));
      p.on('close', () => {
        if (!resultSeen)
          finish(
            new Error(
              'Claude encerrou sem confirmar a resposta. Reconecte ou tente novamente manualmente.',
            ),
          );
      });
      p.stdout.on('data', (chunk: string) => {
        try {
          for (const value of decoder.push(chunk)) {
            const e = value as any;
            if (done) break;
            if (e.type === 'system' && e.subtype === 'init') {
              if ((e.tools?.length ?? 0) > 0 || (e.mcp_servers?.length ?? 0) > 0)
                throw new Error('Cliente expôs ferramentas; execução bloqueada.');
              request.onSession(e.session_id ?? sessionId);
              if (e.model) request.onModel(e.model);
            }
            if (
              e.type === 'stream_event' &&
              e.event?.type === 'content_block_delta' &&
              e.event.delta?.type === 'text_delta'
            ) {
              streamed = true;
              request.onText(e.event.delta.text);
            }
            if (e.type === 'assistant') {
              if (e.message?.model) request.onModel(e.message.model);
              if (!streamed)
                for (const b of e.message?.content ?? [])
                  if (b.type === 'text') request.onText(b.text);
            }
            if (e.type === 'rate_limit_event') request.onQuota(claudeQuota(e));
            if (e.type === 'result') {
              resultSeen = true;
              if (e.is_error || e.subtype !== 'success')
                finish(
                  new Error(
                    'Claude não concluiu a resposta. Verifique autenticação, modelo e limites da conta.',
                  ),
                );
              else finish();
            }
          }
        } catch (error) {
          finish(error instanceof Error ? error : new Error('Evento Claude inválido.'));
        }
      });
      p.stdin.end(
        JSON.stringify({
          type: 'user',
          message: { role: 'user', content: [{ type: 'text', text: request.text }] },
        }) + '\n',
      );
    });
  }
  close() {
    for (const p of this.active) p.kill();
    this.active.clear();
  }
}
