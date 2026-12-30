import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBashToolDefinition, type BashOperations } from '@earendil-works/pi-coding-agent';
import { createScheduledBashOperations } from './heavy-bash.ts';

const options = { onData: () => {}, env: { PATH: '/usr/bin:/bin', OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '16' } };
const heavy = 'ffmpeg -i input.mov output.mp4';
const success = { exitCode: 0 };

describe.skipIf(process.platform !== 'darwin')('macOS heavy shell scheduling', () => {
  let directory: string;
  beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'heavy-bash-')); });
  afterEach(() => { rmSync(directory, { recursive: true, force: true }); });

  test('serializes heavy jobs but passes ordinary commands and their options through immediately', async () => {
    const order: string[] = [];
    const local: BashOperations = {
      async exec(command, cwd, opts) {
        expect(cwd).toBe(directory);
        if (command === 'git status') {
          expect(opts).toBe(options);
          order.push('ordinary');
          return success;
        }
        expect(opts.env?.OMP_NUM_THREADS).toBe('1');
        expect(opts.env?.OPENBLAS_NUM_THREADS).toBe('2');
        expect(opts.env?.VECLIB_MAXIMUM_THREADS).toBe('2');
        expect(opts.env?.PATH).toBe(options.env.PATH);
        const label = command.endsWith(heavy) ? 'first' : 'second';
        order.push(label);
        await Bun.sleep(40);
        order.push(`${label} done`);
        return success;
      },
    };
    const ops = createScheduledBashOperations(local, directory);
    const first = ops.exec(heavy, directory, options);
    await Bun.sleep(1);
    const second = ops.exec('python3 video.py', directory, { ...options, timeout: 2 });
    await ops.exec('git status', directory, options);
    await Promise.all([first, second]);
    expect(order).toEqual(['first', 'ordinary', 'first done', 'second', 'second done']);
    expect(options.env.OPENBLAS_NUM_THREADS).toBe('16');
  });

  test('another Pi process holds the slot until exit, queued cancellation and timeout never start a child', async () => {
    const module = join(import.meta.dir, 'heavy-bash.ts');
    // A second Bun process exits inside exec without running the wrapper finally block.
    const child = Bun.spawn([process.execPath, '-e', `
      import { createScheduledBashOperations } from ${JSON.stringify(module)};
      const ops = createScheduledBashOperations({ async exec() {
        console.log('holding');
        for await (const _ of Bun.stdin.stream()) break;
        process.exit(0);
      } }, process.cwd());
      await ops.exec('tesseract input.png stdout', process.cwd(), {onData() {}});
    `], { cwd: directory, stdin: 'pipe', stdout: 'pipe', stderr: 'inherit' });
    let calls = 0;
    const ops = createScheduledBashOperations({ async exec() { calls++; return success; } }, directory);
    try {
      const ready = await child.stdout.getReader().read();
      expect(new TextDecoder().decode(ready.value).trim()).toBe('holding');
      const abort = new AbortController();
      const waiting = ops.exec(heavy, directory, { ...options, signal: abort.signal });
      abort.abort();
      await expect(waiting).rejects.toThrow('aborted');
      await expect(ops.exec(heavy, directory, { ...options, timeout: 0.05 })).rejects.toThrow('timeout:0.05');
      expect(calls).toBe(0);
    } finally {
      child.stdin.end();
      await child.exited;
    }
    expect(child.exitCode).toBe(0);
    await expect(ops.exec(heavy, directory, { ...options, timeout: 1 })).resolves.toEqual(success);
    expect(calls).toBe(1);
  }, 10000);

  test('deducts wait time, releases on failure, and reports the requested timeout', async () => {
    const first = createScheduledBashOperations({ async exec() { await Bun.sleep(50); throw new Error('failed'); } }, directory);
    let remaining = 0;
    const second = createScheduledBashOperations({ async exec(_, __, opts) {
      remaining = opts.timeout!;
      throw new Error(`timeout:${remaining}`);
    } }, directory);
    const failed = first.exec(heavy, directory, options);
    const timed = second.exec(heavy, directory, { ...options, timeout: 2 });
    await expect(failed).rejects.toThrow('failed');
    await expect(timed).rejects.toThrow('timeout:2');
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(1.96);
  });

  test('real SDK keeps output, shell quoting, exit codes, timeout and abort handling intact', async () => {
    const operations = createScheduledBashOperations(undefined, directory);
    const tool = createBashToolDefinition(directory, { operations });
    const run = (command: string, timeout: number, signal?: AbortSignal) =>
      tool.execute('test', { command, timeout }, signal, undefined, undefined!);
    const command = `ffmpeg() { printf '%s|%s|' "$1" "$OMP_THREAD_LIMIT"; /bin/ps -o nice= -p "$$"; return 7; }; ffmpeg 'a $x; b'`;
    const result = await run(command, 2);
    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({ type: 'text', text: expect.stringMatching(/a \$x; b\|[12]\|\s*1\d[\s\S]*Command exited with code 7/) });
    const slow = 'ffmpeg() { /bin/sleep 0.4; }; ffmpeg example';
    await expect(run(slow, 0.08)).rejects.toThrow('Command timed out after 0.08 seconds');
    const abort = new AbortController();
    const task = run(slow, 2, abort.signal);
    await Bun.sleep(50);
    abort.abort();
    await expect(task).rejects.toThrow('Command aborted');
    await expect(run(heavy, 0)).rejects.toThrow('Invalid timeout');
    const after = await run('ffmpeg() { printf recovered; }; ffmpeg example', 2);
    expect(after.content[0]).toEqual({ type: 'text', text: 'recovered' });
  });
});
