import { app, BrowserWindow } from 'electron';
import { IpcChannel } from '../shared/ipc';
import type { Backend } from './backend/Backend';
import { PythonBackend } from './backend/PythonBackend';
import { resolvePythonBackendOptions } from './backend/pythonBackendConfig';
import { loadDotEnv } from './config/loadDotEnv';
import { DemoBackend } from './demo/DemoBackend';
import { registerIpcHandlers } from './ipc/registerIpcHandlers';
import { createMainWindow } from './window/createMainWindow';

let backend: Backend | null = null;
let isQuitting = false;

function broadcast(channel: string, payload: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload);
  }
}

function createBackend(): Backend {
  const kind = process.env['SCORE_FOLLOWER_BACKEND'] ?? 'python';
  if (kind === 'demo') return new DemoBackend();
  if (kind !== 'python') console.warn(`[main] unknown SCORE_FOLLOWER_BACKEND=${kind}, using python`);
  return new PythonBackend(resolvePythonBackendOptions());
}

async function bootstrap(): Promise<void> {
  loadDotEnv();
  backend = createBackend();

  backend.onEvent((event) => broadcast(IpcChannel.BackendEvent, event));

  registerIpcHandlers(backend);
  createMainWindow();

  const status = await backend.start();
  if (status.state !== 'running') console.error(`[main] backend not running: ${status.message ?? status.state}`);
}

app
  .whenReady()
  .then(bootstrap)
  .catch((error: unknown) => {
    console.error('[main] fatal error during startup', error);
    app.quit();
  });

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', (event) => {
  if (isQuitting || !backend) return;
  event.preventDefault();
  isQuitting = true;
  backend
    .shutdown()
    .catch((error: unknown) => console.error('[main] error while shutting down backend', error))
    .finally(() => app.quit());
});
