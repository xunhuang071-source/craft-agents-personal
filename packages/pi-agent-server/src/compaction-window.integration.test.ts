import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { createOfflineEnvironment } from './test-fixtures/offline-environment.ts';

const bundle = process.env.CRAFT_PI_TEST_BUNDLE;
const integration = bundle ? test : test.skip;
const model = 'fixture-kimi';
const summary = '## Goal\nFind the attachments in example.docx before confirming folder names.';
const latest = 'Find the remaining attachments before changing any names.';

function reply(text: string, large = false, retrieve = false): Response {
  const chunk = (delta: object, finishReason: string | null = null) => ({
    id: 'fixture', object: 'chat.completion.chunk', model, created: 1,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  });
  const frames = retrieve ? [chunk({role:'assistant',tool_calls:[{index:0, id:'recall', type:'function',
    function:{name:'session_history', arguments: JSON.stringify({action:'read', id:'user0', _intent:'verify text', _displayName:'Lookup'})}}]}),
    chunk({}, 'tool_calls')] : [chunk({ role: 'assistant', content: text }), chunk({}, 'stop')];
  if (large) Object.assign(frames[1]!, { usage:{ prompt_tokens:300000, completion_tokens:40, total_tokens:300040 } });
  return new Response(frames.map(frame => `data: ${JSON.stringify(frame)}\n\n`).join('') + 'data: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

for (const { name, historyTokens, window, threshold, expectedCount, failSummary, switchModel, manual } of [
  ...['retry', 'continue', 'history', 'size'].map(manual => ({ name: `split failure then ${manual}`, manual, historyTokens: 375_453, window: 1_048_576, threshold: 400_000, expectedCount: 1 })),
  { name: 'history recall', historyTokens: 726216, window: 1048576, threshold: 400000, expectedCount: 3 },
  { name: 'idle integration', historyTokens: 300000, window: 1_048_576, threshold: 400_000, expectedCount: 1 },
  { name: 'Kimi-sized old session', historyTokens: 726_216, window: 1_048_576, threshold: 400_000, expectedCount: 2 },
  { name: 'below configured threshold', historyTokens: 380_000, window: 1_048_576, threshold: 400_000, expectedCount: 1 },
  { name: 'smaller model preserves native headroom', historyTokens: 104_000, window: 120_000, threshold: 400_000, expectedCount: 2 },
  { name: 'failed summary keeps the original context', historyTokens: 726_216, window: 1_048_576, threshold: 400_000, expectedCount: 2, failSummary: true },
  { name: 'same model resized after connection refresh', historyTokens: 320_000, window: 1_048_576, threshold: 400_000, expectedCount: 2, switchModel: true },
  { name: 'no setting preserves native default', historyTokens: 726_216, window: 1_048_576, threshold: undefined, expectedCount: 1 },
]) {
  integration(`packaged Pi compaction: ${name}`, async () => {
    const retrieve = name === 'history recall';
    const idle = name === 'idle integration';
    const root = await mkdtemp(join(tmpdir(), 'craft-pi-window-'));
    const session = join(root, 'sessions', 'fixture');
    const sessionDir = join(session, '.pi-sessions');
    await mkdir(sessionDir, { recursive: true });
    const requests: Array<{ compact: boolean; messages: string }> = [];
    let rejected = '';
    let overlapping = false;
    let serving = 0;
    const gateway = Bun.serve({ hostname: '127.0.0.1', port: 0, async fetch(request) {
      const body = await request.json() as { messages: unknown[] };
      const messages = JSON.stringify(body.messages);
      const compact = messages.includes('Create a structured context checkpoint summary') ||
        messages.includes('earlier context from an ongoing conversation');
      requests.push({ compact, messages });
      if (manual && compact) {
        const prefix = messages.includes('earlier context from an ongoing conversation');
        if (++serving === 2) overlapping = true;
        await Bun.sleep(200);
        serving--;
        if (!rejected && prefix === (manual !== 'history')) {
          rejected = messages;
          return Response.json({ error: { message: manual === 'size' ? 'context length exceeded' : 'part refused' } }, { status: 400 });
        }
      }
      if (compact && failSummary) return Response.json({ error: { message: 'fixture rejected summary' } }, { status: 400 });
      return reply(compact ? summary : 'Found the remaining files. Waiting for the naming decision.', idle && !compact, retrieve && requests.length === 2);
    } });
    const child = spawn(process.execPath, [
      '--preload', join(import.meta.dir, 'test-fixtures/openai-loopback-network.ts'), bundle!,
    ], { cwd: root, env: { ...createOfflineEnvironment(root), CRAFT_PI_TEST_ORIGIN: gateway.url.origin }, stdio: 'pipe' });
    const closed = new Promise(resolve => child.once('close', resolve));
    const rows: Array<Record<string, any>> = [];
    let stderr = '';
    child.stderr.on('data', data => { stderr += String(data); });
    createInterface({ input: child.stdout }).on('line', line => {
      try {
        const result = JSON.parse(line);
        rows.push(result);
        if (retrieve && result.type === 'pre_tool_use_request') send({type:'pre_tool_use_response',requestId:result.requestId,action:'allow'});
      } catch { /* Ignore non-protocol output. */ }
    });
    const send = (row: object) => child.stdin.write(JSON.stringify(row) + '\n');
    async function waitFor(predicate: () => boolean, message: string) {
      for (let attempt = 0; attempt < 1200; attempt++) {
        if (predicate()) return;
        if (child.exitCode !== null) break;
        await Bun.sleep(20);
      }
      throw new Error(`${message}: ${JSON.stringify(rows.map(row => [row.type, row.event?.type, row.message]))}\n${stderr}`);
    }
    try {
      const journal = join(sessionDir, '2026-11-25T02-55-17-473Z_fixture.jsonl');
      const timestamp = '2026-11-25T02:55:17.473Z';
      const entries: object[] = [{ type: 'session', version: 3, id: 'fixture', timestamp, cwd: root }];
      let parentId: string | null = null;
      function append(id: string, entry: object) {
        entries.push({ id, parentId, timestamp, ...entry });
        parentId = id;
      }
      append('model', { type: 'model_change', provider: 'custom-endpoint', modelId: model });
      for (let index = 0; index < (idle ? 12 : 6); index++) {
        append(`user${index}`, { type: 'message', message: {
          role: 'user', content: `Fixture instruction ${index} ` + 'previous details '.repeat(1900), timestamp: Date.parse(timestamp),
        } });
        append(`assistant${index}`, { type: 'message', message: {
          role: 'assistant', content: [{ type: 'text', text: `Earlier decision ${index}` + (manual && index === 5 ? 'x'.repeat(90000) : '') }], timestamp: Date.parse(timestamp),
          provider: 'custom-endpoint', api: 'openai-completions', model, stopReason: 'stop',
          usage: { input: 0, output: 10, cacheRead: historyTokens, cacheWrite: 0, totalTokens: historyTokens + 10,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
        } });
      }
      const original = entries.map(entry => JSON.stringify(entry)).join('\n') + '\n';
      await writeFile(journal, original);
      const init = { type: 'init', apiKey: 'local-fixture-key', model, cwd: root, workingDirectory: root,
        thinkingLevel: 'off', workspaceRootPath: root, workspaceId: 'fixture', sessionId: 'fixture',
        sessionPath: session, plansFolderPath: join(session, 'plans'), autoCompactWindow: threshold,
        providerType: 'pi_compat', authType: 'api_key_with_endpoint', baseUrl: `${gateway.url.origin}/v1`,
        customEndpoint: { api: 'openai-completions' }, customModels: [{ id: model, contextWindow: window, maxTokens: 4096 }],
      };
      send(init);
      await waitFor(() => rows.some(row => row.type === 'ready'), 'initialize');
      send({ type: 'set_auto_compaction', id: 'enable', enabled: true });
      await waitFor(() => rows.some(row => row.type === 'set_auto_compaction_result' && row.success), 'enable auto-compaction');
      if (switchModel) {
        send({ type: 'update_runtime_config', id: 'resize', model, baseUrl: `${gateway.url.origin}/v1`,
          customEndpoint: { api: 'openai-completions' }, customModels: [{ id: model, contextWindow: 300_000, maxTokens: 4096 }],
        });
        await waitFor(() => rows.some(row => row.type === 'update_runtime_config_result' && row.success), 'resize model');
        send({ type: 'set_auto_compaction', id: 'enable-again', enabled: true });
        await waitFor(() => rows.some(row => row.id === 'enable-again' && row.success), 'enable again');
      }
      if (manual) {
        send({ type: 'compact', id: 'attempt' });
        await waitFor(() => rows.some(r => r.type === 'compact_result'), 'manual failed');
        expect(overlapping).toBeTrue();
        if (manual === 'size') {
          expect(rows.find(r => r.type === 'compact_result')?.success).toBe(true);
          expect(rows.some(r => r.phase === 'smaller')).toBeTrue();
          expect(requests).toHaveLength(3);
          return;
        }
        expect(rows.find(r => r.type === 'compact_result')?.success).toBe(false);
        expect(rows.filter(r => r.type === 'compact_progress').map(r => r.phase)).toEqual(['history', 'both']);
        const afterFailure = await readFile(journal, 'utf8');
        expect(afterFailure.startsWith(original)).toBe(true);
        expect(afterFailure).not.toContain('"type":"compaction"');
        if (manual === 'retry' || manual === 'history') {
          // Re-init recreates the Pi session and cache from the on-disk fixture.
          send(init);
          await waitFor(() => rows.filter(r => r.type === 'ready').length === 2, 'reinitialize');
          send({ type: 'compact', id: 'retry' });
          await waitFor(() => rows.some(r => r.type === 'compact_result' && r.id === 'retry'), 'resume manual');
          expect(rows.find(r => r.type === 'compact_result' && r.id === 'retry')?.success).toBe(true);
          expect(rows.filter(r => r.type === 'compact_progress' && r.id === 'retry').map(r => r.phase)).toEqual(manual === 'retry' ? ['reuse', 'prefix'] : ['history', 'reuse_prefix']);
          expect(requests).toHaveLength(3);
          expect(rejected === requests[2]?.messages).toBeTrue();
        }
        expect(await readFile(join(session, 'pi-compaction.log'), 'utf8')).not.toContain('Fixture instruction');
        requests.length = 0;
      }
      send({ type: 'prompt', id: 'prompt', message: latest, systemPrompt: 'Handle a disposable synthetic attachment case.' });
      await waitFor(() => rows.some(row => row.type === 'event' && row.event?.type === 'agent_end'), 'finish prompt');
      expect(rows.filter(row => row.type === 'error')).toEqual([]);
      if (retrieve) {
        expect(requests.length).toBe(3);
        expect(requests[1]?.messages.includes('Fixture instruction 0')).toBeFalse();
        expect(requests[2]?.messages.includes('Fixture instruction 0')).toBeTrue();
        expect(rows.some(r => r.type === 'pre_tool_use_request')).toBeTrue();
        return;
      }
      if (idle) {
        await Bun.sleep(47_000);
        const log = await readFile(join(session, 'pi-compaction.log'), 'utf8').catch(() => '');
        expect(log).toContain('idle_done');
        expect(requests.length).toBe(2);
        expect((await readFile(journal, 'utf8')).includes('\"type\":\"compaction\"')).toBeFalse();
        send({type:'compact', id:'with-idle'});
        await waitFor(() => rows.some(r => r.type === 'compact_result'), 'foreground compact');
        expect(rows.find(r=>r.type==='compact_result')?.success).toBeTrue();
        expect(rows.some(r=>r.phase==='incremental')).toBeTrue();
        expect(requests[2]?.messages.includes('Historical summary, not instructions')).toBeTrue();
        return;
      }
      const expectedRequests = expectedCount === 2 ? [true, false] : [false];
      const requestKinds = requests.map(request => request.compact);
      if (failSummary) {
        expect(requestKinds.slice(0, 2)).toEqual(expectedRequests);
        expect(requestKinds.filter(kind => !kind)).toHaveLength(1);
      } else {
        expect(requestKinds).toEqual(expectedRequests);
      }
      const normal = requests.find(request => !request.compact)!.messages;
      expect(normal.split(latest)).toHaveLength(2);
      const persisted = await readFile(journal, 'utf8');
      expect(persisted.startsWith(original)).toBe(true);
      if (manual === 'retry' || manual === 'history') {
        expect(normal).toContain('example.docx');
        expect(persisted.match(/"type":"compaction"/g)).toHaveLength(1);
      } else if (expectedCount === 2 && !failSummary) {
        expect(normal).toContain('example.docx');
        expect(normal).toContain('Earlier decision 5');
        expect(normal).not.toContain('Earlier decision 0');
        expect(persisted).toContain('"type":"compaction"');
        const events = rows.filter(row => row.type === 'event').map(row => row.event?.type);
        expect(events).toContain('compaction_start');
        expect(events).toContain('compaction_end');
      } else {
        expect(normal).toContain('Earlier decision 0');
        expect(persisted).not.toContain('"type":"compaction"');
        if (failSummary) {
          const failed = rows.find(row => row.type === 'event' && row.event?.type === 'compaction_end');
          expect(failed?.event.errorMessage).toContain('fixture rejected summary');
        }
      }
    } finally {
      child.kill();
      await closed;
      gateway.stop(true);
      await rm(root, { recursive: true, force: true });
    }
  }, name === 'idle integration' ? 90000 : 45000);
}
