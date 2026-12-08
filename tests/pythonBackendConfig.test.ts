import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolvePythonBackendOptions } from '../src/main/backend/pythonBackendConfig';

vi.mock('electron', () => ({ app: { getAppPath: () => '/unused' } }));

let appDir: string;

function validEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    SCORE_FOLLOWER_BACKEND_DIR: 'backend',
    SCORE_FOLLOWER_PYTHON: 'python',
    SCORE_FOLLOWER_LOG_LEVEL: 'info',
    SCORE_FOLLOWER_HELLO_TIMEOUT_MS: '5000',
    SCORE_FOLLOWER_SHUTDOWN_TIMEOUT_MS: '2000',
    ...overrides,
  };
}

beforeEach(() => {
  appDir = mkdtempSync(join(tmpdir(), 'score-follower-'));
  mkdirSync(join(appDir, 'backend'));
});

afterEach(() => {
  rmSync(appDir, { recursive: true, force: true });
});

describe('resolvePythonBackendOptions', () => {
  it('builds the backend options from the environment', () => {
    expect(resolvePythonBackendOptions(validEnv(), appDir)).toEqual({
      pythonPath: 'python',
      backendDir: join(appDir, 'backend'),
      args: ['-m', 'score_follower', '--log-level', 'info'],
      helloTimeoutMs: 5000,
      shutdownTimeoutMs: 2000,
    });
  });

  it.each([
    [undefined, []],
    ['', []],
    ['0', []],
    ['false', []],
    ['1', ['--trace-latency']],
    [' true ', ['--trace-latency']],
    ['results/run1.jsonl', ['--trace-latency', 'results/run1.jsonl']],
  ])('passes latency tracing %j to the backend as %j', (value, expected) => {
    const options = resolvePythonBackendOptions(validEnv({ SCORE_FOLLOWER_TRACE_LATENCY: value }), appDir);

    expect(options.args).toEqual(['-m', 'score_follower', '--log-level', 'info', ...expected]);
  });

  it('resolves a Python path relative to the app folder', () => {
    mkdirSync(join(appDir, 'venv'));
    writeFileSync(join(appDir, 'venv', 'python'), '');

    const options = resolvePythonBackendOptions(validEnv({ SCORE_FOLLOWER_PYTHON: 'venv/python' }), appDir);

    expect(options.pythonPath).toBe(join(appDir, 'venv', 'python'));
  });

  it('trims whitespace around values', () => {
    const options = resolvePythonBackendOptions(validEnv({ SCORE_FOLLOWER_LOG_LEVEL: '  debug ' }), appDir);

    expect(options.args).toContain('debug');
  });

  it('lists every missing variable', () => {
    const env = validEnv({ SCORE_FOLLOWER_PYTHON: '', SCORE_FOLLOWER_LOG_LEVEL: '   ' });

    expect(() => resolvePythonBackendOptions(env, appDir)).toThrow(
      /Missing environment variables: SCORE_FOLLOWER_PYTHON, SCORE_FOLLOWER_LOG_LEVEL/,
    );
  });

  it('rejects a backend folder that does not exist', () => {
    const env = validEnv({ SCORE_FOLLOWER_BACKEND_DIR: 'missing' });

    expect(() => resolvePythonBackendOptions(env, appDir)).toThrow(/points to a missing directory/);
  });

  it('rejects a Python path that does not exist', () => {
    const env = validEnv({ SCORE_FOLLOWER_PYTHON: 'venv/python' });

    expect(() => resolvePythonBackendOptions(env, appDir)).toThrow(/points to a missing file/);
  });

  it.each(['0', '-5', '1.5', 'soon'])('rejects a timeout of "%s"', (value) => {
    const env = validEnv({ SCORE_FOLLOWER_HELLO_TIMEOUT_MS: value });

    expect(() => resolvePythonBackendOptions(env, appDir)).toThrow(/must be a positive integer/);
  });
});
