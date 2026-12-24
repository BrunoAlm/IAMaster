import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = join(root, '.utmp', `smoke-tauri-${Date.now()}`);
mkdirSync(output, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function build(mode) {
  const code = await new Promise((done) => {
    const p = spawn(process.execPath, [join(root, 'scripts/native.mjs'), mode], { cwd: root, stdio: 'inherit', windowsHide: true });
    p.once('error', () => done(1)); p.once('exit', (code) => done(code));
  });
  assert.equal(code, 0, `Build ${mode}`);
}
await build('web:build');
await build('build:debug');
const server = createServer();
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const port = server.address().port;
await new Promise((done) => server.close(done));
let child;
let socket;
let sequence = 0;
const pending = new Map();
async function stop() {
  socket?.close(); socket = undefined;
  for (const p of pending.values()) p.reject(new Error('Sessão de teste encerrada.'));
  pending.clear();
  if (child && child.exitCode === null) {
    const ended = new Promise((done) => child.once('exit', done));
    child.kill(); await ended;
  }
}
async function start() {
  child = spawn(join(root, 'src-tauri/target/debug/iamaster.exe'), ['--smoke-test'], {
    cwd: root, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, IAMASTER_DATA_DIR: join(output, 'data'), WEBVIEW2_USER_DATA_FOLDER: join(output, 'webview'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` },
  });
  child.on('error', () => {});
  let target;
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) throw new Error(`Janela encerrou com código ${child.exitCode}.`);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      target = targets.find((t) => t.type === 'page' && (t.url.includes('tauri.localhost') || t.url.includes('tauri://localhost')));
      if (target?.webSocketDebuggerUrl) break;
    } catch {}
    await pause(250);
  }
  assert.ok(target?.webSocketDebuggerUrl, 'WebView2 não iniciou o conteúdo local.');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, reject) => { socket.addEventListener('open', done, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  socket.addEventListener('message', ({ data }) => {
    const m = JSON.parse(data); const p = pending.get(m.id);
    if (!p) return; pending.delete(m.id);
    if (m.error) p.reject(new Error(m.error.message)); else p.resolve(m.result);
  });
  for (let i = 0; i < 80; i++) {
    if (await evaluate(`Boolean(document.querySelector('button') && window.__TAURI_INTERNALS__)`)) return;
    await pause(250);
  }
  throw new Error('React não montou a interface.');
}
function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Tempo excedido: ${method}`)); }, 15_000);
    pending.set(id, { resolve: (v) => { clearTimeout(timer); resolve(v); }, reject: (e) => { clearTimeout(timer); reject(e); } });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  assert.ok(!r.exceptionDetails, r.exceptionDetails?.text);
  return r.result.value;
}
async function command(command) {
  const r = await evaluate(`window.__TAURI_INTERNALS__.invoke('iamaster_command', { command: ${JSON.stringify(command)} })`);
  assert.equal(r.ok, true, r.error); return r;
}
try {
  await start();
  // Validate the shared controls without a provider account or a hardware scan.
  const controls = await evaluate(`(async () => {
    const frame = () => new Promise(resolve => setTimeout(resolve, 100));
    document.querySelector('.sidebar-footer button:last-child').click();
    await frame();
    const expected = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--action'));
    const themes = document.querySelectorAll('.theme-choice input[type=radio]').length;
    document.querySelectorAll('.pref-tabs button')[1].click();
    await frame();
    const modal = document.querySelector('.modal');
    const fields = [...modal.querySelectorAll('select')].filter(field => field.offsetHeight > 0);
    const uniform = fields.length > 0 && fields.every(field => field.offsetHeight === expected);
    const fits = modal.scrollWidth <= modal.clientWidth;
    modal.querySelector('.modal-close').click();
    await frame();
    return { themes, uniform, fits };
  })()`);
  assert.deepEqual(controls, { themes: 3, uniform: true, fits: true });
  const initial = await command({ type: 'state' }); assert.equal(initial.state.conversations.length, 0);
  assert.equal(await evaluate(`(() => { const b = document.querySelector('button.new-chat'); if (!b) return false; b.click(); return true; })()`), true);
  let state;
  for (let i = 0; i < 40; i++) {
    state = (await command({ type: 'state' })).state;
    if (state.conversations.length === 1) break;
    await pause(100);
  }
  assert.equal(state.conversations.length, 1, 'O botão React precisa criar a conversa no núcleo Rust.');
  const id = state.conversations[0].id;
  assert.equal(state.conversations[0].pcAccess, false);
  assert.equal(state.conversations[0].webAccess, false);
  for (const enabled of [true, false]) {
    const changed = await command({ type: 'conversation.access', id, pc: enabled, web: enabled });
    assert.equal(changed.state.conversations[0].pcAccess, enabled);
    assert.equal(changed.state.conversations[0].webAccess, enabled);
  }
  await command({ type: 'conversation.draft', id, text: 'Rascunho de teste sem conta ou prompt remoto.' });
  await command({ type: 'conversation.rename', id, title: 'Teste Tauri e SQLite' });
  for (let i = 0; i < 40; i++) {
    if (await evaluate(`document.body.textContent.includes('Teste Tauri e SQLite')`)) break;
    await pause(100);
  }
  assert.equal(await evaluate(`document.body.textContent.includes('Teste Tauri e SQLite')`), true, 'Evento Rust deve atualizar o React.');
  const imported = await evaluate(`(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 2; canvas.height = 2;
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
    return window.__TAURI_INTERNALS__.invoke('iamaster_media_import', new Uint8Array(await blob.arrayBuffer()), {headers:{'x-conversation-id':${JSON.stringify(id)},'x-media-kind':'image','x-media-name':'fixture.png'}});
  })()`);
  assert.equal(imported.ok, true, imported.error); const imageId = imported.createdId;
  assert.equal(imported.state.conversations[0].draftMedia.includes(imageId), true);
  await evaluate(`(async () => {
    const source = new AudioContext({sampleRate:16000}); const oscillator = source.createOscillator(); const destination = source.createMediaStreamDestination();
    oscillator.frequency.value = 440; oscillator.connect(destination); oscillator.start(); await source.resume();
    window.__iamasterFakeMic = {source, oscillator};
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {configurable:true,value:async()=>destination.stream});
    [...document.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Gravar áudio').click();
  })()`);
  for (let i = 0; i < 60; i++) { if (await evaluate(`document.body.textContent.includes('Parar gravação')`)) break; await pause(100); }
  if (!(await evaluate(`document.body.textContent.includes('Parar gravação')`))) {
    const shown = await evaluate(`[document.querySelector('.notice')?.textContent ?? '', ...[...document.querySelectorAll('.attachment-tools button')].map(b => b.textContent)].join(' | ')`);
    assert.fail(`AudioWorklet precisa iniciar com o microfone sintético. Interface: ${shown}`);
  }
  await pause(700);
  await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Parar gravação')).click()`);
  let audioId;
  for (let i = 0; i < 60; i++) { const snapshot = (await command({type:'state'})).state; audioId = snapshot.media.find(a => a.kind === 'audio')?.id; if (audioId) break; await pause(100); }
  assert.ok(audioId, 'Gravação deve ser preservada mesmo sem o motor STT instalado.');
  await evaluate(`window.__iamasterFakeMic.oscillator.stop(); window.__iamasterFakeMic.source.close()`);
  const screenshot = await cdp('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(output, 'window.png'), Buffer.from(screenshot.data, 'base64'));
  await stop(); await pause(1000); await start();
  const restored = await command({ type: 'state' });
  assert.equal(restored.state.conversations[0].id, id);
  assert.equal(restored.state.conversations[0].draft, 'Rascunho de teste sem conta ou prompt remoto.');
  assert.equal(restored.state.runs.length, 0);
  assert.equal(restored.state.conversations[0].draftMedia.includes(imageId), true);
  assert.equal(restored.state.conversations[0].draftMedia.includes(audioId), true);
  assert.equal(restored.state.media.find(a => a.id === imageId).width, 2);
  await command({ type: 'conversation.delete', id });
  assert.equal((await command({ type: 'state' })).state.conversations.length, 0);
  assert.equal((await command({ type: 'state' })).state.media.length, 0);
  writeFileSync(join(output, 'report.json'), JSON.stringify({ ok: true, checks: ['WebView2/React', 'temas e controles de áudio', 'comando Tauri', 'botão de novo chat', 'evento Rust para React', 'importação binária de PNG', 'microfone sintético e AudioWorklet', 'áudio preservado sem STT', 'SQLite/mídias após encerramento abrupto', 'exclusão e referências'], remotePrompts: 0, realMicrophone: false }, null, 2));
  console.log(`Smoke Tauri aprovado. Relatório e captura em ${output}`);
} catch (error) {
  writeFileSync(join(output, 'report.json'), JSON.stringify({ ok: false, error: error.message }, null, 2));
  throw error;
} finally { await stop(); }
