import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, delimiter, resolve, basename } from 'node:path';
import type { Provider } from '../../shared/contracts.js';

const children = new Set<ChildProcessWithoutNullStreams>();
export function stopClients() {
  for (const child of children) child.kill();
}

export function executable(provider: Provider): string {
  const override = process.env[`IAMASTER_${provider.toUpperCase()}_BIN`];
  if (override) {
    if (
      !existsSync(override) ||
      (process.platform === 'win32' && !override.toLowerCase().endsWith('.exe'))
    )
      throw new Error('Configure um executável nativo válido do cliente oficial.');
    return resolve(override);
  }
  const name = `${provider}${process.platform === 'win32' ? '.exe' : ''}`;
  const candidates = (process.env.PATH ?? '').split(delimiter).map((p) => join(p, name));
  if (provider === 'claude' && process.env.USERPROFILE)
    candidates.unshift(join(process.env.USERPROFILE, '.local', 'bin', name));
  if (provider === 'codex' && process.env.APPDATA) {
    const root = join(process.env.APPDATA, 'npm', 'node_modules', '@openai', 'codex');
    const vendorRoots = [join(root, 'vendor')];
    const packages = join(root, 'node_modules', '@openai');
    if (existsSync(packages))
      for (const p of readdirSync(packages).filter((p) => p.startsWith('codex-win32-')))
        vendorRoots.push(join(packages, p, 'vendor'));
    for (const vendor of vendorRoots)
      if (existsSync(vendor))
        for (const target of readdirSync(vendor)) {
          candidates.push(join(vendor, target, 'bin', name), join(vendor, target, 'codex', name));
        }
  }
  const found = candidates.find((p) => existsSync(p));
  if (!found)
    throw new Error(
      `Cliente ${provider} não encontrado. Instale o cliente oficial ou configure IAMASTER_${provider.toUpperCase()}_BIN.`,
    );
  return found;
}

export function profileEnvironment(provider: Provider, profile: string): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(OPENAI|ANTHROPIC|CLAUDE|CODEX)_/i.test(key) || /^ELECTRON_/i.test(key)) delete env[key];
  }
  env[provider === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR'] = profile;
  if (provider === 'claude') {
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
    env.CLAUDE_CODE_DISABLE_AUTO_MEMORY = '1';
  }
  return env;
}
export function launch(
  provider: Provider,
  profile: string,
  args: string[],
): ChildProcessWithoutNullStreams {
  const cwd = join(profile, 'workspace');
  mkdirSync(cwd, { recursive: true });
  const child = spawn(executable(provider), args, {
    cwd,
    env: profileEnvironment(provider, profile),
    shell: false,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  children.add(child);
  child.once('close', () => children.delete(child));
  return child;
}
export async function capture(
  provider: Provider,
  profile: string,
  args: string[],
  timeout = 20_000,
): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolveResult, reject) => {
    const p = launch(provider, profile, args);
    let stdout = '';
    let finished = false;
    const timer = setTimeout(() => {
      p.kill();
      reject(new Error(`O cliente ${provider} não respondeu a tempo.`));
    }, timeout);
    p.stdout.on('data', (data) => {
      stdout += data;
      if (stdout.length > 2_000_000) {
        p.kill();
      }
    });
    p.stderr.resume();
    p.stdin.end();
    p.once('error', () => {
      clearTimeout(timer);
      reject(new Error(`Não foi possível iniciar ${basename(executable(provider))}.`));
    });
    p.once('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolveResult({ code, stdout });
    });
  });
}
