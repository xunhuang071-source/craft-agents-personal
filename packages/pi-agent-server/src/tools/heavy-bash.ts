import { closeSync, constants, openSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createLocalBashOperations, type BashOperations } from '@earendil-works/pi-coding-agent';
import { isHeavyCommand } from './heavy-command.ts';

// Darwin sys/fcntl.h. Node does not export O_EXLOCK. Only use it on macOS.
const O_EXLOCK = 0x20;
const threadLimits = ['OMP_NUM_THREADS', 'OMP_THREAD_LIMIT', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS',
  'VECLIB_MAXIMUM_THREADS', 'NUMEXPR_NUM_THREADS', 'OPENCV_FOR_THREADS_NUM', 'RAYON_NUM_THREADS'];

function backgroundEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const limited = { ...env };
  for (const key of threadLimits) {
    const n = Number(env[key]);
    if (!Number.isInteger(n) || n < 1 || n > 2) limited[key] = '2';
  }
  return limited;
}

// A single kernel-held lock spans all Pi processes for this user. Keep the empty
// inode in place: unlinking it would allow another opener to lock a different file.
// Closing the descriptor or exiting the process releases it without stale PID files.
async function acquire(path: string, deadline: number, timeout?: number, signal?: AbortSignal): Promise<number> {
  const flags = constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK | O_EXLOCK;
  for (;;) {
    if (signal?.aborted) throw new Error('aborted');
    const left = deadline - performance.now();
    if (left <= 0) throw new Error(`timeout:${timeout}`);
    try {
      return openSync(path, flags, 0o600);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EAGAIN') throw err;
    }
    try {
      await delay(Math.min(200, left), undefined, { signal });
    } catch (err) {
      if (signal?.aborted) throw new Error('aborted');
      throw err;
    }
  }
}

/** Wrap only the local exec backend, after Craft permission hooks and SDK environment setup. */
export function createScheduledBashOperations(
  local: BashOperations = createLocalBashOperations(),
  directory = tmpdir(),
): BashOperations {
  if (process.platform !== 'darwin') return local;
  const path = join(directory, `craft-pi-heavy-${process.getuid!()}.lock`);
  return {
    async exec(command, cwd, options) {
      const { timeout, signal } = options;
      // Let the SDK report invalid timeouts with its normal validation messages.
      if (!isHeavyCommand(command) || (timeout !== undefined &&
        (!Number.isFinite(timeout) || timeout <= 0 || timeout * 1000 > 2_147_483_647))) {
        return local.exec(command, cwd, options);
      }
      const deadline = timeout === undefined ? Infinity : performance.now() + timeout * 1000;
      const fd = await acquire(path, deadline, timeout, signal);
      try {
        if (signal?.aborted) throw new Error('aborted');
        const left = deadline - performance.now();
        if (left <= 0) throw new Error(`timeout:${timeout}`);
        // Lower only this shell and its descendants. Keep the submitted command
        // intact, including pipelines, redirections, quoting and explicit flags.
        return await local.exec('/usr/bin/renice -n 10 -p "$$" >/dev/null 2>&1 || :; ' + command, cwd, {
          ...options,
          env: backgroundEnv(options.env ?? process.env),
          timeout: timeout === undefined ? undefined : left / 1000,
        });
      } catch (err) {
        // Keep the SDK's timeout subtype and report the whole budget including queue time.
        if (timeout !== undefined && err instanceof Error && err.message.startsWith('timeout:')) {
          err.message = `timeout:${timeout}`;
        }
        throw err;
      } finally {
        closeSync(fd);
      }
    },
  };
}
