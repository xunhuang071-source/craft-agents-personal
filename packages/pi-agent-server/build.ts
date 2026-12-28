// Adapted from Craft Agents OSS v0.16.0 for the personal Pi 1.4.0 bundle.
// Runtime assets ship flat next to index.js: electron-builder strips node_modules from packaged files.
import type { BunPlugin } from 'bun';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

export const PHOTON_WASM = 'photon_rs_bg.wasm';
export const RESIZE_WORKER = 'image-resize-worker.js';
export const CODEMODE_WORKER = 'codemode-worker.js';
export const QUICKJS_WASM = 'quickjs.wasm';
export const CODEMODE_DOCS = 'docs/codemode.md';
export const BUNDLE_FILES = ['index.js', RESIZE_WORKER, PHOTON_WASM, CODEMODE_WORKER, QUICKJS_WASM, CODEMODE_DOCS] as const;

export interface SourceRewrite {
  name: string;
  filter: RegExp;
  from: string;
  to: string;
}

export const SOURCE_REWRITES: readonly SourceRewrite[] = [
  // Some Magpie Messages streams omit the blank line before the next event.
  // Keep Pi's incremental UTF-8 decoder, error handling and end checks intact.
  ...[
    ['pass gateway framing to Messages', 'iterateAnthropicEvents(response, options?.signal)',
      'iterateAnthropicEvents(response, options?.signal, model.compat?.magpieEvents)'],
    ['scope gateway framing to this request', 'function* iterateAnthropicEvents(response, signal)',
      'function* iterateAnthropicEvents(response, signal, magpieEvents)'],
    ['pass gateway framing to decoder', 'iterateSseMessages(response.body, signal)',
      'iterateSseMessages(response.body, signal, magpieEvents)'],
    ['isolate gateway event decoder', 'function* iterateSseMessages(body, signal)',
      'function* iterateSseMessages(body, signal, magpieEvents)'],
    ['split adjacent Magpie events', 'const sse = new SseDecoder();', `const sse = new SseDecoder();
    if (magpieEvents) {
        const decode = sse.decodeLine.bind(sse);
        sse.decodeLine = line => {
            const prior = line.startsWith('event:') && sse.event && sse.data.length ? sse.flush() : undefined;
            return decode(line) ?? prior;
        };
    }`],
  ].map(([name, from, to]) => ({ name: name!, from: from!, to: to!,
    filter: /[\\/]@earendil-works[\\/]pi-ai[\\/]dist[\\/]api[\\/]anthropic-messages\.js$/ })),
  {
    name: 'one compact size recovery with guarded SDK entry point',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]core[\\/]agent-session\.js$/,
    from: `return compact(preparation, request.model, request.apiKey, request.headers, customInstructions, signal, request.thinkingLevel, this.agent.streamFunction, request.env, this.settingsManager.getRetrySettings(), this._summarizationRetryCallbacks({ source: "compaction", reason }), undefined);`,
    to: `const attempt = () => compact(preparation, request.model, request.apiKey, request.headers, customInstructions, signal, request.thinkingLevel, this.agent.streamFunction, request.env, this.settingsManager.getRetrySettings(), this._summarizationRetryCallbacks({ source: "compaction", reason }), undefined);
        try { return await attempt(); } catch (err) {
            if (signal.aborted || !this.agent.streamFunction.craftReduce?.(err)) throw err;
            return attempt();
        }`,
  },
  // Fail the build if Pi changes either call site. Preserve its auth, merge and journal commit.
  {
    name: 'project old history before generating summaries',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]core[\\/]compaction[\\/]compaction\.js$/,
    from: 'const { firstKeptEntryId, messagesToSummarize, turnPrefixMessages, isSplitTurn, tokensBefore, previousSummary, fileOps, } = preparation;',
    to: 'const { firstKeptEntryId, messagesToSummarize, turnPrefixMessages, isSplitTurn, tokensBefore, previousSummary, fileOps, } = streamFn?.craftPrepare?.(preparation, model, customInstructions) ?? preparation;',
  },
  {
    name: 'independent Pi split summary calls',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]core[\\/]compaction[\\/]compaction\.js$/,
    from: `        let historyText = previousSummary ?? "No prior history.";
        let historyUsage;
        if (messagesToSummarize.length > 0) {
            const historyResult = await generateSummaryWithUsage(messagesToSummarize, model, undefined, apiKey, headers, signal, customInstructions, previousSummary, thinkingLevel, streamFn, env, retry, callbacks, sessionId);
            historyText = historyResult.text;
            historyUsage = historyResult.usage;
        }
        const turnPrefixResult = await generateTurnPrefixSummary(turnPrefixMessages, model, apiKey, headers, env, signal, thinkingLevel, streamFn, retry, callbacks, sessionId, customInstructions);
`,
    to: `        const history = () => messagesToSummarize.length
            ? generateSummaryWithUsage(messagesToSummarize, model, undefined, apiKey, headers, signal, customInstructions, previousSummary, thinkingLevel, streamFn, env, retry, callbacks, sessionId)
            : Promise.resolve({ text: previousSummary ?? "No prior history." });
        const prefix = () => generateTurnPrefixSummary(turnPrefixMessages, model, apiKey, headers, env, signal, thinkingLevel, streamFn, retry, callbacks, sessionId, customInstructions);
        const [historyResult, turnPrefixResult] = streamFn?.craftPair
            ? await streamFn.craftPair(history, prefix, signal) : [await history(), await prefix()];
        const historyText = historyResult.text;
        const historyUsage = historyResult.usage;
`,
  },
  {
    // Bun inlines CJS __dirname as the build machine's path, which never exists on users' machines.
    name: 'photon wasm resolved next to the bundle',
    filter: /[\\/]@silvia-odwyer[\\/]photon-node[\\/]photon_rs\.js$/,
    from: "require('path').join(__dirname, 'photon_rs_bg.wasm')",
    to: `require('path').join(import.meta.dirname, '${PHOTON_WASM}')`,
  },
  {
    // Under Bun the SDK's relative worker path resolves against the cwd, i.e. the user's project.
    name: 'resize worker pinned to the bundle',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]utils[\\/]image-resize\.js$/,
    from: 'resizeImageInWorker("./src/utils/image-resize-worker.ts"',
    to: `resizeImageInWorker(new URL("./${RESIZE_WORKER}", import.meta.url).href`,
  },
  {
    name: 'QuickJS wasm resolved next to the bundle',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]config\.js$/,
    from: 'createRequire(import.meta.url).resolve("quickjs-wasi/quickjs.wasm")',
    to: `join(import.meta.dirname, '${QUICKJS_WASM}')`,
  },
  {
    name: 'codemode worker pinned to the bundle',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]config\.js$/,
    from: 'const specifier = resolveCodemodeWorkerSpecifier(runtime, import.meta.url);',
    to: `const specifier = new URL('./${CODEMODE_WORKER}', import.meta.url);`,
  },
  {
    name: 'codemode documentation resolved next to the bundle',
    filter: /[\\/]@earendil-works[\\/]pi-coding-agent[\\/]dist[\\/]config\.js$/,
    from: 'return resolve(join(getPackageDir(), "docs"));',
    to: `return join(import.meta.dirname, 'docs');`,
  },
];

