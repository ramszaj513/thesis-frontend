import { describe, expect, it } from 'vitest';
import type { RenderOutcome } from '../src/renderer/src/score/ScoreViewAdapter';
import { AppController } from '../src/renderer/src/controllers/AppController';
import { BackendService } from '../src/renderer/src/services/BackendService';
import { createInitialState, MAX_LOG_ENTRIES } from '../src/renderer/src/state/AppState';
import { Store } from '../src/renderer/src/state/Store';
import type { BackendEvent } from '../src/shared/ipc';
import type { AudioDevice, SessionStateChanged } from '../src/shared/protocol';
import { createFakeWindowApi, fail, ok } from './helpers/fakeWindowApi';
import { deferred, flushPromises, makeDevice, makeScoreLoadResult, SCORE_ID, SESSION_ID } from './helpers/fixtures';

const SCORE_PATH = '/music/piece.musicxml';
const FULLY_MAPPED: RenderOutcome = { unmappedEvents: [] };

async function setup(devices: AudioDevice[] = [makeDevice(0), makeDevice(1, { isDefault: true })]) {
  const { api, emit } = createFakeWindowApi();
  api.audio.listDevices.mockResolvedValue(ok({ devices }));
  const store = new Store(createInitialState());
  const controller = new AppController(store, new BackendService(api));
  await controller.initialize();
  await flushPromises();

  const state = () => store.get();
  const logMessages = () => state().logs.map((entry) => entry.message);
  const sessionChanged = (params: SessionStateChanged) => emit({ method: 'session.stateChanged', params });

  async function openRenderedScore(): Promise<void> {
    await controller.loadScore(SCORE_PATH);
    controller.onScoreRendered(SCORE_ID, FULLY_MAPPED);
  }

  async function startTracking(): Promise<void> {
    await openRenderedScore();
    await controller.start();
    sessionChanged({ sessionId: SESSION_ID, state: 'tracking' });
  }

  return { api, emit, store, controller, state, logMessages, sessionChanged, openRenderedScore, startTracking };
}

