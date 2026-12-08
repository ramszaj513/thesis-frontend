import { describe, expect, it } from 'vitest';
import { BackendCallError, BackendService } from '../src/renderer/src/services/BackendService';
import { createFakeWindowApi, fail, ok } from './helpers/fakeWindowApi';
import { makeDevice } from './helpers/fixtures';

function setup() {
  const { api } = createFakeWindowApi();
  return { api, service: new BackendService(api) };
}

describe('BackendService', () => {
  it('returns the value of a successful call', async () => {
    const { api, service } = setup();
    api.audio.listDevices.mockResolvedValue(ok({ devices: [makeDevice(2)] }));

    await expect(service.listDevices()).resolves.toEqual([makeDevice(2)]);
  });

  it('turns a failed call into a BackendCallError with the backend error code', async () => {
    const { api, service } = setup();
    api.score.load.mockResolvedValue(fail('scoreLoadFailed', 'Broken file'));

    const error = await service.loadScore('/broken.musicxml').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BackendCallError);
    expect(error).toMatchObject({ code: 'scoreLoadFailed', message: 'Broken file' });
  });

  it('only sends a range when a section is selected', async () => {
    const { api, service } = setup();
    const source = { kind: 'microphone', deviceId: 1 } as const;

    await service.startSession('score-1', source);
    await service.startSession('score-1', source, { start: 2, end: 3 });

    expect(api.session.start).toHaveBeenNthCalledWith(1, { scoreId: 'score-1', source });
    expect(api.session.start).toHaveBeenNthCalledWith(2, { scoreId: 'score-1', source, range: { start: 2, end: 3 } });
  });

  it('reports whether the backend accepted a stop request', async () => {
    const { api, service } = setup();
    api.session.stop.mockResolvedValue(ok({ accepted: false }));

    await expect(service.stopSession('session-1')).resolves.toBe(false);
    expect(api.session.stop).toHaveBeenCalledWith('session-1');
  });
});
