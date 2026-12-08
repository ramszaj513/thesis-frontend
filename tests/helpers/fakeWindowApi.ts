import { vi } from 'vitest';
import type { BackendEvent, BackendStatus, IpcResult, WindowApi } from '../../src/shared/ipc';
import type { BackendErrorCode } from '../../src/shared/protocol';
import { makeScoreLoadResult, SESSION_ID } from './fixtures';

export const RUNNING: BackendStatus = { state: 'running', name: 'python' };

export function ok<T>(value: T): IpcResult<T> {
  return { ok: true, value };
}

export function fail(code: BackendErrorCode, message = 'Something went wrong'): IpcResult<never> {
  return { ok: false, error: { code, message } };
}

export function createFakeWindowApi() {
  let listener: ((event: BackendEvent) => void) | null = null;

  const api = {
    score: {
      load: vi.fn<WindowApi['score']['load']>().mockResolvedValue(ok(makeScoreLoadResult())),
    },
    audio: {
      listDevices: vi.fn<WindowApi['audio']['listDevices']>().mockResolvedValue(ok({ devices: [] })),
      showDeviceMenu: vi.fn<WindowApi['audio']['showDeviceMenu']>().mockResolvedValue(null),
    },
    session: {
      start: vi
        .fn<WindowApi['session']['start']>()
        .mockResolvedValue(ok({ sessionId: SESSION_ID, state: 'preparing', range: { start: 0, end: 7 } })),
      stop: vi.fn<WindowApi['session']['stop']>().mockResolvedValue(ok({ accepted: true })),
      getState: vi.fn<WindowApi['session']['getState']>(),
    },
    dialogs: {
      openScoreFile: vi.fn<WindowApi['dialogs']['openScoreFile']>().mockResolvedValue(null),
      openWavFile: vi.fn<WindowApi['dialogs']['openWavFile']>().mockResolvedValue(null),
    },
    scoreView: {
      setLayout: vi.fn<WindowApi['scoreView']['setLayout']>(),
    },
    backend: {
      getStatus: vi.fn<WindowApi['backend']['getStatus']>().mockResolvedValue(RUNNING),
      onEvent: vi.fn<WindowApi['backend']['onEvent']>((next) => {
        listener = next;
        return () => (listener = null);
      }),
    },
  } satisfies WindowApi;

  function emit(event: BackendEvent): void {
    if (!listener) throw new Error('The app has not subscribed to backend events');
    listener(event);
  }

  return { api, emit };
}
