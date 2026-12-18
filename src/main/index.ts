import { app, BrowserWindow, ipcMain, shell, session, clipboard } from 'electron';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Backend } from './backend.js';
import { validateCommand } from './validation.js';
import type { Reply } from '../shared/contracts.js';
import { diagnostic } from './diagnostics.js';

const here = dirname(fileURLToPath(import.meta.url));
const smoke = process.argv.includes('--smoke-test');
if (smoke) {
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('in-process-gpu');
}
if (process.env.IAMASTER_DATA_DIR) app.setPath('userData', resolve(process.env.IAMASTER_DATA_DIR));
if (smoke) app.setPath('userData', resolve('.utmp/electron-smoke'));
app.setName('IAMaster');
let backend: Backend;
let window: BrowserWindow;
let quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window) {
      window.restore();
      window.focus();
    }
  });
  void app
    .whenReady()
    .then(async () => {
      diagnostic('app_start', { electron: process.versions.electron, node: process.versions.node });
      const dataRoot = app.getPath('userData');
      mkdirSync(dataRoot, { recursive: true });
      backend = new Backend(join(here, 'host.js'), dataRoot, process.resourcesPath);
      await backend.command({ type: 'state' });
      diagnostic('backend_ready');
      window = new BrowserWindow({
        width: 1280,
        height: 850,
        minWidth: 800,
        minHeight: 580,
        title: 'IAMaster',
        backgroundColor: '#f5f4f0',
        show: false,
        webPreferences: {
          preload: join(here, 'preload.cjs'),
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          webSecurity: true,
          devTools: !app.isPackaged,
        },
      });
      window.setMenuBarVisibility(false);
      const page = join(here, '../renderer/index.html');
      const trustedURL = pathToFileURL(page).href;
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
        callback(false),
      );
      session.defaultSession.setPermissionCheckHandler(() => false);
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('render-process-gone', (_event, details) => {
        diagnostic('renderer_gone', { reason: details.reason, exitCode: details.exitCode });
        if (smoke) console.error('Renderer:', details.reason, details.exitCode);
      });
      window.webContents.on('will-navigate', (event) => event.preventDefault());
      ipcMain.handle('iamaster:command', async (event, payload: unknown): Promise<Reply> => {
        if (
          event.sender !== window.webContents ||
          event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== trustedURL
        )
          return { ok: false, error: 'Origem não autorizada.' };
        try {
          const command = validateCommand(payload);
          const reply = await backend.command(command);
          if (command.type !== 'state' && command.type !== 'conversation.draft')
            diagnostic('command', { operation: command.type, ok: reply.ok });
          if (
            reply.ok &&
            (command.type === 'account.login.open' || command.type === 'account.login.copy') &&
            reply.authUrl
          ) {
            const parsed = new URL(reply.authUrl);
            if (
              parsed.protocol !== 'https:' ||
              !['auth.openai.com', 'chatgpt.com'].includes(parsed.hostname)
            )
              throw new Error('Endereço de login inesperado.');
            if (command.type === 'account.login.copy') clipboard.writeText(reply.authUrl);
            else await shell.openExternal(reply.authUrl);
          }
          return reply.ok ? { ok: true, state: reply.state, createdId: reply.createdId } : reply;
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : 'Operação inválida.' };
        }
      });
      backend.on('change', () => {
        if (window && !window.isDestroyed()) window.webContents.send('iamaster:change');
      });
      await window.loadURL(trustedURL);
      diagnostic('renderer_ready');
      if (!smoke) window.show();
      else {
        const result = await window.webContents.executeJavaScript(
          `(async()=>({title:document.title,api:typeof window.iamaster?.command,reply:await window.iamaster.command({type:'state'}),node:typeof window.require}))()`,
        );
        const image = await window.webContents.capturePage();
        writeFileSync(resolve('.utmp/electron-smoke.png'), image.toPNG());
        writeFileSync(resolve('.utmp/electron-smoke.json'), JSON.stringify(result, null, 2));
        const passed =
          result.title === 'IAMaster' &&
          result.api === 'function' &&
          result.reply.ok &&
          result.node === 'undefined';
        console.log(JSON.stringify({ smoke: passed, screenshot: '.utmp/electron-smoke.png' }));
        if (!passed) process.exitCode = 1;
        app.quit();
      }
    })
    .catch((error) => {
      diagnostic('startup_failed');
      console.error('IAMaster não iniciou:', error.message);
      app.exit(1);
    });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (quitting || !backend) return;
    event.preventDefault();
    quitting = true;
    void backend.shutdown().finally(() => app.quit());
  });
}
