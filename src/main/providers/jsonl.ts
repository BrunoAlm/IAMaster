import { EventEmitter } from 'node:events';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';

/** Incremental UTF-8 JSONL decoder. Unknown fields/events are left to each adapter. */
export class JsonLines {
  private pending = '';
  push(chunk: string): unknown[] {
    this.pending += chunk;
    if (this.pending.length > 8_000_000)
      throw new Error('Evento do cliente excedeu o limite de tamanho.');
    const lines = this.pending.split('\n');
    this.pending = lines.pop()!;
    return lines.filter((s) => s.trim()).map((s) => JSON.parse(s));
  }
}
export class Rpc extends EventEmitter {
  private sequence = 0;
  private pending = new Map<
    number,
    { resolve(value: any): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }
  >();
  constructor(readonly process: ChildProcessWithoutNullStreams) {
    super();
    const decoder = new JsonLines();
    process.stdout.setEncoding('utf8');
    process.stderr.resume();
    process.stdout.on('data', (data: string) => {
      try {
        for (const item of decoder.push(data)) this.receive(item as any);
      } catch {
        this.fail(new Error('Protocolo JSON do cliente incompatível.'));
        process.kill();
      }
    });
    process.stdin.on('error', () => this.fail(new Error('Canal do cliente encerrado.')));
    process.on('error', () => this.fail(new Error('Falha ao iniciar cliente oficial.')));
    process.on('close', () => this.fail(new Error('Processo do cliente encerrado.')));
  }
  private receive(m: any) {
    if (m.id !== undefined && !m.method) {
      const p = this.pending.get(m.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(m.id);
      if (m.error)
        p.reject(
          new Error(
            'O cliente recusou a operação. Verifique login e compatibilidade do protocolo.',
          ),
        );
      else p.resolve(m.result);
    } else if (m.method && m.id !== undefined) {
      // No host-side tools, approvals or token management are exposed.
      this.write({
        id: m.id,
        error: { code: -32601, message: 'IAMaster does not allow tools or host requests.' },
      });
    } else if (m.method) this.emit('notification', m.method, m.params ?? {});
  }
  private fail(error: Error) {
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    this.pending.clear();
    this.emit('closed', error);
  }
  write(value: unknown) {
    if (!this.process.stdin.destroyed) this.process.stdin.write(JSON.stringify(value) + '\n');
  }
  call(method: string, params: unknown = {}, timeout = 30_000): Promise<any> {
    if (this.process.exitCode !== null || this.process.killed)
      return Promise.reject(new Error('Cliente encerrado. Reconecte a conta.'));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Tempo de resposta excedido. Resultado incerto; não reenviado.'));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.write({ id, method, params });
    });
  }
  close() {
    this.process.kill();
  }
}