// Electron-only; reached solely via try/catch probes in shared (openUrl, getElectronLog) that fall back.
export const INLINED_DIRNAME_ALLOWLIST: readonly string[] = [
  'node_modules/electron',
  'node_modules/electron-log/src/main',
];

/** Replaces exactly one occurrence of `rewrite.from`; anything else means the dependency changed. */
export function applyRewrite(source: string, rewrite: SourceRewrite, path: string): string {
  const index = source.indexOf(rewrite.from);
  if (index === -1 || source.indexOf(rewrite.from, index + 1) !== -1) {
    throw new Error(
      `pi-agent-server build: "${rewrite.name}" expected exactly one \`${rewrite.from}\` in ${path}. ` +
        'The dependency changed — re-check whether the rewrite is still needed.',
    );
  }
  return source.slice(0, index) + rewrite.to + source.slice(index + rewrite.from.length);
}

function sourceRewritePlugin(rewrites: readonly SourceRewrite[], applied: Set<string>): BunPlugin {
  return {
    name: 'pi-agent-server-source-rewrites',
    setup(build) {
      const filter = new RegExp(rewrites.map(rewrite => `(?:${rewrite.filter.source})`).join('|'));
      build.onLoad({ filter }, ({ path }) => {
        let contents = readFileSync(path, 'utf8');
        for (const rewrite of rewrites.filter(entry => entry.filter.test(path))) {
          contents = applyRewrite(contents, rewrite, path);
          applied.add(rewrite.name);
        }
        return { contents, loader: 'js' };
      });
    },
  };
}

