import { describe, expect, it } from 'vitest';
import {
  canStop,
  createInitialState,
  effectiveRange,
  isSessionActive,
  sourceConfig,
  startBlockedReason,
  type AppState,
  type SourceSelection,
} from '../src/renderer/src/state/AppState';
import type { SessionStateName } from '../src/shared/protocol';
import { readyState, SESSION_ID } from './helpers/fixtures';

function withSource(source: Partial<SourceSelection>): AppState {
  const state = readyState();
  return { ...state, source: { ...state.source, ...source } };
}

function withSession(sessionState: SessionStateName, sessionId: string | null = SESSION_ID): AppState {
  const state = readyState();
  return { ...state, session: { ...state.session, state: sessionState, sessionId } };
}

describe('startBlockedReason', () => {
  it('allows starting when the backend, score and input are ready', () => {
    expect(startBlockedReason(readyState())).toBeNull();
  });

  it.each([
    { name: 'the backend is not running', state: createInitialState(), reason: /backend is not running/ },
    { name: 'no score is open', state: readyState({ score: null }), reason: /Open a MusicXML score/ },
    { name: 'the score is still rendering', state: readyState({ scoreView: 'rendering' }), reason: /not ready yet/ },
    { name: 'a session is already running', state: withSession('tracking'), reason: /already running/ },
    { name: 'no input device is selected', state: withSource({ deviceId: null }), reason: /input device/ },
    { name: 'no WAV file is chosen', state: withSource({ kind: 'wav', wavPath: null }), reason: /WAV file/ },
  ])('blocks starting when $name', ({ state, reason }) => {
    expect(startBlockedReason(state)).toMatch(reason);
  });
});

describe('effectiveRange', () => {
  it('covers the whole piece when no section is selected', () => {
    expect(effectiveRange(readyState())).toEqual({ start: 0, end: 7 });
  });

  it('uses the selected section', () => {
    expect(effectiveRange(readyState({ range: { start: 2, end: 4 } }))).toEqual({ start: 2, end: 4 });
  });

  it('is empty when no score is open', () => {
    expect(effectiveRange(readyState({ score: null }))).toBeNull();
  });
});

describe('sourceConfig', () => {
  it('describes the selected microphone', () => {
    expect(sourceConfig(withSource({ kind: 'microphone', deviceId: 3 }))).toEqual({ kind: 'microphone', deviceId: 3 });
  });

  it('describes the chosen recording and where to start in it', () => {
    expect(sourceConfig(withSource({ kind: 'wav', wavPath: '/take.wav', wavStartOffsetSec: 4 }))).toEqual({
      kind: 'wav',
      path: '/take.wav',
      startOffsetSec: 4,
    });
  });

  it('is incomplete until an input is chosen', () => {
    expect(sourceConfig(withSource({ kind: 'microphone', deviceId: null }))).toBeNull();
    expect(sourceConfig(withSource({ kind: 'wav', wavPath: null }))).toBeNull();
  });
});

describe('session helpers', () => {
  it.each([
    { session: 'noScore', active: false, stoppable: false },
    { session: 'ready', active: false, stoppable: false },
    { session: 'preparing', active: true, stoppable: true },
    { session: 'tracking', active: true, stoppable: true },
    { session: 'stopping', active: true, stoppable: false },
  ] as const)('a "$session" session is active: $active, can be stopped: $stoppable', ({ session, active, stoppable }) => {
    const state = withSession(session);

    expect(isSessionActive(state)).toBe(active);
    expect(canStop(state)).toBe(stoppable);
  });

  it('cannot stop a session whose id is not known yet', () => {
    expect(canStop(withSession('preparing', null))).toBe(false);
  });
});
