import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { Emitter } from '../../shared/Emitter';
import type { BackendEvent, BackendStatus } from '../../shared/ipc';
import {
  BACKEND_ERROR_CODES,
  PROTOCOL_VERSION,
  type BackendErrorCode,
  type BackendMethodName,
  type MethodParams,
  type MethodResult,
  type SessionStateChanged,
  type SystemMethods,
  type TrackingPosition,
} from '../../shared/protocol';
import type { Backend } from './Backend';
import { BackendError } from './BackendError';
import { LineSplitter } from './LineSplitter';

export interface PythonBackendOptions {
  pythonPath: string;
  backendDir: string;
  args: string[];
  helloTimeoutMs?: number;
  shutdownTimeoutMs?: number;
}

interface PendingCall {
  method: string;
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
}

type SystemMethodName = keyof SystemMethods;

const DEFAULT_HELLO_TIMEOUT_MS = 10_000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 5_000;
const STDERR_TAIL_LINES = 20;

export class PythonBackend implements Backend {
  private status: BackendStatus = { state: 'starting', name: 'python' };
  private readonly emitter = new Emitter<{ event: BackendEvent }>();
  private readonly pending = new Map<number, PendingCall>();
  private readonly stderrTail: string[] = [];
  private child: ChildProcessWithoutNullStreams | null = null;
  private exited: Promise<void> = Promise.resolve();
  private nextId = 1;
  private shuttingDown = false;

  constructor(private readonly options: PythonBackendOptions) {}

  async start(): Promise<BackendStatus> {
    try {
      this.spawnProcess();
    } catch (error) {
      this.setStatus({ state: 'failed', message: `Could not start Python: ${errorMessage(error)}` });
      return this.getStatus();
    }

    try {
      const hello = await withTimeout(
        this.call('system.hello', { protocolVersion: PROTOCOL_VERSION }),
        this.options.helloTimeoutMs ?? DEFAULT_HELLO_TIMEOUT_MS,
        'The backend did not answer the handshake in time.',
      );
      if (hello.protocolVersion !== PROTOCOL_VERSION) {
        throw new Error(`Protocol version mismatch: frontend ${PROTOCOL_VERSION}, backend ${hello.protocolVersion}.`);
      }
      this.log(`[main] backend ${hello.backendVersion} ready (protocol ${hello.protocolVersion})`);
      this.setStatus({ state: 'running', backendVersion: hello.backendVersion });
    } catch (error) {
      if (this.status.state === 'starting') {
        this.setStatus({ state: 'failed', message: this.withStderrHint(errorMessage(error)) });
      }
      this.child?.kill();
    }
    return this.getStatus();
  }

  async request<M extends BackendMethodName>(method: M, params: MethodParams<M>): Promise<MethodResult<M>> {
    if (this.status.state !== 'running') {
      throw new BackendError('backendUnavailable', `The analysis backend is not running (${this.status.state}).`);
    }
    return (await this.call(method, params)) as MethodResult<M>;
  }

  async shutdown(): Promise<void> {
    const child = this.child;
    if (!child) return;
    this.shuttingDown = true;
    const timeoutMs = this.options.shutdownTimeoutMs ?? DEFAULT_SHUTDOWN_TIMEOUT_MS;

    this.call('system.shutdown', {}).catch(() => undefined);
    child.stdin.end();
    const exitedInTime = await withTimeout(this.exited, timeoutMs, 'timeout').then(
      () => true,
      () => false,
    );
    if (!exitedInTime) {
      console.warn('[main] backend did not exit in time, killing it');
      child.kill();
      await withTimeout(this.exited, 1_000, 'timeout').catch(() => undefined);
    }
  }

  getStatus(): BackendStatus {
    return { ...this.status };
  }

  onEvent(listener: (event: BackendEvent) => void): () => void {
    return this.emitter.on('event', listener);
  }

