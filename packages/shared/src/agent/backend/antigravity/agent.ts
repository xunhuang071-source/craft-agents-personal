import type { AgentEvent } from '@craft-agent/core/types';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { BaseAgent } from '../../base-agent.ts';
import type { FileAttachment } from '../../../utils/files.ts';
import { expandPath } from '../../../utils/paths.ts';
import type { LLMQueryRequest, LLMQueryResult } from '../../llm-tool.ts';
import { applyGuardedModeCheck } from '../../core/guarded-mode.ts';
import { getBrowserToolEnabled } from '../../../config/storage.ts';
import type { ProxyToolDef } from '../../../mcp/mcp-pool.ts';
import { getSessionScopedToolCallbacks } from '../../session-scoped-tools.ts';
import { executeBrowserToolCommand } from '../../browser-tool-runtime.ts';
import { getSessionToolProxyDefs } from '../pi/session-tool-defs.ts';
import { runPreToolUseChecks } from '../../core/pre-tool-use.ts';
import { getSessionDataPath, getSessionPlansPath } from '../../../sessions/storage.ts';
import { McpPoolServer } from '../../../mcp/pool-server.ts';
import { EventQueue } from '../event-queue.ts';
import { AbortReason, type BackendConfig, type ChatOptions } from '../types.ts';
import { AntigravitySession, type AntigravityContent } from './acp-session.ts';
import type { AcpParams } from './acp-transport.ts';
import { antigravityEnvironment, antigravityProfileDirectory } from './cli-profile.ts';

export class AntigravityAgent extends BaseAgent {
  protected backendName = 'Antigravity ACP';
  protected override _supportsBranching = false;
  private session?: AntigravitySession;
  private providerSessionId: string | null;
  private poolServer?: McpPoolServer;
  private readonly mcpToken = randomUUID();
  private queue?: EventQueue;
  private turnCancelled = false;
  private pendingApprovals = new Map<string, (value: boolean) => void>();
  private activeTools = new Map<string, { name: string; kind?: string; readPath?: string }>();
  private text = '';

  constructor(config: BackendConfig) {
    super(config, '');
    this.providerSessionId = config.session?.sdkSessionId ?? null;
  }

  override async postInit() {
    const sources = this.config.initialSources;
    if (sources) {
      this.setAllSources(sources.enabledSources);
      await this.setSourceServers(sources.mcpServers, sources.apiServers, sources.enabledSlugs);
    }
    return super.postInit();
  }

  override getSessionId(): string | null { return this.providerSessionId; }
  override setSessionId(id: string | null): void { this.providerSessionId = id; }
  isProcessing(): boolean { return Boolean(this.queue); }

  async abort(): Promise<void> {
    if (!this.queue) return;
    this.turnCancelled = true;
    for (const settle of this.pendingApprovals.values()) settle(false);
    await this.session?.cancel();
  }

  forceAbort(_reason: AbortReason): void { void this.abort(); }

  override destroy(): void {
    void this.session?.close();
    void this.poolServer?.stop();
    for (const settle of this.pendingApprovals.values()) settle(false);
    super.destroy();
  }

  respondToPermission(id: string, allowed: boolean): void {
    this.pendingApprovals.get(id)?.(allowed);
  }

  async runMiniCompletion(): Promise<null> { return null; }

  async queryLlm(_request: LLMQueryRequest): Promise<LLMQueryResult> {
    throw new Error('Antigravity ACP does not provide a separate model API.');
  }

  protected async *chatImpl(message: string, attachments?: FileAttachment[], options?: ChatOptions): AsyncGenerator<AgentEvent> {
    if (this.queue) throw new Error('Antigravity is already responding.');
    const queue = new EventQueue();
    this.queue = queue;
    this.turnCancelled = false;
    this.text = '';
    this.activeTools.clear();
    const work = this.runTurn(message, attachments, options).catch(error => {
      if (!this.turnCancelled) queue.enqueue({ type: 'error', message: error instanceof Error ? error.message : String(error) });
      const session = this.session;
      this.session = undefined;
      void session?.close();
    }).finally(() => {
      if (this.text) queue.enqueue({ type: 'text_complete', text: this.text });
      queue.enqueue({ type: 'complete' });
      queue.complete();
    });
    try {
      yield* queue.drain();
    } finally {
      if (!queue.isComplete) await this.abort();
      await work;
      this.queue = undefined;
    }
  }

