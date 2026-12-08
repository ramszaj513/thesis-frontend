import type {
  AudioDevice,
  AudioSourceConfig,
  BackendErrorCode,
  Range,
  ScoreLoadResult,
  SessionSnapshot,
  SessionStateChanged,
  TrackingPosition,
} from './protocol';

export const IpcChannel = {
  BackendInvoke: 'backend:invoke',
  BackendGetStatus: 'backend:get-status',
  BackendEvent: 'backend:event',
  AudioDeviceMenu: 'audio:device-menu',
  DialogOpenScore: 'dialog:open-score',
  DialogOpenWav: 'dialog:open-wav',
  ScoreViewLayout: 'score-view:layout',
  ScoreViewPort: 'score-view:port',
} as const;

export interface AudioDeviceMenu {
  devices: Pick<AudioDevice, 'id' | 'name' | 'hostApi'>[];
  selectedId: number | null;
  x: number;
  y: number;
}

export interface ScoreViewLayout {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export interface BackendStatus {
  state: 'starting' | 'running' | 'exited' | 'failed';
  name: string;
  backendVersion?: string;
  message?: string;
}

export type BackendEvent =
  | { method: 'tracking.position'; params: TrackingPosition }
  | { method: 'session.stateChanged'; params: SessionStateChanged }
  | { method: 'backend.statusChanged'; params: BackendStatus }
  | { method: 'backend.log'; params: { line: string } };

export type IpcResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: BackendErrorCode; message: string } };

export interface WindowApi {
  score: {
    load(path: string): Promise<IpcResult<ScoreLoadResult>>;
  };
  audio: {
    listDevices(): Promise<IpcResult<{ devices: AudioDevice[] }>>;
    showDeviceMenu(menu: AudioDeviceMenu): Promise<number | null>;
  };
  session: {
    start(params: { scoreId: string; source: AudioSourceConfig; range?: Range }): Promise<
      IpcResult<{ sessionId: string; state: 'preparing'; range: Range }>
    >;
    stop(sessionId: string): Promise<IpcResult<{ accepted: boolean }>>;
    getState(): Promise<IpcResult<SessionSnapshot>>;
  };
  dialogs: {
    openScoreFile(): Promise<string | null>;
    openWavFile(): Promise<string | null>;
  };
  scoreView: {
    setLayout(layout: ScoreViewLayout): void;
  };
  backend: {
    getStatus(): Promise<BackendStatus>;
    onEvent(listener: (event: BackendEvent) => void): () => void;
  };
}
