import { randomUUID } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { AntigravityAgent } from '../packages/shared/src/agent/backend/antigravity/agent.ts';

const [model, label, accountConfig] = process.argv.slice(2);
if (!model || !label || !accountConfig || resolve(accountConfig) !== process.env.CRAFT_CONFIG_DIR) {
  throw new Error('Set CRAFT_CONFIG_DIR to the authorized Antigravity profile root and pass MODEL LABEL PROFILE_ROOT.');
}

const workspace = await mkdtemp(join(tmpdir(), 'craft-acp-benchmark-'));
const files = { 'sales.txt': 'Codes: ORANGE, INDIGO.\n', 'design.txt': 'Codes: VIOLET, OCHRE.\n', 'stock.txt': 'Codes: GREEN, COPPER.\n' };
const agent = new AntigravityAgent({ provider: 'pi', providerType: 'antigravity_acp', model, thinkingLevel: 'medium',
  workspace: { id: randomUUID(), name: 'ACP benchmark', slug: 'acp-benchmark', rootPath: workspace, createdAt: 0 },
  session: { id: randomUUID(), workingDirectory: workspace } });
agent.setPermissionMode('safe');

try {
  for (const [name, contents] of Object.entries(files)) await writeFile(join(workspace, name), contents, { mode: 0o400 });
  await chmod(workspace, 0o500);
  const prompts = [
    { case: 'new', prompt: 'For this performance test, remember the code ASH. Reply exactly: READY. Do not use tools.', expected: /^READY\.?$/i },
    { case: 'same-session', prompt: 'What code did I ask you to remember? Reply with the code only. Do not use tools.', expected: /^ASH\.?$/i },
    { case: 'three-reads', prompt: 'Use read_file once each on sales.txt, design.txt, and stock.txt in the current directory. Do not use other tools. Reply with the six codes only.', expected: /(?=.*ORANGE)(?=.*INDIGO)(?=.*VIOLET)(?=.*OCHRE)(?=.*GREEN)(?=.*COPPER)/is },
  ];
  for (const scenario of prompts) {
    const started = performance.now();
    let firstTextMs: number | null = null;
    let firstToolMs: number | null = null;
    let error = false;
    let toolResults = 0;
    let timeout = false;
    let answer = '';
    let occupancyReported = false;
    const reads = new Set<string>();
    const timer = setTimeout(() => { timeout = true; void agent.abort(); }, 90_000);
    try {
      for await (const event of agent.chat(scenario.prompt)) {
        const elapsed = Math.round(performance.now() - started);
        if (event.type === 'text_delta') {
          firstTextMs ??= elapsed;
          answer += event.text;
        } else if (event.type === 'tool_start') {
          firstToolMs ??= elapsed;
          const path = event.input.Path ?? event.input.AbsolutePath;
          if (typeof path === 'string' && Object.hasOwn(files, basename(path))) reads.add(basename(path));
        } else if (event.type === 'tool_result' && !event.isError && /ORANGE|VIOLET|GREEN/.test(event.result)) {
          toolResults++;
        } else if (event.type === 'context_usage') {
          occupancyReported ||= event.contextUsage.usedTokens !== null;
        } else if (event.type === 'error' || event.type === 'typed_error') {
          error = true;
        }
      }
    } finally { clearTimeout(timer); }
    const returnedExpected = scenario.expected.test(answer.trim());
    console.log(JSON.stringify({ label, case: scenario.case, firstTextMs, firstToolMs,
      finishedMs: Math.round(performance.now() - started), reads: reads.size, toolResults, occupancyReported,
      success: !error && !timeout && returnedExpected && (scenario.case !== 'three-reads' || reads.size === 3), timeout }));
  }
} finally {
  await agent['session']?.close();
  agent.destroy();
  await chmod(workspace, 0o700);
  await rm(workspace, { recursive: true, force: true });
}