/** Build-machine paths Bun inlined as `var __dirname = "..."`, relative to `repoRoot` with `/` separators. */
export function findInlinedBuildPaths(bundleSource: string, repoRoot: string): string[] {
  const found = new Set<string>();
  for (const match of bundleSource.matchAll(/var __(?:dirname|filename) = ("(?:[^"\\]|\\.)*")/g)) {
    const inlined = JSON.parse(match[1]!) as string;
    if (!isAbsolute(inlined)) continue;
    const rel = relative(repoRoot, inlined);
    if (rel.startsWith('..') || isAbsolute(rel)) continue;
    found.add(rel.split(sep).join('/'));
  }
  return [...found].sort();
}

function verifyBundle(distDir: string, repoRoot: string): void {
  const missing = BUNDLE_FILES.filter((file) => !existsSync(join(distDir, file)));
  if (missing.length > 0) {
    throw new Error(`pi-agent-server build: missing ${missing.join(', ')} in ${distDir}`);
  }
  for (const file of ['index.js', RESIZE_WORKER]) {
    const unexpected = findInlinedBuildPaths(readFileSync(join(distDir, file), 'utf8'), repoRoot)
      .filter((path) => !INLINED_DIRNAME_ALLOWLIST.includes(path));
    if (unexpected.length > 0) {
      throw new Error(
        `pi-agent-server build: ${file} reads paths that only exist on this machine: ${unexpected.join(', ')}. ` +
          'Ship the asset next to the bundle (see SOURCE_REWRITES), or allowlist it with a justification.',
      );
    }
  }
}

export async function buildPiAgentServer(packageDir: string = import.meta.dir, distDir = join(packageDir, 'dist')): Promise<string> {
  const repoRoot = resolve(packageDir, '..', '..');
  const sdkEntry = Bun.resolveSync('@earendil-works/pi-coding-agent', packageDir);
  const workerEntry = join(dirname(sdkEntry), 'utils', RESIZE_WORKER);
  const photonDir = dirname(Bun.resolveSync('@silvia-odwyer/photon-node', dirname(sdkEntry)));


  const applied = new Set<string>();
  const result = await Bun.build({
    entrypoints: [join(packageDir, 'src', 'index.ts'), workerEntry],
    outdir: distDir,
    naming: '[name].[ext]',
    target: 'bun',
    format: 'esm',
    external: ['koffi'],
    plugins: [sourceRewritePlugin(SOURCE_REWRITES, applied)],
  });
  if (!result.success) {
    throw new AggregateError(result.logs, 'pi-agent-server build failed');
  }
  const skipped = SOURCE_REWRITES.filter((rewrite) => !applied.has(rewrite.name));
  if (skipped.length > 0) {
    throw new Error(
      `pi-agent-server build: rewrites never matched a bundled file: ${skipped.map((r) => r.name).join(', ')}`,
    );
  }

  const sdkDist = dirname(sdkEntry);
  copyFileSync(join(photonDir, PHOTON_WASM), join(distDir, PHOTON_WASM));
  copyFileSync(join(sdkDist, 'bundle', 'chunks', CODEMODE_WORKER), join(distDir, CODEMODE_WORKER));
  copyFileSync(Bun.resolveSync(`quickjs-wasi/${QUICKJS_WASM}`, sdkDist), join(distDir, QUICKJS_WASM));
  mkdirSync(join(distDir, 'docs'), { recursive: true });
  copyFileSync(join(sdkDist, '..', CODEMODE_DOCS), join(distDir, CODEMODE_DOCS));
  verifyBundle(distDir, repoRoot);
  return distDir;
}

if (import.meta.main) {
  const distDir = await buildPiAgentServer(import.meta.dir, process.argv[2]);
  console.log(`pi-agent-server bundle: ${BUNDLE_FILES.map((file) => join(distDir, file)).join(', ')}`);
}
