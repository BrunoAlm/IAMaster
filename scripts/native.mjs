import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const env = { ...process.env };
// Windows names are case insensitive; a plain JS object must not contain both Path and PATH.
for (const key of Object.keys(env)) if (key.toLowerCase() === 'path') delete env[key];
env.PATH = process.env.PATH ?? '';
const localCargo = join(root, '.utmp', 'cargo');
if (existsSync(join(localCargo, 'bin', 'cargo.exe'))) {
  env.CARGO_HOME = localCargo;
  env.RUSTUP_HOME = join(root, '.utmp', 'rustup');
  env.PATH = join(localCargo, 'bin') + delimiter + (env.PATH ?? '');
}
const mode = process.argv[2];
const web = {
  'web:build': [['typescript', 'bin/tsc', '--noEmit'], ['vite', 'bin/vite.js', 'build']],
  'web:dev': [['vite', 'bin/vite.js', '--host', '127.0.0.1', '--port', '1420', '--strictPort']],
  typecheck: [['typescript', 'bin/tsc', '--noEmit']],
  'legacy:test': [['typescript', 'bin/tsc', '-p', 'tsconfig.main.json'], ['tsx', 'dist/cli.mjs', '--test', ...readdirSync(join(root, 'tests')).filter((name) => name.endsWith('.test.ts')).map((name) => join('tests', name))]],
  'format:web': [['prettier', 'bin/prettier.cjs', '--write', 'src', 'tests', 'scripts', '*.json', 'vite.config.ts', 'README.md', 'docs/etapa-1-tauri.md', 'docs/etapa-2-desenvolvimento.md', 'docs/etapa-3-desenvolvimento.md', 'docs/instalacao-windows.md']],
  'format:check': [['prettier', 'bin/prettier.cjs', '--check', 'src', 'tests', 'scripts', '*.json', 'vite.config.ts', 'README.md', 'docs/etapa-1-tauri.md', 'docs/etapa-2-desenvolvimento.md', 'docs/etapa-3-desenvolvimento.md', 'docs/instalacao-windows.md']],
};
if (mode in web) {
  for (const [tool, entry, ...toolArgs] of web[mode]) {
    const code = await new Promise((done) => {
      const child = spawn(process.execPath, [join(root, 'node_modules', tool, entry), ...toolArgs], { cwd: root, env, stdio: 'inherit', windowsHide: true });
      child.once('error', () => done(1));
      child.once('exit', (code) => done(code ?? 1));
    });
    if (code !== 0) process.exit(code);
  }
  process.exit(0);
}
const cargo = { test: ['test'], check: ['check', '--all-targets', '--features', 'probe'], fmt: ['fmt'], probe: ['run', '--features', 'probe', '--bin', 'probe'], 'build:debug': ['build', '--features', 'custom-protocol', '--bin', 'iamaster'] };
let executable;
let args;
let cwd = root;
if (mode === 'smoke') {
  executable = process.execPath;
  args = [join(root, 'scripts', 'smoke.mjs')];
} else if (mode in cargo) {
  executable = 'cargo';
  args = cargo[mode];
  cwd = join(root, 'src-tauri');
} else if (['dev', 'guided', 'build', 'bundle'].includes(mode)) {
  executable = process.execPath;
  args = [join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js'), mode === 'build' || mode === 'bundle' ? 'build' : 'dev'];
  if (mode === 'build') args.push('--no-bundle');
  // Etapa 3: NSIS installer in src-tauri/target/release/bundle/nsis. Signing happens only when a
  // certificate is configured (bundle.windows.certificateThumbprint or signCommand).
  if (mode === 'guided') {
    env.IAMASTER_DATA_DIR = join(root, '.utmp', 'guided-tauri', 'data');
    mkdirSync(env.IAMASTER_DATA_DIR, { recursive: true });
  }
} else throw new Error('Comando nativo desconhecido.');
const child = spawn(executable, args, { cwd, env, stdio: 'inherit', shell: false, windowsHide: true });
child.once('error', () => { console.error('Não foi possível iniciar. Verifique Rust/MSVC e execute npm ci.'); process.exitCode = 1; });
child.once('exit', (code) => { process.exitCode = code ?? 1; });