  private async runTurn(message: string, attachments?: FileAttachment[], options?: ChatOptions): Promise<void> {
    const session = this.session ??= await this.openProviderSession();
    if (this.turnCancelled) return;
    if (this.getModel()) await session.choose('model', this.getModel());
    const level = options?.thinkingOverride ?? this.getThinkingLevel();
    if (session.choices('thought_level').some(option => option.value === level)) {
      await session.choose('thought_level', level);
    }
    const sourceContext = this.sourceManager.formatSourceState();
    const plansFolderPath = getSessionPlansPath(this.config.workspace.rootPath, this._sessionId);
    const volatileParts = this.promptBuilder.buildVolatileContextParts({ plansFolderPath }, sourceContext);
    const content: AntigravityContent[] = [{ type: 'text', text: [message, ...volatileParts].join('\n\n') }];
    for (const attachment of attachments ?? []) {
      const path = attachment.storedPath || attachment.path;
      if (attachment.mimeType.startsWith('image/')) {
        const data = attachment.base64 ?? (await readFile(path)).toString('base64');
        content.push({ type: 'image', data, mimeType: attachment.mimeType });
      } else {
        content.push({ type: 'text', text: `Attachment ${attachment.name}: ${attachment.markdownPath ?? path}` });
      }
    }
    if (!this.turnCancelled) await session.prompt(content);
  }

  private async openProviderSession(): Promise<AntigravitySession> {
    const environment = await antigravityEnvironment();
    const pool = this.config.mcpPool;
    let mcpServers: Parameters<typeof AntigravitySession.open>[0]['mcpServers'];
    if (pool) {
      if (!this.poolServer) this.poolServer = new McpPoolServer(pool, {
        token: this.mcpToken,
        listTools: () => this.listExposedTools(),
        executeTool: (name, args) => this.executeCraftTool(name, args),
      });
      const url = await this.poolServer.start();
      mcpServers = [{ name: 'craft', type: 'http', url, headers: [{ name: 'Authorization', value: `Bearer ${this.mcpToken}` }] }];
    }
    const session = await AntigravitySession.open({
      appVersion: '0.14.1', cwd: this.workingDirectory, environment, profileDirectory: antigravityProfileDirectory,
      previousSessionId: this.providerSessionId ?? undefined, mcpServers,
      systemPrompt: [...this.promptBuilder.buildStableContextParts(), 'Use the Craft MCP tools for enabled workspace data sources. Read the source guide before using its tools. If needed, find tools with search_tools and call them by their listed name.'].join('\n\n'),
      onUpdate: update => this.receiveUpdate(update),
      onPermission: (tool, options, signal) => this.authorizeNative(tool, options, signal),
    });
    try {
      await session.choose('mode', 'default');
    } catch (error) {
      await session.close();
      throw error;
    }
    if (session.id !== this.providerSessionId) {
      this.providerSessionId = session.id;
      this.config.onSdkSessionIdUpdate?.(session.id);
    }
    return session;
  }

  private listLiveTools(): ProxyToolDef[] {
    const tools = this.config.mcpPool?.getProxyToolDefs(this.getActiveSourceSlugs()) ?? [];
    if (!getBrowserToolEnabled()) return tools;
    const browser = getSessionToolProxyDefs().find(tool => tool.name === 'mcp__session__browser_tool');
    return browser ? [...tools, browser] : tools;
  }

