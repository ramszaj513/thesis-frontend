import { createInitialState, type AppState, type LoadedScore } from '../../src/renderer/src/state/AppState';
import type { AudioDevice, ScoreEvent, ScoreLoadResult } from '../../src/shared/protocol';

export const SCORE_ID = 'score-1';
export const SESSION_ID = 'session-1';

export function makeEvents(count: number): ScoreEvent[] {
  return Array.from({ length: count }, (_, index) => ({
    index,
    pitches: [60 + index],
    onsetQ: index,
    measureIndex: Math.floor(index / 4),
    offsetInMeasureQ: index % 4,
  }));
}

export function makeScoreLoadResult(overrides: Partial<ScoreLoadResult> = {}): ScoreLoadResult {
  return {
    scoreId: SCORE_ID,
    contentHash: 'hash',
    fileName: 'piece.musicxml',
    partId: 'P1',
    musicXml: '<score-partwise/>',
    events: makeEvents(8),
    warnings: [],
    ...overrides,
  };
}

export function makeLoadedScore(overrides: Partial<LoadedScore> = {}): LoadedScore {
  const { contentHash: _hash, ...result } = makeScoreLoadResult();
  return { ...result, filePath: '/music/piece.musicxml', ...overrides };
}

export function makeDevice(id: number, overrides: Partial<AudioDevice> = {}): AudioDevice {
  return { id, name: `Input ${id}`, channels: 1, defaultSampleRate: 48_000, isDefault: false, ...overrides };
}

export function readyState(overrides: Partial<AppState> = {}): AppState {
  const initial = createInitialState();
  return {
    ...initial,
    backend: { state: 'running', name: 'test' },
    score: makeLoadedScore(),
    scoreView: 'ready',
    session: { ...initial.session, state: 'ready' },
    source: { ...initial.source, deviceId: 0 },
    ...overrides,
  };
}

export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

export function flushPromises(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
