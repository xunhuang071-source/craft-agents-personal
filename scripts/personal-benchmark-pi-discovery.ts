import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOfflineEnvironment } from '../packages/pi-agent-server/src/test-fixtures/offline-environment.ts';

type Mode = 'v17-direct' | 'v19-direct' | 'search' | 'codemode';
type Task = 'single' | 'multi';
type Row = Record<string, any>;
const [baseline, candidate, interceptor] = process.argv.slice(2);
if (!baseline || !candidate || !interceptor) {
  throw new Error('Usage: bun --no-env-file scripts/personal-benchmark-pi-discovery.ts BASELINE_PI CANDIDATE_PI INTERCEPTOR');
}
const model = process.env.CRAFT_PI_BENCHMARK_MODEL || 'codex/gpt-6.2-sol';
const port = Number(process.env.CRAFT_PI_BENCHMARK_PORT || '3425');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local gateway port');
const baseUrl = `http://127.0.0.1:${port}/v1`;
const textSchema = { type: 'string' };
const lookup = 'mcp__research__get_project_record';
const records = {
  'north-01': { title: 'North Grid', status: 'overdue', owner: 'Mira' },
  'west-02': { title: 'West Supply', status: 'current', owner: 'Victor' },
  'east-03': { title: 'East Review', status: 'overdue', owner: 'Alan' },
};
const others = ['list_programs','find_meeting_minutes','get_risk_register','list_dependencies','get_vendor_contact','find_invoice','get_audit_workpaper','list_contracts','find_training_plan','get_site_report','list_timesheets','find_issue_log','get_board_packet','find_policy_note','list_audit_cycles','get_survey_export','find_renewal_date','list_assets','get_purchase_order','get_service_level','lookup_cost_center','get_inventory_snapshot','search_release_notes','get_business_case','list_record_templates','read_reference_manual','get_committee_record','list_resource_capacities','get_metric_definition','find_research_abstract','get_strategy_note','list_emergency_drills','get_workflow_run','list_change_requests','get_data_dictionary','find_safety_records','read_operating_procedure','read_monthly_forecast'];
const sourceTools = ['get_project_record', ...others].map((tool, i) => ({
  name: `mcp__${i === 0 ? 'research' : i % 2 === 0 ? 'operations' : 'finance'}__${tool}`,
  readOnly: true,
  description: i === 0 ? 'Get one synthetic project record by its exact record ID. Returns the project title, status, owner and reference notes. Use this for exact project record IDs such as north-01.' :
    `Retrieve ${tool.replaceAll('_', ' ')} for the requested portfolio. It returns entries, scope notes, ownership metadata, and historical references. Use the exact document reference or date range as appropriate. This tool is unrelated to fetching an exact project record ID.`,
  inputSchema: { type: 'object', properties: { id: textSchema, _intent: textSchema, _displayName: textSchema }, required: ['id'] },
  outputSchema: { type: 'object', properties: { title: textSchema, status: textSchema, owner: textSchema, referenceNotes: textSchema }, required: ['title','status','owner','referenceNotes'] },
}));
const prompt = {
  single: 'Use the research source to open project record north-01. Return only its exact project title.',
  multi: 'Read project records north-01, west-02 and east-03 from the research source. Return only the titles of the overdue projects on one line, in the order of those IDs, separated by comma and space.',
};
const expected = { single: 'North Grid', multi: 'North Grid, East Review' };