  private spawnProcess(): void {
    const { pythonPath, backendDir, args } = this.options;
    this.log(`[main] starting ${pythonPath} ${args.join(' ')} (cwd: ${backendDir})`);

    const child = spawn(pythonPath, args, {
      cwd: backendDir,
      env: { ...process.env, PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    this.child = child;

    const stdout = new LineSplitter((line) => this.handleLine(line));
    const stderr = new LineSplitter((line) => this.handleStderr(line));
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stdout.on('end', () => stdout.end());
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.stderr.on('end', () => stderr.end());
    child.stdin.on('error', (error) => console.warn('[main] backend stdin error:', error.message));

    this.exited = new Promise<void>((resolve) => {
      child.once('exit', (code, signal) => {
        this.handleGone(`The backend exited (${signal ?? `code ${code}`}).`);
        resolve();
      });
      child.once('error', (error) => {
        this.handleGone(`Could not run ${pythonPath}: ${error.message}`);
        resolve();
      });
    });
  }

  private handleGone(reason: string): void {
    if (!this.child) return;
    this.child = null;

    const error = new BackendError('backendUnavailable', reason);
    for (const call of this.pending.values()) call.reject(error);
    this.pending.clear();

    if (this.shuttingDown || this.status.state === 'failed') {
      console.log(`[main] ${reason}`);
      return;
    }
    const message = this.withStderrHint(reason);
    this.log(`[main] ${message}`);
    this.setStatus({ state: this.status.state === 'running' ? 'exited' : 'failed', message });
  }

  private call<M extends SystemMethodName>(
    method: M,
    params: SystemMethods[M]['params'],
  ): Promise<SystemMethods[M]['result']>;
  private call(method: BackendMethodName, params: unknown): Promise<unknown>;
  private call(method: string, params: unknown): Promise<unknown> {
    const child = this.child;
    if (!child || !child.stdin.writable) {
      return Promise.reject(new BackendError('backendUnavailable', 'The analysis backend is not running.'));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      const line = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
      child.stdin.write(line, (error) => {
        if (error && this.pending.delete(id)) {
          reject(new BackendError('backendUnavailable', `Could not send ${method}: ${error.message}`));
        }
      });
    });
  }

  private handleLine(line: string): void {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      this.log(`[main] ignoring non-JSON output from the backend: ${line.slice(0, 200)}`);
      return;
    }
    if (!isObject(message)) {
      this.log(`[main] ignoring unexpected message: ${line.slice(0, 200)}`);
      return;
    }

    if ('result' in message || 'error' in message) {
      this.handleResponse(message);
    } else if (typeof message['method'] === 'string') {
      this.handleNotification(message['method'], message['params']);
    } else {
      this.log(`[main] ignoring unexpected message: ${line.slice(0, 200)}`);
    }
  }

  private handleResponse(message: Record<string, unknown>): void {
    const id = message['id'];
    const call = typeof id === 'number' ? this.pending.get(id) : undefined;
    if (!call) {
      this.log(`[main] response for unknown request ${String(id)}: ${JSON.stringify(message['error'] ?? null)}`);
      return;
    }
    this.pending.delete(id as number);
    if ('error' in message) call.reject(toBackendError(message['error'], call.method));
    else call.resolve(message['result']);
  }

  private handleNotification(method: string, params: unknown): void {
    switch (method) {
      case 'tracking.position':
        this.emit({ method, params: params as TrackingPosition });
        break;
      case 'session.stateChanged':
        this.emit({ method, params: params as SessionStateChanged });
        break;
      default:
        this.log(`[main] ignoring unknown notification ${method}`);
    }
  }

  private handleStderr(line: string): void {
    console.log(`[python] ${line}`);
    this.stderrTail.push(line);
    if (this.stderrTail.length > STDERR_TAIL_LINES) this.stderrTail.shift();
    this.emit({ method: 'backend.log', params: { line } });
  }

  private withStderrHint(message: string): string {
    const last = this.stderrTail.at(-1);
    return last ? `${message} Last backend output: ${last}` : message;
  }

  private setStatus(patch: Partial<BackendStatus>): void {
    this.status = { ...this.status, ...patch };
    this.emit({ method: 'backend.statusChanged', params: this.getStatus() });
  }

  private emit(event: BackendEvent): void {
    this.emitter.emit('event', event);
  }

  private log(line: string): void {
    console.log(line);
    this.emit({ method: 'backend.log', params: { line } });
  }
}

function toBackendError(error: unknown, method: string): BackendError {
  const message = isObject(error) && typeof error['message'] === 'string' ? error['message'] : `${method} failed`;
  const data = isObject(error) ? error['data'] : undefined;
  const appCode = isObject(data) ? data['code'] : undefined;
  if (isBackendErrorCode(appCode)) return new BackendError(appCode, message);

  const rpcCode = isObject(error) ? error['code'] : undefined;
  const code: BackendErrorCode = rpcCode === -32601 ? 'unknownMethod' : rpcCode === -32602 ? 'invalidParams' : 'internal';
  return new BackendError(code, message);
}

function isBackendErrorCode(value: unknown): value is BackendErrorCode {
  return typeof value === 'string' && (BACKEND_ERROR_CODES as readonly string[]).includes(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
