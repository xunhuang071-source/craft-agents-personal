import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createOfflineEnvironment } from './test-fixtures/offline-environment.ts';

/**
 * Smoke test against the built single-file bundle.
 */

const packageDir = dirname(import.meta.dir);
const bundlePath = process.env.CRAFT_PI_TEST_BUNDLE || join(packageDir, 'dist', 'index.js');
const blockNetworkPreloadPath = join(import.meta.dir, 'test-fixtures', 'block-network.ts');
const RUN_TIMEOUT_MS = 30_000;

let scratchDir: string;

beforeAll(() => {
  scratchDir = mkdtempSync(join(tmpdir(), 'pi-bundle-smoke-'));
  const build = process.env.CRAFT_PI_TEST_BUNDLE ? { status: 0, stderr: '', stdout: '' } : spawnSync(process.execPath, [
    'build', 'packages/pi-agent-server/src/index.ts',
    '--outfile=packages/pi-agent-server/dist/index.js', '--target=bun', '--format=esm', '--external', 'koffi',
  ], { cwd: join(packageDir, '../..'), env: createOfflineEnvironment(scratchDir), stdio: 'pipe', timeout: 120_000 });
  if (build.status !== 0) {
    throw new Error(`bundle build failed: ${build.stderr?.toString() ?? build.stdout?.toString()}`);
  }
  mkdirSync(join(scratchDir, 'plans'), { recursive: true });
});

afterAll(() => {
  if (scratchDir) rmSync(scratchDir, { recursive: true, force: true });
});

/** Spawn the bundle, send JSONL messages, and collect output until `done` matches or timeout. */
function driveBundle(messages: object[], done: (output: string) => boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--preload', blockNetworkPreloadPath, bundlePath], {
      cwd: scratchDir,
      env: createOfflineEnvironment(scratchDir),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    const finish = (error?: Error) => {
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve(output);
    };
    const timer = setTimeout(
      () => finish(new Error(`timed out waiting for terminal marker; output so far:\n${output.slice(-2000)}`)),
      RUN_TIMEOUT_MS,
    );
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (done(output)) finish();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => finish(err));
    child.on('exit', () => {
      if (!done(output)) finish(new Error(`bundle exited early; output:\n${output.slice(-2000)}`));
    });
    for (const msg of messages) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
  });
}

describe('pi-agent-server bundle', () => {
  it('statically loads Bedrock to its blocked Node transport without dynamic module resolution', async () => {
    const output = await driveBundle([
      {
        type: 'init', managedProvider: 'antigravity', apiKey: '',
        model: 'amazon.nova-2-lite-v1:0', cwd: scratchDir, workingDirectory: scratchDir,
        thinkingLevel: 'off', workspaceRootPath: scratchDir, sessionId: 'bedrock-smoke',
        sessionPath: join(scratchDir, 'bedrock-session'), plansFolderPath: join(scratchDir, 'plans'),
        providerType: 'pi', authType: 'api_key',
        piAuth: { provider: 'amazon-bedrock', credential: { type: 'api_key', key: 'fixture-bedrock-bearer' } },
      },
      { type: 'prompt', id: 'bedrock', message: 'offline fixture', systemPrompt: 'Offline smoke.' },
    ], out => out.includes('OFFLINE_NODE_NETWORK_BLOCKED') || out.includes('Cannot find module') || out.includes('No API key found'));
    expect(output).not.toContain('Cannot find module');
    expect(output).not.toContain('No API key found');
    expect(output).not.toContain('OAuth auth derivation failed');
    expect(output).toContain('OFFLINE_NODE_NETWORK_BLOCKED');
  }, RUN_TIMEOUT_MS);
});
