import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { Store } from './store.js';
import { ChatService } from './service.js';
import { CodexConnector } from './providers/codex.js';
import { ClaudeConnector } from './providers/claude.js';
import { executable, stopClients } from './providers/process.js';
import { validateCommand } from './validation.js';
import { LoginManager, type LoginHandle } from './login.js';
import type { Reply } from '../shared/contracts.js';

const dataRoot = process.argv[2];
const store = new Store(join(dataRoot, 'iamaster.db'));
const ids = store.state().accounts.map((a) => a.id);
for (const a of store.state().accounts) store.saveAccount({ ...a, connected: false });
const service = new ChatService(store, (a) => {
  const profile = join(dataRoot, 'profiles', a.id);
  return a.provider === 'codex' ? new CodexConnector(profile) : new ClaudeConnector(profile);
});
const terminalLogins = new Set<ReturnType<typeof spawn>>();
function stopTerminal(p: ReturnType<typeof spawn>): Promise<void> {
  if (p.exitCode !== null || p.killed) return Promise.resolve();
  return new Promise((done) => {
    if (process.platform === 'win32' && p.pid) {
      const killer = spawn('taskkill.exe', ['/PID', String(p.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      killer.once('error', () => {
        p.kill();
        done();
      });
      killer.once('close', () => done());
    } else {
      p.kill();
      done();
    }
  });
}
const quotePS = (value: string) => "'" + value.replaceAll("'", "''") + "'";
async function beginLogin(a: ReturnType<Store['account']>): Promise<LoginHandle> {
  if (a.provider === 'codex') {
    const connector = service.connector(a);
    const url = await connector.login();
    if (!url) throw new Error('O cliente não retornou a página de login.');
    return {
      url,
      cancel: () =>
        connector.cancelLogin ? connector.cancelLogin() : Promise.resolve(connector.close()),
    };
  }
  if (process.platform !== 'win32')
    throw new Error('O fluxo de login assistido desta versão exige Windows.');
  const profile = join(dataRoot, 'profiles', a.id);
  mkdirSync(profile, { recursive: true });
  const script = join(profile, 'login.ps1');
  writeFileSync(
    script,
    '\uFEFF' +
      [
        "$ErrorActionPreference = 'Stop'",
        "Get-ChildItem Env: | Where-Object { $_.Name -match '^(OPENAI|ANTHROPIC|CLAUDE|CODEX)_|^ELECTRON_' } | Remove-Item",
        `$env:CLAUDE_CONFIG_DIR = ${quotePS(profile)}`,
        `Set-Location -LiteralPath ${quotePS(profile)}`,
        `& ${quotePS(executable('claude'))} auth login --claudeai`,
        "Write-Host 'Volte ao IAMaster e clique em Atualizar conexão.'",
      ].join('\r\n'),
    'utf8',
  );
  const p = spawn('powershell.exe', ['-NoProfile', '-NoExit', '-File', script], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  });
  terminalLogins.add(p);
  p.once('exit', () => terminalLogins.delete(p));
  p.unref();
  await new Promise<void>((done, reject) => {
    p.once('spawn', done);
    p.once('error', () => {
      terminalLogins.delete(p);
      reject(new Error('Não foi possível abrir o terminal de login.'));
    });
  });
  return { url: null, cancel: () => stopTerminal(p) };
}
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function publishChange() {
  if (notifyTimer || !process.connected) return;
  notifyTimer = setTimeout(() => {
    notifyTimer = null;
    if (process.connected) process.send?.({ type: 'changed' });
  }, 60);
}
const logins = new LoginManager({
  account: (id) => store.account(id),
  begin: beginLogin,
  refresh: (id) => service.refresh(id),
  changed: publishChange,
});
service.on('change', publishChange);
function reply(id: number, value: Reply & { authUrl?: string }) {
  if (!process.connected) return;
  process.send?.({
    id,
    reply: value.ok ? { ...value, state: { ...value.state, login: logins.snapshot() } } : value,
  });
}
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  await logins.close();
  if (notifyTimer) clearTimeout(notifyTimer);
  await Promise.all([...terminalLogins].map(stopTerminal));
  await service.shutdown();
  stopClients();
  store.close();
  process.exit(0);
}
process.on('message', async (message: any) => {
  if (message.shutdown) {
    await shutdown();
    return;
  }
  if (stopping) return;
  try {
    const c = validateCommand(message.command);
    if (c.type === 'account.login') {
      await logins.start(c.id);
      reply(message.id, { ok: true, state: store.state() });
      return;
    }
    if (c.type === 'account.login.cancel') {
      await logins.cancel(c.id);
      reply(message.id, { ok: true, state: store.state() });
      return;
    }
    if (c.type === 'account.login.copy' || c.type === 'account.login.open') {
      reply(message.id, { ok: true, state: store.state(), authUrl: logins.url(c.id) });
      return;
    }
    if (c.type === 'account.logout' && logins.snapshot()?.accountId === c.id)
      throw new Error('Cancele ou conclua o login antes de desconectar.');
    reply(message.id, await service.command(c));
  } catch (error) {
    if (process.connected)
      process.send?.({
        id: message.id,
        reply: {
          ok: false,
          error: error instanceof Error ? error.message : 'Operação não concluída.',
        },
      });
  }
});
process.on('disconnect', () => {
  void shutdown();
});
for (const id of ids) void service.refresh(id);
