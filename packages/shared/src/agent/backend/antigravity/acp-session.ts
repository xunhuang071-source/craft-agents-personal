import {
  AcpError,
  AntigravityTransport,
  findAntigravityCli,
  type AcpParams,
} from './acp-transport.ts';

interface OptionValue { name: string; value: string }
interface ConfigOption {
  id: string;
  category?: string;
  currentValue?: string;
  options?: Array<OptionValue | { group: string; options: OptionValue[] }>;
}
interface SessionResponse { sessionId?: string; configOptions?: ConfigOption[] }
interface PermissionOption { optionId: string; kind: string }

export type AntigravityMcpServer =
  | { name: string; type: 'http'; url: string; headers: Array<{ name: string; value: string }> }
  | { name: string; command: string; args: string[]; env: Array<{ name: string; value: string }> };

export type AntigravityContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

export interface AntigravitySessionConfig {
  cwd: string;
  signal?: AbortSignal;
  appVersion: string;
  executable?: string;
  environment?: NodeJS.ProcessEnv;
  profileDirectory?: string;
  previousSessionId?: string;
  mcpServers?: AntigravityMcpServer[];
  additionalDirectories?: string[];
  systemPrompt?: string;
  onUpdate?: (update: AcpParams) => void;
  onPermission?: (toolCall: AcpParams, options: readonly PermissionOption[], signal: AbortSignal) =>
    Promise<string | undefined>;
}

export class AntigravitySession {
  private readonly transport: AntigravityTransport;
  private requests = new AbortController();
  private configOptions: ConfigOption[] = [];
  private images = true;
  private supportsFollowUp = false;
  private followUp?: Promise<{ stopReason: string } | Error>;
  get canFollowUp() { return this.supportsFollowUp && !!this.activeTurn && !this.followUp && !this.cancelling && !this.closing && !this.failure; }
  follow(message: string): boolean {
    if (!this.canFollowUp || !message.trim()) return false;
    // Keep both requests in this turn. Replaying on a lost reply could duplicate a write.
    this.followUp = this.transport.request<{stopReason: string}>('session/prompt', {
      sessionId: this.id, prompt: [{ type: 'text', text: message }],
    }, 0).catch(error => error instanceof Error ? error : new Error(String(error)));
    return true;
  }
  get failure() { return this.transport.failure; }
  private _id?: string;
  private activeTurn?: Promise<{ stopReason: string }>;
  private cancelling?: Promise<void>;
  private closing?: Promise<void>;

  private constructor(private readonly config: AntigravitySessionConfig, executable: string) {
    this.transport = new AntigravityTransport(executable, [
      'acp', '--process-per-session', '--include-default-customizations=false',
      ...(config.profileDirectory ? ['--gemini-dir', config.profileDirectory] : []),
    ], config.cwd, (method, params) => this.receive(method, params), config.environment);
  }

  static async open(config: AntigravitySessionConfig): Promise<AntigravitySession> {
    const executable = config.executable ?? findAntigravityCli();
    if (!executable) throw new Error('Install the official Antigravity CLI and sign in with agy.');
    config.signal?.throwIfAborted();
    const session = new AntigravitySession(config, executable);
    const abort = () => { void session.transport.close(); };
    config.signal?.addEventListener('abort', abort, {once:true});
    try {
      await session.initialize();
      config.signal?.throwIfAborted();
      return session;
    } catch (error) {
      await session.close();
      throw error;
    } finally {
      config.signal?.removeEventListener('abort', abort);
    }
  }

  get id(): string {
    if (!this._id) throw new Error('Antigravity session has not opened.');
    return this._id;
  }

  choices(category: string): OptionValue[] {
    const options = this.configOptions.find(item => item.category === category)?.options ?? [];
    return options.flatMap(option => 'options' in option ? option.options : option);
  }

  async choose(category: string, value: string): Promise<void> {
    const option = this.configOptions.find(item => item.category === category);
    if (!option || !this.choices(category).some(candidate => candidate.value === value)) {
      throw new Error(`Antigravity does not offer the selected ${category}.`);
    }
    if (option.currentValue === value) return;
    const result = await this.transport.request<SessionResponse>('session/set_config_option', {
      sessionId: this.id, configId: option.id, value,
    });
    if (result?.configOptions) this.configOptions = result.configOptions;
  }

