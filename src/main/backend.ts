import { fork, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, delimiter } from 'node:path';
import { EventEmitter } from 'node:events';
import type { Command, Reply } from '../shared/contracts.js';
import { diagnostic } from './diagnostics.js';

// Keep the service independent of Electron's Node ABI and optional SQLite binding.
export class Backend extends EventEmitter {
  private child: ChildProcess;
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve(value: Reply & { authUrl?: string }): void;
      reject(error: Error): void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  constructor(host: string, dataRoot: string, resourcesRoot: string) {
    super();
    const candidates = [
      process.env.IAMASTER_NODE_BIN,
      join(resourcesRoot, 'runtime', 'node.exe'),
      ...(process.env.PATH ?? '')
        .split(delimiter)
        .map((p) => join(p, process.platform === 'win32' ? 'node.exe' : 'node')),
    ];
    const node = candidates.find((p): p is string => !!p && existsSync(p));
    if (!node)
      throw new Error(
        'Runtime Node 22.16+ não encontrado. Instale Node para desenvolvimento ou provisione runtime/node.exe no pacote.',
      );
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    this.child = fork(host, [dataRoot], {
      execPath: node,
      cwd: dataRoot,
      env,
      ...{ windowsHide: true },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    this.child.on('message', (message: any) => {
      if (message.type === 'changed') {
        this.emit('change');
        return;
      }
      const p = this.pending.get(message.id);
      if (!p) return;
      clearTimeout(p.timer);
      this.pending.delete(message.id);
      p.resolve(message.reply);
    });
    const closed = () => {
      for (const p of this.pending.values()) {
        clearTimeout(p.timer);
        p.reject(
          new Error('O serviço local encerrou. Reinicie o IAMaster; o histórico foi preservado.'),
        );
      }
      this.pending.clear();
    };
    this.child.on('error', closed);
    this.child.on('exit', closed);
    this.child.on('error', () => diagnostic('host_spawn_failed'));
    this.child.on('exit', (code) => diagnostic('host_exit', { exitCode: code ?? undefined }));
  }
  command(command: Command): Promise<Reply & { authUrl?: string }> {
    if (!this.child.connected) return Promise.reject(new Error('Serviço local indisponível.'));
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new Error(
            'O serviço local não confirmou a operação. Não repita um envio sem verificar o histórico.',
          ),
        );
      }, 40_000);
      this.pending.set(id, { resolve, reject, timer });
      this.child.send({ id, command });
    });
  }
  async shutdown() {
    if (!this.child.connected) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill();
        resolve();
      }, 5000);
      this.child.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      this.child.send({ shutdown: true });
    });
  }
}