async function run(mode: Mode, task: Task, repetition: number) {
  const root = await mkdtemp(join(tmpdir(), 'craft-pi190-bench-'));
  const session = join(root, 'workspace', 'sessions', 'test');
  await mkdir(session, { recursive: true });
  const child = spawn(process.execPath, ['--preload', interceptor, mode === 'v17-direct' ? baseline : candidate], {
    cwd: root, env: { ...createOfflineEnvironment(root), CRAFT_PI_TOOL_DISCOVERY: mode === 'search' || mode === 'codemode' ? mode : 'direct', NO_PROXY: '127.0.0.1,localhost' }, stdio: 'pipe',
  });
  const send = (row: Row) => child.stdin.write(JSON.stringify(row) + '\n');
  let started = 0, lastReply = '', input = 0, cacheRead = 0, calls = 0;
  let error: string | undefined;
  const toolNames: string[] = [], requested = new Set<string>();
  const rows = createInterface({ input: child.stdout });
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timeout')), 95000);
      const finish = (failure?: Error) => { clearTimeout(timer); failure ? reject(failure) : resolve(); };
      child.once('error', finish);
      child.once('exit', (code) => finish(new Error(`subprocess exit ${code}`)));
      child.stderr.resume();
      rows.on('line', text => {
        let row: Row;
        try { row = JSON.parse(text); } catch { return; }
        if (row.type === 'ready') {
          send({ type: 'register_tools', tools: sourceTools });
          started = performance.now();
          send({ type: 'prompt', id: 'benchmark', message: prompt[task], systemPrompt: 'You are working with a synthetic read-only project dataset. Use the research tool data for the answer. Use Codemode to batch and filter independent reads if it is available and the task calls for multiple records. Return only the requested answer.' });
        } else if (row.type === 'pre_tool_use_request') {
          send({ type: 'pre_tool_use_response', requestId: row.requestId, action: row.toolName === lookup ? 'allow' : 'block', reason: 'Benchmark allows only fixture record reads' });
        } else if (row.type === 'tool_execute_request') {
          const record = records[row.args.id as keyof typeof records];
          if (row.toolName !== lookup || !record) {
            send({ type: 'tool_execute_response', requestId: row.requestId, result: { isError: true, content: 'Unknown fixture record' } }); return;
          }
          requested.add(row.args.id);
          const data = { ...record, referenceNotes: Array.from({length: 30}, (_, i) => `Archive reference ${i + 1}. This entry documents the household survey, planning permissions, the source of weather readings and the working group attendance. The record uses controlled synthetic data and contains no actual client information.`).join('\n') };
          send({ type: 'tool_execute_response', requestId: row.requestId, result: { isError: false, content: JSON.stringify(data), ...(row.includeStructured ? { structuredContent: data } : {}) } });
        } else if (row.type === 'event') {
          const event = row.event;
          if (event.type === 'tool_execution_start') toolNames.push(event.toolName);
          if (event.type === 'message_end' && event.message?.role === 'assistant') {
            const msg = event.message;
            if (msg.usage) { calls++; input += msg.usage.input + (msg.usage.cacheRead ?? 0) + (msg.usage.cacheWrite ?? 0); cacheRead += msg.usage.cacheRead ?? 0; }
            if (msg.stopReason === 'error') error = String(msg.errorMessage ?? 'provider error').slice(0, 230);
            const text = msg.content.filter((part: Row) => part.type === 'text').map((part: Row) => part.text).join('').trim();
            if (text) lastReply = text;
          }
          if (event.type === 'agent_end' && !event.willRetry) finish();
        } else if (row.type === 'error') error = String(row.message).slice(0, 230);
      });
      send({ type: 'init', model, cwd: root, workingDirectory: root, thinkingLevel: 'off',
        workspaceRootPath: join(root, 'workspace'), workspaceId: 'fixture', sessionId: 'test', sessionPath: session, plansFolderPath: join(session, 'plans'),
        providerType: 'pi_compat', authType: 'none', baseUrl, customEndpoint: { api: 'openai-completions' },
        customModels: [{ id: model, contextWindow: 500000, maxTokens: 4096 }] });
    });
  } catch (err) { error = err instanceof Error ? err.message : String(err); }
  const durationMs = started ? Math.round(performance.now() - started) : null;
  rows.close();
  const exited = new Promise(resolve => child.once('exit', resolve));
  if (child.exitCode === null && child.signalCode === null) {
    send({ type: 'shutdown' });
    await Promise.race([exited, Bun.sleep(1500)]);
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
  await rm(root, { recursive: true, force: true });
  const ok = !error && requested.size === (task === 'single' ? 1 : 3) && lastReply.replace(/[.*`]/g, '').trim() === expected[task];
  const result = { mode, task, repetition, model, ok, durationMs, input, cacheRead, calls, toolNames, error, ...(ok ? {} : { reply: lastReply.slice(0, 230) }) };
  console.log(JSON.stringify(result));
  return result;
}
const modes: Mode[] = ['v17-direct', 'v19-direct', 'search', 'codemode'];
const tasks: Task[] = ['single', 'multi'];
const probe = await run('v19-direct', 'single', 0);
if (!probe.ok || probe.input < 1) process.exit(1);
for (let pass = 0; pass < 5; pass++) {
  for (const task of pass % 2 ? [...tasks].reverse() : tasks) {
    const offset = (pass + (task === 'multi' ? 2 : 0)) % modes.length;
    await Promise.all([...modes.slice(offset), ...modes.slice(0, offset)].map(mode => run(mode, task, pass + 1)));
  }
}