  async prompt(prompt: AntigravityContent[]): Promise<{ stopReason: string }> {
    if (this.closing) throw new Error('Antigravity session is closing.');
    if (this.activeTurn) throw new Error('Antigravity is already responding.');
    if (!this.images && prompt.some(block => block.type === 'image')) throw new Error('当前 CLI 不支持图片附件');
    this.activeTurn = this.transport.request('session/prompt', { sessionId: this.id, prompt }, 0);
    try {
      const initial = await this.activeTurn;
      if (!this.followUp) return initial;
      const follow = await this.followUp;
      if (follow instanceof Error) throw new Error(`追加消息送达状态未确认，请核对后再继续。${follow.message}`);
      return initial.stopReason === 'end_turn' ? follow : initial;
    } finally {
      this.activeTurn = undefined;
      this.followUp = undefined;
    }
  }

  cancel(): Promise<void> {
    const turn = this.activeTurn;
    if (!turn || !this._id) return Promise.resolve();
    return this.cancelling ??= this.cancelTurn(this._id, Promise.all([turn, this.followUp])).finally(() => {
      this.cancelling = undefined;
    });
  }

  private async cancelTurn(sessionId: string, turn: Promise<unknown>): Promise<void> {
    this.requests.abort();
    if (!this.closing) this.requests = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.all([this.transport.notify('session/cancel', { sessionId }), turn]),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Antigravity did not stop.')), 10_000);
        }),
      ]);
    } catch {
      await this.transport.close();
    } finally {
      clearTimeout(timer);
    }
  }

  close(): Promise<void> {
    return this.closing ??= this.closeSession();
  }

  private async closeSession(): Promise<void> {
    this.requests.abort();
    try {
      await this.cancel();
      if (this._id) await this.transport.request('session/close', { sessionId: this._id }, 5000);
    } catch {
      // A broken transport still needs its child process cleaned up.
    } finally {
      await this.transport.close();
    }
  }

  private async initialize(): Promise<void> {
    const info = await this.transport.request<{ protocolVersion: number; agentInfo?: { name?: string; version?: string }; agentCapabilities?: { loadSession?: boolean; sessionCapabilities?: { resume?: unknown }; promptCapabilities?: { image?: boolean }; _meta?: { antigravity?: { systemPrompt?: { append?: boolean } } } } }>('initialize', {
      protocolVersion: 1,
      clientInfo: { name: 'craft-agents', title: 'Craft Agents', version: this.config.appVersion },
      clientCapabilities: {},
    });
    if (info?.protocolVersion !== 1) throw new Error('Unsupported Antigravity ACP version.');
    const { cwd, previousSessionId, mcpServers, additionalDirectories, systemPrompt } = this.config;
    const caps = info.agentCapabilities;
    const version = /^1\.(\d+)\.(\d+)/.exec(info.agentInfo?.version ?? '');
    this.supportsFollowUp = info.agentInfo?.name === 'Antigravity ACP Server' && !!version &&
      (Number(version[1]) > 6 || (Number(version[1]) === 6 && Number(version[2]) >= 4));
    this.images = caps?.promptCapabilities?.image !== false;
    const restore = caps?.sessionCapabilities?.resume || !caps?.loadSession ? 'session/resume' : 'session/load';
    const result = await this.transport.request<SessionResponse>(previousSessionId ? restore : 'session/new', {
      cwd,
      mcpServers: mcpServers ?? [],
      ...(previousSessionId ? { sessionId: previousSessionId } : {}),
      ...(additionalDirectories?.length ? { additionalDirectories } : {}),
      ...(systemPrompt && caps?._meta?.antigravity?.systemPrompt?.append !== false ? { _meta: { antigravity: { systemPrompt: { append: systemPrompt } } } } : {}),
    }, 65_000);
    this._id = previousSessionId ?? result?.sessionId;
    if (!this._id) throw new Error('Antigravity did not return a session ID.');
    if (result?.configOptions) this.configOptions = result.configOptions;
  }

  private async receive(method: string, params: AcpParams): Promise<unknown> {
    if (method === 'session/update') {
      if (this.closing || (this._id && params.sessionId !== this._id)) return;
      const update = params.update as AcpParams | undefined;
      if (!update) return;
      if (update.sessionUpdate === 'config_option_update' && Array.isArray(update.configOptions)) {
        this.configOptions = update.configOptions as ConfigOption[];
      }
      this.config.onUpdate?.(update);
      return;
    }
    if (method === 'session/request_permission') {
      const signal = this.requests.signal;
      const cancelled = { outcome: { outcome: 'cancelled' } };
      if (this.closing || !this._id || params.sessionId !== this._id || !this.config.onPermission) return cancelled;
      const options = Array.isArray(params.options) ? params.options as PermissionOption[] : [];
      const optionId = await this.config.onPermission((params.toolCall ?? {}) as AcpParams, options, signal);
      return !signal.aborted && optionId && options.some(option => option.optionId === optionId)
        ? { outcome: { outcome: 'selected', optionId } }
        : cancelled;
    }
    throw new AcpError(-32601, 'Craft does not support this ACP request.');
  }
}