  private listExposedTools(): ProxyToolDef[] {
    const tools = this.listLiveTools();
    if (Buffer.byteLength(JSON.stringify(tools)) <= 12_000) return tools;
    return [
      { name: 'mcp__search_tools', description: 'Find enabled Craft tools and their arguments by name or description.',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
      { name: 'mcp__call_tool', description: 'Run an enabled Craft tool by its exact name found via search_tools.',
        inputSchema: { type: 'object', properties: { name: { type: 'string' }, arguments: { type: 'object' } }, required: ['name', 'arguments'] } },
    ];
  }

  private async executeCraftTool(name: string, input: Record<string, unknown>): Promise<{ content: string; isError: boolean }> {
    const denied = { content: 'Tool disabled or denied in this Craft session.', isError: true };
    const isActive = () => Boolean(this.queue && !this.turnCancelled);
    if (!isActive()) return denied;
    if (name === 'mcp__search_tools') {
      if (typeof input.query !== 'string') return denied;
      const words = input.query.toLowerCase().split(/\s+/).filter(Boolean);
      const tools = this.listLiveTools().map(tool => {
        const text = `${tool.name} ${tool.description}`.toLowerCase();
        return { tool, score: words.filter(word => text.includes(word)).length };
      }).filter(entry => entry.score > 0).sort((left, right) => right.score - left.score);
      const matches = tools.slice(0, 5).map(({ tool }) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
      return { content: JSON.stringify(matches), isError: false };
    }
    if (name === 'mcp__call_tool') {
      if (typeof input.name !== 'string' || typeof input.arguments !== 'object' || !input.arguments || Array.isArray(input.arguments)) return denied;
      name = input.name;
      input = input.arguments as Record<string, unknown>;
    }
    const available = () => isActive() && this.listLiveTools().some(tool => tool.name === name);
    if (!available()) return denied;
    const workspace = this.config.workspace;
    const context = {
      toolName: name, input, sessionId: this._sessionId, permissionMode: this.getPermissionMode(),
      workspaceRootPath: workspace.rootPath, workspaceId: workspace.id, workingDirectory: this.workingDirectory,
      plansFolderPath: getSessionPlansPath(workspace.rootPath, this._sessionId),
      dataFolderPath: getSessionDataPath(workspace.rootPath, this._sessionId),
      activeSourceSlugs: this.getActiveSourceSlugs(), allSourceSlugs: this.getAllSources().map(source => source.config.slug),
      hasSourceActivation: false, permissionManager: this.permissionManager, prerequisiteManager: this.prerequisiteManager,
    };
    let result = runPreToolUseChecks(context);
    result = await applyGuardedModeCheck(result, context, this.guardedModeCheck);
    if (result.type === 'prompt') {
      if (!await this.ask(name, result.description, result.promptType)) return denied;
      input = result.modifiedInput ?? input;
    } else if (result.type === 'modify') input = result.input;
    else if (result.type !== 'allow') return result.type === 'block' ? { content: result.reason, isError: true } : denied;
    if (!available() || this.getPermissionMode() !== context.permissionMode) return denied;
    if (name === 'mcp__session__browser_tool') {
      const fns = getSessionScopedToolCallbacks(this._sessionId)?.browserPaneFns;
      if (!fns || !(typeof input.command === 'string' || (Array.isArray(input.command) && input.command.every(arg => typeof arg === 'string')))) return denied;
      const browser = await executeBrowserToolCommand({ command: input.command, fns, sessionId: this._sessionId });
      return { content: browser.output, isError: false };
    }
    return this.config.mcpPool?.callTool(name, input) ?? denied;
  }

  private async authorizeNative(tool: AcpParams, options: readonly { optionId: string; kind: string }[], signal: AbortSignal): Promise<string | undefined> {
    const allows = options.filter(option => option.kind === 'allow_once');
    const reject = options.find(option => option.kind === 'reject_once')?.optionId;
    if (allows.length !== 1 || signal.aborted) return reject;
    const input = (tool.rawInput ?? {}) as Record<string, unknown>;
    const name = typeof tool.title === 'string' ? tool.title : 'Antigravity tool';
    const isCraftMcp = input.ServerName === 'craft' || (typeof tool.title === 'string' && /^mcp_craft_/.test(tool.title));
    if (isCraftMcp) return allows[0]?.optionId; // The MCP host checks the real target again before execution.
    if (this.getPermissionMode() === 'safe') return tool.kind === 'read' ? allows[0]?.optionId : reject;
    if (this.getPermissionMode() === 'allow-all') return allows[0]?.optionId;
    const permitted = await this.ask(name, name, tool.kind === 'execute' ? 'bash' : 'file_write', signal);
    return permitted && !signal.aborted ? allows[0]?.optionId : reject;
  }

  private ask(toolName: string, description: string, type: 'bash' | 'file_write' | 'mcp_mutation' | 'api_mutation' | 'admin_approval', signal?: AbortSignal): Promise<boolean> {
    if (!this.onPermissionRequest || signal?.aborted || this.turnCancelled) return Promise.resolve(false);
    const requestId = randomUUID();
    return new Promise(resolve => {
      const onAbort = () => settle(false);
      const settle = (allowed: boolean) => {
        signal?.removeEventListener('abort', onAbort);
        this.pendingApprovals.delete(requestId);
        resolve(allowed);
      };
      this.pendingApprovals.set(requestId, settle);
      signal?.addEventListener('abort', onAbort, { once: true });
      this.onPermissionRequest?.({ requestId, toolName, description, type, canRemember: false });
    });
  }

  private receiveUpdate(update: AcpParams): void {
    const queue = this.queue;
    if (!queue || this.turnCancelled) return;
    const content = update.content as { type?: string; text?: string } | undefined;
    if (update.sessionUpdate === 'agent_message_chunk' && content?.type === 'text' && content.text) {
      this.text += content.text;
      queue.enqueue({ type: 'text_delta', text: content.text });
    }
    const id = update.toolCallId;
    if (typeof id !== 'string') return;
    if (update.sessionUpdate === 'tool_call') {
      const toolName = typeof update.title === 'string' ? update.title : 'Antigravity tool';
      const input = (update.rawInput ?? {}) as Record<string, unknown>;
      this.activeTools.set(id, { name: toolName });
      queue.enqueue({ type: 'tool_start', toolName, toolUseId: id, input });
    }
    const tool = this.activeTools.get(id);
    if (!tool) return;
    if (typeof update.kind === 'string') tool.kind = update.kind;
    if (tool.kind === 'read') {
      // agy can supply the file location when the tool starts or in a later update.
      const location = Array.isArray(update.locations)
        ? update.locations.find(item => typeof item?.path === 'string' && item.path.length > 0)
        : undefined;
      const input = update.rawInput as { Path?: unknown; AbsolutePath?: unknown } | undefined;
      const path = location?.path ?? input?.Path ?? input?.AbsolutePath;
      if (typeof path === 'string' && path) tool.readPath = expandPath(path, this.workingDirectory);
    }
    if (update.status === 'completed' || update.status === 'failed') {
      this.activeTools.delete(id);
      if (tool.readPath && update.status === 'completed') this.prerequisiteManager.trackReadTool({ file_path: tool.readPath });
      queue.enqueue({ type: 'tool_result', toolName: tool.name, toolUseId: id, result: '', isError: update.status === 'failed' });
    }
  }
}
