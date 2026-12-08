import { app } from 'electron';
import { existsSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import type { PythonBackendOptions } from './PythonBackend';

const REQUIRED_VARS = [
  'SCORE_FOLLOWER_BACKEND_DIR',
  'SCORE_FOLLOWER_PYTHON',
  'SCORE_FOLLOWER_LOG_LEVEL',
  'SCORE_FOLLOWER_HELLO_TIMEOUT_MS',
  'SCORE_FOLLOWER_SHUTDOWN_TIMEOUT_MS',
] as const;

type RequiredVar = (typeof REQUIRED_VARS)[number];

export function resolvePythonBackendOptions(
  env: NodeJS.ProcessEnv = process.env,
  baseDir: string = app.getAppPath(),
): PythonBackendOptions {
  const missing = REQUIRED_VARS.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}. Set them in .env (see .env.example).`);
  }
  const read = (name: RequiredVar): string => (env[name] as string).trim();

  const backendDir = resolve(baseDir, read('SCORE_FOLLOWER_BACKEND_DIR'));
  if (!existsSync(backendDir)) {
    throw new Error(`SCORE_FOLLOWER_BACKEND_DIR points to a missing directory: ${backendDir}`);
  }

  const pythonPath = resolveExecutable(baseDir, read('SCORE_FOLLOWER_PYTHON'));
  if (isAbsolute(pythonPath) && !existsSync(pythonPath)) {
    throw new Error(`SCORE_FOLLOWER_PYTHON points to a missing file: ${pythonPath}`);
  }

  return {
    pythonPath,
    backendDir,
    args: [
      '-m', 'score_follower', '--log-level', read('SCORE_FOLLOWER_LOG_LEVEL'),
      ...traceLatencyArgs(env['SCORE_FOLLOWER_TRACE_LATENCY']),
    ],
    helloTimeoutMs: readPositiveInt('SCORE_FOLLOWER_HELLO_TIMEOUT_MS', read('SCORE_FOLLOWER_HELLO_TIMEOUT_MS')),
    shutdownTimeoutMs: readPositiveInt('SCORE_FOLLOWER_SHUTDOWN_TIMEOUT_MS', read('SCORE_FOLLOWER_SHUTDOWN_TIMEOUT_MS')),
  };
}

function traceLatencyArgs(value: string | undefined): string[] {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '' || /^(0|false)$/i.test(trimmed)) return [];
  if (/^(1|true)$/i.test(trimmed)) return ['--trace-latency'];
  return ['--trace-latency', trimmed];
}

function resolveExecutable(baseDir: string, value: string): string {
  return /[\\/]/.test(value) ? resolve(baseDir, value) : value;
}

function readPositiveInt(name: string, value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer (milliseconds), got "${value}"`);
  }
  return parsed;
}
