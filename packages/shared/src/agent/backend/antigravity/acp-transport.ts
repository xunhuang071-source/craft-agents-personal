import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { accessSync, constants } from 'node:fs';

import { preview } from './turn.ts';

export type AcpParams = Record<string, unknown>;
export type AcpHandler = (method: string, params: AcpParams) => Promise<unknown> | unknown;

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer?: ReturnType<typeof setTimeout>;
};

export class AcpError extends Error {
  constructor(readonly code: number, message: string) {
    super(message);
  }
}

export function findAntigravityCli(): string | undefined {
  const search = [join(homedir(), '.local', 'bin'), ...((process.env.PATH ?? '').split(':'))];
  for (const directory of new Set(search.filter(folder => folder.startsWith('/')))) {
    const path = join(directory, 'agy');
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // Desktop applications often start with a shorter PATH than the terminal.
    }
  }
}

export class AntigravityTransport {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, PendingRequest>();
  private readonly exited: Promise<void>;
  private endReason?: Error;
  private nextId = 0;
  private closing?: Promise<void>;

  constructor(command: string, args: string[], cwd: string, private readonly onMessage: AcpHandler, env?: NodeJS.ProcessEnv) {
    this.child = spawn(command, args, { cwd, env, detached: true, stdio: 'pipe' });
    this.child.stderr.resume();
    this.exited = new Promise(resolve => this.child.once('close', () => resolve()));
    this.child.once('error', error => {
      this.fail(new Error(`Could not start Antigravity CLI (${error.name}).`));
    });
    this.child.once('close', (code, signal) => {
      this.fail(new Error(`Antigravity CLI closed (${signal ?? code ?? 'unknown'}).`));
    });
    this.child.stdin.on('error', () => {
      this.fail(new Error('Could not write to Antigravity CLI.'));
    });
    const frames = createInterface({ input: this.child.stdout, crlfDelay: Infinity });
    frames.on('line', line => this.receive(line));
  }

  get failure(): Error | undefined { return this.endReason; }

  request<T>(method: string, params: AcpParams, timeoutMs = 30_000): Promise<T> {
    if (this.endReason) return Promise.reject(this.endReason);
    const id = ++this.nextId;
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs > 0 ? setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Antigravity did not respond to ${method}.`));
      }, timeoutMs) : undefined;
      this.pending.set(id, { resolve: result => resolve(result as T), reject, timer });
      this.send({ id, method, params }).catch(error => this.fail(error));
    });
  }

  notify(method: string, params: AcpParams): Promise<void> {
    return this.send({ method, params });
  }

  close(): Promise<void> {
    return this.closing ??= this.terminate();
  }

  private send(body: AcpParams): Promise<void> {
    if (this.endReason) return Promise.reject(this.endReason);
    return new Promise((resolve, reject) => {
      this.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...body })}\n`, error => {
        if (error) reject(new Error('Could not write to Antigravity CLI.'));
        else resolve();
      });
    });
  }

  private receive(line: string): void {
    if (!line.trim()) return;
    let frame: AcpParams;
    try {
      const parsed: unknown = JSON.parse(line);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      frame = parsed as AcpParams;
    } catch {
      this.fail(new Error('Antigravity CLI returned an invalid ACP message.'));
      void this.close();
      return;
    }
    if (typeof frame.method === 'string') {
      void this.receiveCall(frame.method, frame);
    } else if (typeof frame.id === 'number') {
      const pending = this.pending.get(frame.id);
      if (!pending) return;
      this.pending.delete(frame.id);
      clearTimeout(pending.timer);
      const error = frame.error as { code?: number; message?: string } | undefined;
      if (error) {
        const code = error.code ?? -32603;
        pending.reject(new AcpError(code, code === -32000
          ? 'Antigravity requires sign-in. Sign in with the official agy CLI.'
          : `Antigravity rejected the ACP request (${code}). ${preview(error.message ?? '', 500)}`));
      } else {
        pending.resolve(frame.result);
      }
    }
  }

  private async receiveCall(method: string, frame: AcpParams): Promise<void> {
    let response: AcpParams;
    try {
      response = { result: await this.onMessage(method, (frame.params ?? {}) as AcpParams) ?? null };
    } catch (error) {
      response = { error: { code: error instanceof AcpError ? error.code : -32603,
        message: error instanceof AcpError ? error.message : 'Craft could not handle this ACP request.' } };
    }
    if (frame.id !== undefined) {
      await this.send({ id: frame.id, ...response }).catch(error => this.fail(error));
    }
  }

  private fail(error: Error): void {
    if (this.endReason) return;
    this.endReason = error;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  private async terminate(): Promise<void> {
    this.fail(new Error('Antigravity CLI connection was closed.'));
    this.child.stdin.end();
    const signalGroup = (signal: NodeJS.Signals) => {
      if (!this.child.pid) return;
      try {
        process.kill(-this.child.pid, signal);
      } catch {
        this.child.kill(signal);
      }
    };
    signalGroup('SIGTERM');
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([this.exited, new Promise<void>(resolve => {
      timer = setTimeout(resolve, 1000);
    })]);
    clearTimeout(timer);
    if (this.child.exitCode === null && this.child.signalCode === null) signalGroup('SIGKILL');
    this.child.stdout.destroy();
    this.child.stderr.destroy();
  }
}
