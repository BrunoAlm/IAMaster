import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const guidedRoot = join(root, '.utmp', 'guided');
const session = join(guidedRoot, 'sessions', new Date().toISOString().replaceAll(/[:.]/g, '-'));
mkdirSync(session, { recursive: true });
const dataRoot = join(guidedRoot, 'data');
mkdirSync(dataRoot, { recursive: true });
const npmCLI = process.env.npm_execpath;
if (!npmCLI) throw new Error('Execute este teste com npm run guided.');
const build = spawn(process.execPath, [npmCLI, 'run', 'build'], {
  cwd: root,
  shell: false,
  stdio: 'inherit',
  windowsHide: true,
});
const buildCode = await new Promise<number | null>((done) => {
  build.once('error', () => done(1));
  build.once('exit', done);
});
if (buildCode !== 0) process.exit(buildCode ?? 1);
const require = createRequire(import.meta.url);
const electron = require('electron') as string;
const env: NodeJS.ProcessEnv = {
  ...process.env,
  IAMASTER_DATA_DIR: dataRoot,
  IAMASTER_DIAGNOSTICS_DIR: session,
};
delete env.ELECTRON_RUN_AS_NODE;
console.log('\nTeste guiado da etapa 1: abrindo IAMaster.');
console.log('Os perfis e o histórico deste teste serão mantidos entre reinícios.');
console.log(`Diagnóstico sem prompts, emails ou tokens: ${session}\n`);
writeFileSync(
  join(guidedRoot, 'latest-session.json'),
  JSON.stringify({ session, dataRoot, startedAt: new Date().toISOString() }, null, 2),
);
const child = spawn(electron, [root], {
  cwd: root,
  env,
  shell: false,
  stdio: 'inherit',
  windowsHide: false,
});
child.once('error', () => {
  console.error('Não foi possível iniciar o Electron.');
  process.exitCode = 1;
});
child.once('exit', (code, signal) => {
  writeFileSync(
    join(session, 'exit.json'),
    JSON.stringify({ code, signal, endedAt: new Date().toISOString() }, null, 2),
  );
  if (code) console.error(`A janela encerrou com código ${code}. O diagnóstico foi salvo.`);
  process.exitCode = code ?? 1;
});
