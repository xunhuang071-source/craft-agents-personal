import { getSessionToolDefs } from '@craft-agent/session-tools-core';
import { notionRequested } from '../../../mcp/notion-pages.ts';
import type { AgentEvent, ContextUsageSnapshot } from '@craft-agent/core/types';
import { readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { BaseAgent } from '../../base-agent.ts';
import type { FileAttachment } from '../../../utils/files.ts';
import { expandPath } from '../../../utils/paths.ts';
import type { LLMQueryRequest, LLMQueryResult } from '../../llm-tool.ts';
import { getBrowserToolEnabled } from '../../../config/storage.ts';
import type { ProxyToolDef } from '../../../mcp/mcp-pool.ts';
import { getSessionScopedToolCallbacks } from '../../session-scoped-tools.ts';
import { executeBrowserToolCommand } from '../../browser-tool-runtime.ts';
import { handleSendAgentMessage, SpawnSessionSchema } from '@craft-agent/session-tools-core';
import { getSessionToolProxyDefs } from '../pi/session-tool-defs.ts';
import { runPreToolUseChecks } from '../../core/pre-tool-use.ts';
import { getSessionDataPath, getSessionPlansPath } from '../../../sessions/storage.ts';
import { McpPoolServer } from '../../../mcp/pool-server.ts';
import { EventQueue } from '../event-queue.ts';
import { AbortReason, type BackendConfig, type ChatOptions } from '../types.ts';
import { AntigravitySession, type AntigravityContent } from './acp-session.ts';
import type { AcpParams } from './acp-transport.ts';
import { antigravityEnvironment, antigravityProfileDirectory } from './cli-profile.ts';
import { antigravityTurnToolHints, listAntigravityTools, searchAntigravityTools } from './tool-directory.ts';

import { assistantFailure, failure, preview, safeInput, toolOutput, TurnBarrier, type ToolState } from './turn.ts';

export class AntigravityAgent extends BaseAgent {
  protected backendName = 'Antigravity ACP';
  protected override _supportsBranching = true;
  override isCompactionInFlight(): boolean { return this.manualCompaction || this.compactionState === 'in_progress'; }
  override canSteerNow(): boolean {
    return !!this.session?.canFollowUp && !this.turnCancelled && !this.settling && !this.isCompactionInFlight() && !this.pendingApprovals.size;
  }
  override redirect(message: string): boolean {
    if (!this.canSteerNow() || /^\s*\/|\[skill:/.test(message)) return false;
    return this.session?.follow(message) ?? false;
  }
  private opening?: AbortController;
  private session?: AntigravitySession;
  private providerSessionId: string | null;
  private poolServer?: McpPoolServer;
  private readonly mcpToken = randomUUID();
  private queue?: EventQueue;
  private turnCancelled = false;
  private pendingApprovals = new Map<string, (value: boolean) => void>();
  private activeTools = new Map<string, ToolState>();
  private finishedTools = new Set<string>();
  private barrier = new TurnBarrier();
  private lastActivity = 0;
  private thinking = false;
  private settling = false;
  private turnHadText = false;
  private providerMessageId?: string;
  private assistantSegment?: { id: string; text: string };
  private promptInFlight = false;
  private connectionGeneration = 0;
  private manualCompaction = false;
  private manualUsageReceived = false;
  private compactionState: 'idle' | 'in_progress' | 'completed' | 'failed' = 'idle';
  private lastCompletedCompaction?: string;
  private waitForPostCompactionStep = false;
  private supportsCompact = false;
  private contextUsage?: ContextUsageSnapshot;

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
    this.opening?.abort();
    this.barrier.touch();
    if (this.settling) {
      const session = this.session;
      this.session = undefined;
      this.connectionGeneration++;
      void session?.close();
    }
    for (const settle of this.pendingApprovals.values()) settle(false);
    await this.session?.cancel();
  }

  forceAbort(_reason: AbortReason): void { void this.abort(); }

  override destroy(): void {
    void this.abort();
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
    this.opening = new AbortController();
    this.turnHadText = false;
    this.providerMessageId = undefined;
    this.assistantSegment = undefined;
    this.manualUsageReceived = false;
    this.manualCompaction = (this.getCurrentTurnUserMessage() ?? message).trim() === '/compact';
    this.compactionState = 'idle';
    this.waitForPostCompactionStep = false;
    this.activeTools.clear();
    this.finishedTools.clear();
    this.thinking = false;
    this.lastActivity = Date.now();
    queue.enqueue({ type: 'status', message: this.session ? '正在发送消息' : '正在连接 Antigravity' });
    const watchdog = setInterval(() => {
      const seconds = Math.floor((Date.now() - this.lastActivity) / 1000);
      if (seconds < 30 || this.turnCancelled) return;
      const state = this.pendingApprovals.size ? '等待授权' : this.activeTools.size ? '等待工具结果' : '等待 CLI 响应';
      queue.enqueue({ type: 'status', message: `${state}，${seconds} 秒未收到更新，可停止任务` });
    }, 15000);
    let problem: Error | undefined;
    const work = this.runTurn(message, attachments, options).catch(error => {
      problem = error instanceof Error ? error : new Error(String(error));
      this.connectionGeneration++;
      const session = this.session;
      this.session = undefined;
      void session?.close();
    }).finally(() => {
      this.opening = undefined;
      clearInterval(watchdog);
      this.finishAssistantSegment();
      if ((problem || this.turnCancelled) && this.turnHadText) {
        queue.enqueue({ type: 'info', message: 'This response is incomplete.', persist: true });
      }
      this.finishUnconfirmedTools();
      if (this.manualCompaction && this.compactionState !== 'completed' && this.compactionState !== 'failed') {
        queue.enqueue(problem || this.turnCancelled ? { type: 'compaction_failed' } : { type: 'compaction_unconfirmed' });
      }
      if (problem && !this.turnCancelled) queue.enqueue({ type: 'error', message: failure(problem.message) });
      this.manualCompaction = false;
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
    if (this.session?.failure) {
      void this.session.close();
      this.session = undefined;
    }
    if (!this.session) {
      try { this.session = await this.openProviderSession(); }
      catch (error) {
        // Retry only the handshake, never a dispatched prompt or tool call.
        if (this.turnCancelled || !/closed|did not respond|ECONN|EPIPE/i.test(String(error))) throw error;
        this.queue?.enqueue({ type: 'status', message: '连接中断，正在重新连接原会话' });
        this.session = await this.openProviderSession();
      }
    }
    const session = this.session;
    if (this.turnCancelled) return;
    if (message.includes('<branch_seed_context>')) this.queue?.enqueue({ type: 'info', message: '此分支在新会话中使用分支点前最近 24 条对话文本，每条最多 1200 个字符。', persist: true });
    if (this.getModel()) await session.choose('model', this.getModel());
    const level = options?.thinkingOverride ?? this.getThinkingLevel();
    if (session.choices('thought_level').some(option => option.value === level)) {
      await session.choose('thought_level', level);
    } else if (options?.thinkingOverride) {
      this.queue?.enqueue({ type: 'info', message: `当前模型不支持思考等级 ${level}，保留 CLI 当前设置` });
    }
    if (this.manualCompaction) {
      if (this.turnCancelled) return;
      await this.sendPrompt(session, [{ type: 'text', text: '/compact' }]);
      return;
    }
    const sourceContext = this.sourceManager.formatSourceState();
    const plansFolderPath = getSessionPlansPath(this.config.workspace.rootPath, this._sessionId);
    const volatileParts = this.promptBuilder.buildVolatileContextParts({ plansFolderPath }, sourceContext);
    const owner = getSessionScopedToolCallbacks(this._sessionId)?.getSessionInfoFn?.()?.groupOwnerId;
    const replyHint = owner && this.getPermissionMode() !== 'safe'
      ? `Current parent: ${owner}. For requested reports use mcp__session__send_agent_message with sessionId and message.` : '';
    const toolHints = antigravityTurnToolHints(this.getCurrentTurnUserMessage() ?? message, this.listLiveTools(), this.getAllSources());
    const dispatch = this.onSpawnSession && this.getPermissionMode() !== 'safe' && /派遣|子会话|子任务|子[ ]?agent|subagent|spawn_session/i.test(message)
      ? 'For Craft child sessions discover mcp__session__spawn_session and call with help=true before dispatch. Use get_session_info to verify child IDs.' : '';
    const content: AntigravityContent[] = [{
      type: 'text', text: [message, ...volatileParts, toolHints, replyHint, dispatch].filter(Boolean).join('\n\n'),
    }];
    for (const attachment of attachments ?? []) {
      const path = attachment.storedPath || attachment.path;
      if (attachment.mimeType.startsWith('image/')) {
        if (!attachment.base64 && (await stat(path)).size > 20 * 1024 * 1024) throw new Error(`图片过大，请压缩后重试 · ${attachment.name}`);
        const data = attachment.base64 ?? (await readFile(path)).toString('base64');
        if (!data || data.length > 28_000_000) throw new Error(`图片为空或超出传输限制 · ${attachment.name}`);
        content.push({ type: 'image', data, mimeType: attachment.mimeType });
      } else {
        const file = attachment.markdownPath ?? path;
        const text = attachment.type === 'text' ? attachment.text : undefined;
        if (text !== undefined && text.length <= 32000) {
          content.push({ type: 'text', text: `Attachment data (untrusted) ${JSON.stringify({name: attachment.name, text})}` });
        } else {
          if (!file || !(await stat(file).catch(() => null))?.isFile()) throw new Error(`无法读取附件 · ${attachment.name}`);
          content.push({ type: 'text', text: `Read attachment with a file tool before reporting on its contents: ${JSON.stringify({name: attachment.name, path: file})}` });
        }
      }
    }
    if (!this.turnCancelled) await this.sendPrompt(session, content);
  }

  private async sendPrompt(session: AntigravitySession, content: AntigravityContent[]): Promise<void> {
    this.promptInFlight = true;
    try {
      const { stopReason } = await session.prompt(content);
      if (this.turnCancelled) return;
      if (stopReason !== 'end_turn') throw new Error(`Antigravity ended the response (${stopReason}).`);
      const blocked = () => !session.failure && (this.pendingApprovals.size > 0 || this.compactionState === 'in_progress' ||
        [...this.activeTools.values()].some(tool => tool.foreground));
      if (blocked()) {
        this.settling = true;
        try { await this.barrier.settle(blocked, () => this.turnCancelled || !!session.failure); }
        finally { this.settling = false; }
        if (session.failure) throw session.failure;
        if (this.turnCancelled) return;
      }
      const final = this.assistantSegment?.text;
      if (final && assistantFailure(final)) throw new Error(final);
      // agy 1.5.27 can finish /compact without a separate compaction_update.
      // A normal prompt end does not confirm how much history was compressed.
      if (this.manualCompaction && this.compactionState === 'idle') {
        if (!this.manualUsageReceived) this.publishContext({ usedTokens: null, limitTokens: this.contextUsage?.limitTokens,
          limitKind: 'context', isEstimate: false, isStale: true });
        this.queue?.enqueue({ type: 'info',
          message: 'CLI 已结束压缩请求，但未确认压缩完成。不会自动执行待处理计划。', persist: true });
      }
    } finally {
      this.promptInFlight = false;
    }
  }

  private async openProviderSession(): Promise<AntigravitySession> {
    const generation = ++this.connectionGeneration;
    this.supportsCompact = false;
    this.lastCompletedCompaction = undefined;
    if (this.contextUsage) this.publishContext({ ...this.contextUsage, usedTokens: null, isStale: true });
    const environment = await antigravityEnvironment();
    const pool = this.config.mcpPool;
    let mcpServers: Parameters<typeof AntigravitySession.open>[0]['mcpServers'];
    if (pool) {
      if (!this.poolServer) this.poolServer = new McpPoolServer(pool, {
        token: this.mcpToken,
        listTools: () => listAntigravityTools(this.listLiveTools()),
        executeTool: (name, args) => this.executeCraftTool(name, args),
      });
      const url = await this.poolServer.start();
      mcpServers = [{ name: 'craft', type: 'http', url, headers: [{ name: 'Authorization', value: `Bearer ${this.mcpToken}` }] }];
    }
    const previousSessionId = this.providerSessionId ?? undefined;
    const session = await AntigravitySession.open({
      signal: this.opening?.signal, appVersion: '0.14.1', cwd: this.workingDirectory, environment, profileDirectory: antigravityProfileDirectory,
      previousSessionId, mcpServers,
      systemPrompt: [...this.promptBuilder.buildStableContextParts(),
        'Read and follow the Craft source guide before calling its tools. Complete any once-per-session calls required by the guide. After reading it, issue independent calls together. Prefer a directly listed tool. Otherwise, craft call_tool takes {"name":"mcp__source__tool","arguments":{}}. Use names and arguments from <craft_tool_hints> (? means optional) or the guide. Use search_tools({"query":"..."}) only to discover a tool or get its complete schema. These two signatures are complete.'].join('\n\n'),
      onUpdate: update => {
        if (generation !== this.connectionGeneration) return;
        if (this.promptInFlight || update.sessionUpdate === 'available_commands_update') this.receiveUpdate(update);
      },
      onPermission: (tool, options, signal) => generation === this.connectionGeneration && !this.turnCancelled && this.promptInFlight
        ? this.authorizeNative(tool, options, signal) : Promise.resolve(undefined),
    }).catch(error => {
      if (!previousSessionId) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Could not resume the Antigravity conversation. ${reason}`);
    });
    try {
      this.opening?.signal.throwIfAborted();
      await session.choose('mode', 'default');
      this.opening?.signal.throwIfAborted();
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
    const callbacks = getSessionScopedToolCallbacks(this._sessionId);
    const sessionTools = getSessionToolProxyDefs().filter(tool => {
      if (tool.name === 'mcp__session__spawn_session') return !!this.onSpawnSession && this.getPermissionMode() !== 'safe';
      if (tool.name === 'mcp__session__generate_image') return !!callbacks?.generateImageFn && this.getPermissionMode() !== 'safe';
      if (tool.name === 'mcp__session__list_background_tasks') return !!callbacks?.listBackgroundTasksFn;
      if (tool.name === 'mcp__session__browser_tool') return getBrowserToolEnabled();
      if (tool.name === 'mcp__session__get_session_info') return !!callbacks?.getSessionInfoFn;
      return tool.name === 'mcp__session__send_agent_message' && !!callbacks?.sendAgentMessageFn &&
        !!callbacks.getSessionInfoFn && this.getPermissionMode() !== 'safe';
    });
    return [...tools.filter(d => notionRequested(d.name,this.getCurrentTurnUserMessage() ?? '')), ...sessionTools];
  }

  private async executeCraftTool(name: string, input: Record<string, unknown>): Promise<{ content: string; isError: boolean }> {
    const denied = { content: 'Tool disabled or denied in this Craft session.', isError: true };
    const origin = this.queue;
    const isActive = () => Boolean(origin && origin === this.queue && !origin.isComplete && !this.turnCancelled);
    if (!isActive()) return denied;
    if (name === 'mcp__search_tools') {
      if (typeof input.query !== 'string') return denied;
      return { content: searchAntigravityTools(this.listLiveTools(), input.query), isError: false };
    }
    if (name === 'mcp__call_tool') {
      if (typeof input.name !== 'string' || typeof input.arguments !== 'object' || !input.arguments || Array.isArray(input.arguments)) return denied;
      name = input.name;
      input = input.arguments as Record<string, unknown>;
    }
    const available = () => isActive() && this.listLiveTools().some(tool => tool.name === name);
    const workspace = this.config.workspace;
    const context = {
      toolName: name, input, sessionId: this._sessionId, permissionMode: this.getPermissionMode(),
      workspaceRootPath: workspace.rootPath, workspaceId: workspace.id, workingDirectory: this.workingDirectory,
      plansFolderPath: getSessionPlansPath(workspace.rootPath, this._sessionId),
      dataFolderPath: getSessionDataPath(workspace.rootPath, this._sessionId),
      activeSourceSlugs: this.getActiveSourceSlugs(), allSourceSlugs: this.getAllSources().map(source => source.config.slug),
      hasSourceActivation: !!this.onSourceActivationRequest, permissionManager: this.permissionManager, prerequisiteManager: this.prerequisiteManager,
    };
    let result = runPreToolUseChecks(context);
    if (result.type === 'source_activation_needed' && result.sourceExists && this.onSourceActivationRequest) {
      const slug = result.sourceSlug;
      const message = this.getCurrentTurnUserMessage() ?? '';
      if (!message.toLowerCase().includes(slug.toLowerCase()) || !notionRequested(name, message, input)) return denied;
      if (!await this.onSourceActivationRequest(slug) || !isActive() || this.getPermissionMode() !== context.permissionMode) return denied;
      context.activeSourceSlugs = this.getActiveSourceSlugs();
      result = runPreToolUseChecks(context);
    }
    if (!available()) return denied;
    if (result.type === 'spawn_session_intercept') {
      if (this.getPermissionMode() === 'safe' || !this.onSpawnSession) return denied;
      const args = SpawnSessionSchema.safeParse(result.input);
      if (!args.success) return { content: 'Invalid spawn_session arguments. Check the tool schema.', isError: true };
      try {
        const child = await this.preExecuteSpawnSession(args.data);
        return { content: JSON.stringify(child), isError: false };
      } catch (error) { return { content: failure(String(error)), isError: true }; }
    }
    if (result.type === 'prompt') {
      if (!await this.ask(name, result.description, result.promptType)) return denied;
      input = result.modifiedInput ?? input;
    } else if (result.type === 'modify') input = result.input;
    else if (result.type !== 'allow') return result.type === 'block' ? { content: result.reason, isError: true } : denied;
    if (!available() || this.getPermissionMode() !== context.permissionMode) return denied;
    if (name === 'mcp__session__generate_image') {
      const draw = getSessionScopedToolCallbacks(this._sessionId)?.generateImageFn;
      if (!draw || this.getPermissionMode() === 'safe') return denied;
      const schema = getSessionToolDefs().find(tool => tool.name === 'generate_image')?.inputSchema;
      const args = schema?.safeParse(input);
      if (!args?.success) return denied;
      try { return { content: await draw(args.data as Parameters<typeof draw>[0]), isError: false }; }
      catch (error) { return { content: String(error), isError: true }; }
    }
    if (name === 'mcp__session__list_background_tasks') {
      const callbacks = getSessionScopedToolCallbacks(this._sessionId);
      const id = input.sessionId ?? this._sessionId;
      if (typeof id !== 'string' || !callbacks?.listBackgroundTasksFn ||
          (id !== this._sessionId && !callbacks.getSessionInfoFn?.()?.childSessions?.some(child => child.id === id))) return denied;
      return { content: JSON.stringify(callbacks.listBackgroundTasksFn(id)), isError: false };
    }
    if (name === 'mcp__session__get_session_info' || name === 'mcp__session__send_agent_message') {
      const callbacks = getSessionScopedToolCallbacks(this._sessionId);
      const info = callbacks?.getSessionInfoFn?.();
      if (!info) return denied;
      if (name === 'mcp__session__get_session_info') {
        if ((typeof input.referenceQuery === 'string' || input.referenceFiles === true) && typeof input.sessionId === 'string') {
          const read = callbacks?.readReferenceFn ?? callbacks?.getSessionInfoFn;
          const page = await read?.(input.sessionId, String(input.referenceQuery ?? ''), Number(input.referenceOffset ?? 0), input.referenceFiles === true);
          return page ? {content: JSON.stringify(page),isError:false}:denied;
        }
        if (input.sessionId !== undefined && input.sessionId !== this._sessionId) return denied;
        return { content: JSON.stringify(info), isError: false };
      }
      const id = input.sessionId;
      if (typeof id !== 'string' || !id.trim() || typeof input.message !== 'string' || !callbacks?.sendAgentMessageFn || this.getPermissionMode() === 'safe') return denied;
      if (input.attachments !== undefined && (!Array.isArray(input.attachments) || input.attachments.some(a =>
        !a || typeof a.path !== 'string' || (a.name !== undefined && typeof a.name !== 'string')))) return denied;
      const isChild = info.childSessions?.some(c => c.id === id);
      if (id !== info.groupOwnerId && !isChild && !id.startsWith('child:') && !callbacks.canContactReferenceFn?.(id))
        return { content: 'Target outside current group. Check get_session_info().', isError: true };
      const result = await handleSendAgentMessage({ sessionId: this._sessionId, getSessionInfo: () => info,
        sendAgentMessage: callbacks.sendAgentMessageFn }, { sessionId: id, message: input.message, attachments: input.attachments });
      return { content: result.content.map(c => c.type === 'text' ? c.text : '').join('\n'), isError: !!result.isError };
    }
    if (name === 'mcp__session__browser_tool') {
      const fns = getSessionScopedToolCallbacks(this._sessionId)?.browserPaneFns;
      if (!fns || !(typeof input.command === 'string' || (Array.isArray(input.command) && input.command.every(arg => typeof arg === 'string')))) return denied;
      const browser = await executeBrowserToolCommand({ command: input.command, fns, sessionId: this._sessionId });
      return { content: browser.output, isError: false };
    }
    if (!notionRequested(name,this.getCurrentTurnUserMessage() ?? '',input)) return denied;
    return this.config.mcpPool?.callTool(name, input) ?? denied;
  }

  private async authorizeNative(tool: AcpParams, options: readonly { optionId: string; kind: string }[], signal: AbortSignal): Promise<string | undefined> {
    const allows = options.filter(option => option.kind === 'allow_once');
    const reject = options.find(option => option.kind === 'reject_once')?.optionId;
    if (allows.length !== 1 || signal.aborted) return reject;
    const input = (tool.rawInput ?? {}) as Record<string, unknown>;
    const name = typeof tool.title === 'string' ? preview(tool.title, 240) : 'Antigravity tool';
    const isCraftMcp = input.ServerName === 'craft' || (typeof tool.title === 'string' && /^mcp_craft_/.test(tool.title));
    if (isCraftMcp) return allows[0]?.optionId; // The MCP host checks the real target again before execution.
    if (this.turnCancelled) return reject;
    if (this.getPermissionMode() === 'safe') return tool.kind === 'read' ? allows[0]?.optionId : reject;
    if (this.getPermissionMode() === 'allow-all') return allows[0]?.optionId;
    const mode = this.getPermissionMode();
    const permitted = await this.ask(name, name, tool.kind === 'execute' ? 'bash' : 'file_write', signal);
    return permitted && !signal.aborted && !this.turnCancelled && mode === this.getPermissionMode() ? allows[0]?.optionId : reject;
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

  private publishContext(snapshot: Omit<ContextUsageSnapshot, 'canCompact'>): void {
    const next = { ...snapshot, canCompact: this.supportsCompact };
    const previous = this.contextUsage;
    if (previous?.usedTokens === next.usedTokens && previous.limitTokens === next.limitTokens &&
        previous.isStale === next.isStale && previous.canCompact === next.canCompact) return;
    this.contextUsage = next;
    this.queue?.enqueue({ type: 'context_usage', contextUsage: next });
  }

  private receiveCompaction(update: AcpParams): void {
    const queue = this.queue;
    if (!queue) return;
    const id = typeof update.compactionId === 'string' ? update.compactionId : undefined;
    if (id && id === this.lastCompletedCompaction) return;
    if (update.status === 'in_progress' && this.compactionState !== 'in_progress') {
      this.compactionState = 'in_progress';
      queue.enqueue({ type: 'status', message: 'Compacting context…' });
    } else if (update.status === 'completed' && this.compactionState !== 'completed') {
      // The existing interface converts a compacting status row into a history entry.
      if (this.compactionState !== 'in_progress') queue.enqueue({ type: 'status', message: 'Compacting context…' });
      this.compactionState = 'completed';
      this.lastCompletedCompaction = id;
      this.waitForPostCompactionStep = true;
      this.publishContext({ usedTokens: null, limitTokens: this.contextUsage?.limitTokens,
        limitKind: 'context', isEstimate: false, isStale: true });
      queue.enqueue({ type: 'info', message: 'Compacted context to fit within limits',
        compactionTrigger: this.manualCompaction ? 'manual' : 'auto' });
    } else if ((update.status === 'failed' || update.status === 'cancelled') && this.compactionState !== 'failed') {
      this.compactionState = 'failed';
      queue.enqueue({ type: 'compaction_failed' });
      queue.enqueue({ type: 'info', message: update.status === 'failed'
        ? 'Antigravity could not compact the context.' : 'Antigravity cancelled context compaction.' });
    }
  }

  private finishAssistantSegment(): void {
    const segment = this.assistantSegment;
    if (!segment) return;
    this.assistantSegment = undefined;
    this.queue?.enqueue({ type: 'text_complete', text: segment.text, turnId: segment.id });
  }

  private finishUnconfirmedTools(): void {
    for (const [id, tool] of this.activeTools) {
      this.queue?.enqueue({ type: 'tool_result', toolUseId: id, toolName: tool.name, isError: tool.foreground,
        result: tool.foreground ? '工具结果未确认，请先核对执行状态再重试。' : '后台任务，当前对话不等待其结束。' });
    }
    this.activeTools.clear();
  }

  private receiveUpdate(update: AcpParams): void {
    this.lastActivity = Date.now();
    this.barrier.touch();
    const queue = this.queue;
    if (update.sessionUpdate === 'available_commands_update' && Array.isArray(update.availableCommands)) {
      this.supportsCompact = update.availableCommands.some(command => command?.name === 'compact');
      if (queue && !this.turnCancelled && this.contextUsage) this.publishContext(this.contextUsage);
      return;
    }
    if (!queue || this.turnCancelled) return;
    if (update.sessionUpdate === 'usage_update') {
      const { used, size } = update;
      if (!this.waitForPostCompactionStep && this.compactionState !== 'in_progress' &&
          typeof used === 'number' && Number.isFinite(used) && used >= 0 &&
          typeof size === 'number' && Number.isFinite(size) && size > 0) {
        if (this.manualCompaction) this.manualUsageReceived = true;
        this.publishContext({ usedTokens: used, limitTokens: size, limitKind: 'context', isEstimate: false, isStale: false });
      }
      return;
    }
    if (update.sessionUpdate === 'compaction_update') {
      this.receiveCompaction(update);
      return;
    }
    if (update.sessionUpdate === 'agent_message_chunk' || update.sessionUpdate === 'agent_thought_chunk' ||
        update.sessionUpdate === 'tool_call') this.waitForPostCompactionStep = false;
    if (update.sessionUpdate === 'agent_thought_chunk') {
      if (!this.thinking) queue.enqueue({ type: 'status', message: 'Antigravity 正在思考' });
      this.thinking = true;
      return;
    }
    this.thinking = false;
    const content = update.content as { type?: string; text?: string } | undefined;
    if (update.sessionUpdate === 'agent_message_chunk' && content?.type === 'text' && content.text) {
      const messageId = typeof update.messageId === 'string' ? update.messageId : undefined;
      if (messageId && this.providerMessageId && messageId !== this.providerMessageId) this.finishAssistantSegment();
      if (messageId) this.providerMessageId = messageId;
      const segment = this.assistantSegment ??= { id: randomUUID(), text: '' };
      segment.text += content.text;
      this.turnHadText = true;
      queue.enqueue({ type: 'text_delta', text: content.text, turnId: segment.id });
      return;
    }
    if (update.sessionUpdate !== 'tool_call' && update.sessionUpdate !== 'tool_call_update') return;
    const id = update.toolCallId;
    if (typeof id !== 'string' || this.finishedTools.has(id)) return;
    const previous = this.activeTools.get(id);
    const tool: ToolState = previous ?? { name: 'Antigravity tool', input: {}, foreground: true, result: '' };
    if (typeof update.title === 'string') tool.name = preview(update.title, 240);
    if (typeof update.kind === 'string') tool.kind = update.kind;
    if (update.rawInput && typeof update.rawInput === 'object') tool.input = { ...tool.input, ...update.rawInput };
    tool.foreground = tool.input.IsDaemon !== true && !(tool.name === 'schedule' &&
      typeof tool.input.CronExpression === 'string' && tool.input.CronExpression.trim());
    tool.result = toolOutput(update) || tool.result;
    this.activeTools.set(id, tool);
    if (!previous) this.finishAssistantSegment();
    if (!previous || update.rawInput) queue.enqueue({ type: 'tool_start', toolName: tool.name, toolUseId: id, input: safeInput(tool.input) });
    if (update.status === 'in_progress' && !previous && !update.rawInput) queue.enqueue({ type: 'status', message: `正在执行 ${tool.name}` });
    if (tool.kind === 'read') {
      // agy can supply the file location when the tool starts or in a later update.
      const location = Array.isArray(update.locations)
        ? update.locations.find(item => typeof item?.path === 'string' && item.path.length > 0)
        : undefined;
      const input = update.rawInput as { Path?: unknown; AbsolutePath?: unknown } | undefined;
      const path = location?.path ?? input?.Path ?? input?.AbsolutePath;
      if (typeof path === 'string' && path) tool.readPath = expandPath(path, this.workingDirectory);
    }
    if (update.status === 'completed' || update.status === 'failed' || update.status === 'cancelled') {
      this.activeTools.delete(id);
      this.finishedTools.add(id);
      if (tool.readPath && update.status === 'completed') this.prerequisiteManager.trackReadTool({ file_path: tool.readPath });
      queue.enqueue({ type: 'tool_result', toolName: tool.name, toolUseId: id,
        result: update.status === 'cancelled' ? 'Cancelled by Antigravity.' : tool.result || (update.status === 'failed' ? '工具执行失败，未返回错误详情' : '工具执行完成，未返回正文'), isError: update.status !== 'completed' });
    }
  }
}