describe('AppController', () => {
  describe('initialisation', () => {
    it('applies the backend status and selects the default input device', async () => {
      const { state } = await setup();

      expect(state().backend.state).toBe('running');
      expect(state().devices).toHaveLength(2);
      expect(state().source.deviceId).toBe(1);
    });

    it('falls back to the first device when none is marked as default', async () => {
      const { state } = await setup([makeDevice(4), makeDevice(7)]);

      expect(state().source.deviceId).toBe(4);
    });

    it('leaves the device empty when there are no input devices', async () => {
      const { state } = await setup([]);

      expect(state().source.deviceId).toBeNull();
    });
  });

  describe('loading a score', () => {
    it('stores the loaded score and starts rendering it', async () => {
      const { api, controller, state } = await setup();

      await controller.loadScore(SCORE_PATH);

      expect(api.score.load).toHaveBeenCalledWith(SCORE_PATH);
      expect(state().score).toMatchObject({ scoreId: SCORE_ID, fileName: 'piece.musicxml', filePath: SCORE_PATH });
      expect(state().scoreView).toBe('rendering');
      expect(state().session.state).toBe('ready');
      expect(state().range).toBeNull();
    });

    it('writes import warnings to the log instead of showing a notice', async () => {
      const { api, controller, state, logMessages } = await setup();
      api.score.load.mockResolvedValue(ok(makeScoreLoadResult({ warnings: ['Missing tempo', 'Lyrics ignored'] })));

      await controller.loadScore(SCORE_PATH);

      expect(state().notice).toBeNull();
      expect(logMessages()).toContain('Import warning: Missing tempo');
      expect(logMessages()).toContain('Import warning: Lyrics ignored');
    });

    it('shows an error when the backend cannot load the file', async () => {
      const { api, controller, state } = await setup();
      api.score.load.mockResolvedValue(fail('scoreLoadFailed', 'Not a MusicXML file'));

      await controller.loadScore(SCORE_PATH);

      expect(state().score).toBeNull();
      expect(state().busyMessage).toBeNull();
      expect(state().notice?.kind).toBe('error');
      expect(state().notice?.message).toMatch(/Not a MusicXML file/);
    });

    it('opens the file the user picks in the dialog', async () => {
      const { api, controller, state } = await setup();
      api.dialogs.openScoreFile.mockResolvedValue(SCORE_PATH);

      await controller.openScore();

      expect(api.score.load).toHaveBeenCalledWith(SCORE_PATH);
      expect(state().score?.scoreId).toBe(SCORE_ID);
    });

    it('does nothing when the file dialog is cancelled', async () => {
      const { api, controller } = await setup();

      await controller.openScore();

      expect(api.score.load).not.toHaveBeenCalled();
    });
  });

  describe('rendering the score', () => {
    it('marks the score as ready once every event was found in the drawing', async () => {
      const { controller, state } = await setup();
      await controller.loadScore(SCORE_PATH);

      controller.onScoreRendered(SCORE_ID, FULLY_MAPPED);

      expect(state().scoreView).toBe('ready');
      expect(state().busyMessage).toBeNull();
    });

    it('refuses to track a score whose events could not all be located', async () => {
      const { controller, state } = await setup();
      await controller.loadScore(SCORE_PATH);

      controller.onScoreRendered(SCORE_ID, { unmappedEvents: [3, 5] });

      expect(state().scoreView).toBe('failed');
      expect(state().notice?.message).toMatch(/2 event\(s\) could not be located/);
    });

    it('reports a score that could not be drawn', async () => {
      const { controller, state } = await setup();
      await controller.loadScore(SCORE_PATH);

      controller.onScoreRenderFailed(SCORE_ID, new Error('SVG error'));

      expect(state().scoreView).toBe('failed');
      expect(state().notice?.message).toMatch(/SVG error/);
    });

    it('ignores render results that belong to a score that is no longer open', async () => {
      const { controller, state } = await setup();
      await controller.loadScore(SCORE_PATH);

      controller.onScoreRendered('previous-score', FULLY_MAPPED);
      controller.onScoreRenderFailed('previous-score', new Error('late failure'));

      expect(state().scoreView).toBe('rendering');
      expect(state().notice).toBeNull();
    });
  });

  describe('choosing a section to play', () => {
    it.each([
      { name: 'moves the start of the whole piece', initial: null, pick: ['start', 2], expected: { start: 2, end: 7 } },
      { name: 'moves the end of the whole piece', initial: null, pick: ['end', 5], expected: { start: 0, end: 5 } },
      { name: 'pushes the end along when the start passes it', initial: { start: 1, end: 3 }, pick: ['start', 5], expected: { start: 5, end: 5 } },
      { name: 'pulls the start back when the end goes before it', initial: { start: 4, end: 6 }, pick: ['end', 2], expected: { start: 2, end: 2 } },
      { name: 'goes back to the whole piece when the section covers everything', initial: { start: 2, end: 7 }, pick: ['start', 0], expected: null },
    ] as const)('$name', async ({ initial, pick: [boundary, index], expected }) => {
      const { controller, store, state, openRenderedScore } = await setup();
      await openRenderedScore();
      store.update({ range: initial });

      controller.pickRangeBoundary(boundary, index);

      expect(state().range).toEqual(expected);
    });

    it('can be reset to the whole piece', async () => {
      const { controller, store, state, openRenderedScore } = await setup();
      await openRenderedScore();
      store.update({ range: { start: 2, end: 4 } });

      controller.resetRangeToWholePiece();

      expect(state().range).toBeNull();
    });
  });

  describe('audio source', () => {
    it.each([
      { input: 12.5, expected: 12.5 },
      { input: -3, expected: 0 },
      { input: Number.NaN, expected: 0 },
      { input: Number.POSITIVE_INFINITY, expected: 0 },
    ])('stores a WAV start offset of $input as $expected', async ({ input, expected }) => {
      const { controller, state } = await setup();

      controller.setWavStartOffset(input);

      expect(state().source.wavStartOffsetSec).toBe(expected);
    });

    it('keeps the previous recording when the WAV dialog is cancelled', async () => {
      const { api, controller, state } = await setup();
      api.dialogs.openWavFile.mockResolvedValueOnce('/audio/take-1.wav').mockResolvedValueOnce(null);

      await controller.chooseWavFile();
      await controller.chooseWavFile();

      expect(state().source.wavPath).toBe('/audio/take-1.wav');
    });
  });

  describe('starting and stopping a session', () => {
    it('starts a session for the selected section and input device', async () => {
      const { api, controller, store, state, openRenderedScore } = await setup();
      await openRenderedScore();
      store.update({ range: { start: 2, end: 5 } });

      await controller.start();

      expect(api.session.start).toHaveBeenCalledWith({
        scoreId: SCORE_ID,
        source: { kind: 'microphone', deviceId: 1 },
        range: { start: 2, end: 5 },
      });
      expect(state().session).toMatchObject({ state: 'preparing', sessionId: SESSION_ID });
    });

    it('explains why it cannot start instead of calling the backend', async () => {
      const { api, controller, state } = await setup();

      await controller.start();

      expect(api.session.start).not.toHaveBeenCalled();
      expect(state().notice?.message).toBe('Open a MusicXML score first.');
    });

    it('goes back to "no score" when the backend no longer knows the score', async () => {
      const { api, controller, state, openRenderedScore } = await setup();
      await openRenderedScore();
      api.session.start.mockResolvedValue(fail('staleScore', 'Unknown score'));

      await controller.start();

      expect(state().session.state).toBe('noScore');
      expect(state().notice?.kind).toBe('error');
    });

    it('applies session events that arrive before the start request has returned', async () => {
      const { api, controller, state, emit, openRenderedScore } = await setup();
      await openRenderedScore();
      const response = deferred<Awaited<ReturnType<typeof api.session.start>>>();
      api.session.start.mockReturnValue(response.promise);

      const starting = controller.start();
      emit({ method: 'session.stateChanged', params: { sessionId: SESSION_ID, state: 'tracking' } });
      emit({ method: 'tracking.position', params: { sessionId: SESSION_ID, eventIndex: 3, inputTimeSec: 1.2 } });
      response.resolve(ok({ sessionId: SESSION_ID, state: 'preparing', range: { start: 0, end: 7 } }));
      await starting;

      expect(state().session.state).toBe('tracking');
      expect(state().position?.eventIndex).toBe(3);
    });

    it('toggles between starting and stopping', async () => {
      const { api, controller, state, openRenderedScore } = await setup();
      await openRenderedScore();

      await controller.toggleSession();
      expect(state().session.state).toBe('preparing');

      await controller.toggleSession();
      expect(api.session.stop).toHaveBeenCalledWith(SESSION_ID);
    });

    it('logs when the backend says the session had already finished', async () => {
      const { api, controller, logMessages, startTracking } = await setup();
      await startTracking();
      api.session.stop.mockResolvedValue(ok({ accepted: false }));

      await controller.stop();

      expect(logMessages().some((message) => message.includes('was not accepted'))).toBe(true);
    });
  });

  describe('events from the backend', () => {
    const position = (sessionId: string, eventIndex: number): BackendEvent => ({
      method: 'tracking.position',
      params: { sessionId, eventIndex, inputTimeSec: eventIndex / 2 },
    });

    it('moves the cursor only for the current session', async () => {
      const { emit, state, startTracking } = await setup();
      await startTracking();

      emit(position('another-session', 6));
      expect(state().position).toBeNull();

      emit(position(SESSION_ID, 2));
      expect(state().position?.eventIndex).toBe(2);
    });

    it('records when tracking starts', async () => {
      const { state, startTracking } = await setup();

      await startTracking();

      expect(state().session.state).toBe('tracking');
      expect(state().session.trackingStartedAtMs).not.toBeNull();
    });

    it('tells the user where the completed section ended', async () => {
      const { emit, state, sessionChanged, startTracking } = await setup();
      await startTracking();
      emit(position(SESSION_ID, 7));

      sessionChanged({ sessionId: SESSION_ID, state: 'stopping', reason: { code: 'rangeCompleted' } });

      expect(state().notice?.kind).toBe('info');
      expect(state().notice?.message).toMatch(/Range completed \(m\. 2, beat 4\)/);
    });

    it('shows an error when the session stops because of a backend error', async () => {
      const { state, sessionChanged, startTracking } = await setup();
      await startTracking();

      sessionChanged({ sessionId: SESSION_ID, state: 'stopping', reason: { code: 'error', message: 'Audio device lost' } });

      expect(state().notice).toEqual({
        kind: 'error',
        message: 'Session stopped because of an error: Audio device lost',
      });
    });

    it('does not show a notice when the user stopped the session', async () => {
      const { state, sessionChanged, startTracking } = await setup();
      await startTracking();

      sessionChanged({ sessionId: SESSION_ID, state: 'stopping', reason: { code: 'userStop' } });

      expect(state().session).toMatchObject({ state: 'stopping', lastStopReason: { code: 'userStop' } });
      expect(state().notice).toBeNull();
    });

    it('forgets the session once the backend is ready again', async () => {
      const { state, sessionChanged, startTracking } = await setup();
      await startTracking();

      sessionChanged({ sessionId: SESSION_ID, state: 'ready' });

      expect(state().session).toMatchObject({ state: 'ready', sessionId: null });
    });

    it('ignores state changes for other sessions', async () => {
      const { state, sessionChanged, startTracking } = await setup();
      await startTracking();

      sessionChanged({ sessionId: 'another-session', state: 'ready' });

      expect(state().session.state).toBe('tracking');
    });

    it('resets the session and reports an error when the backend process exits', async () => {
      const { emit, state, startTracking } = await setup();
      await startTracking();

      emit({ method: 'backend.statusChanged', params: { state: 'exited', name: 'python', message: 'Process crashed.' } });

      expect(state().session).toMatchObject({ state: 'ready', sessionId: null, trackingStartedAtMs: null });
      expect(state().notice?.message).toMatch(/stopped unexpectedly: Process crashed\./);
    });

    it('keeps only the most recent log lines', async () => {
      const { emit, logMessages } = await setup();

      for (let line = 0; line < MAX_LOG_ENTRIES + 50; line++) {
        emit({ method: 'backend.log', params: { line: `line ${line}` } });
      }

      expect(logMessages()).toHaveLength(MAX_LOG_ENTRIES);
      expect(logMessages().at(-1)).toBe(`line ${MAX_LOG_ENTRIES + 49}`);
    });
  });
});
