import type { AcpParams } from './acp-transport.ts';

// Render only bounded, user-visible tool output. Never serialise arbitrary ACP metadata.
export function preview(value: unknown, limit = 16000): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value, (key, v) =>
    /authorization|cookie|password|secret|token|api[_-]?key|base64|^data$/i.test(key) ? '[redacted]' : v) ?? '';
  const clean = text.replace(/\b(Bearer|Basic)\s+[^\s,"']+/gi, '$1 [redacted]')
    .replace(/((?:api[_-]?key|password|token|secret|cookie|authorization)["']?\s*[:=]\s*["']?)[^\s,"'&]+/gi, '$1[redacted]')
    .replace(/\b(?:sk-[\w-]{12,}|AIza[\w-]{30,}|ya29\.[\w.-]+)/g, '[redacted]');
  return clean.length > limit ? clean.slice(0, limit) + '\n… 已截断' : clean;
}

export function safeInput(input: AcpParams): AcpParams {
  const text = preview(input, 8000);
  try { return JSON.parse(text); } catch { return { preview: text }; }
}

export function toolOutput(update: AcpParams): string {
  const blocks = Array.isArray(update.content) ? update.content : [];
  const text = blocks.flatMap(block => {
    if (block?.type === 'content' && block.content?.type === 'text') return [block.content.text];
    if (block?.type === 'text') return [block.text];
    if (block?.type === 'diff') return [`${block.path}\n${block.newText ?? ''}`];
    return [];
  }).join('\n');
  if (text) return preview(text);
  return update.rawOutput == null ? '' : preview(update.rawOutput);
}

export function failure(text: string): string {
  const kind = /429|rate.limit|resource_exhausted|quota/i.test(text) ? '服务限流或额度不足'
    : /sign.in|unauthenticated|401/i.test(text) ? '需要通过 agy 登录'
    : /permission|forbidden|403/i.test(text) ? '权限受限'
    : /closed|connection|ECONN|EPIPE|did not respond|timed out|network/i.test(text) ? '连接中断或超时'
    : /model.*(available|not found)|selected model/i.test(text) ? '模型不可用' : 'Antigravity 执行失败';
  return `${kind} · ${preview(text, 800)}`;
}

export function assistantFailure(text: string): boolean {
  return /^(?:⚠️?\s*)?(?:agent executor error|failed to construct executor): [^\n]+$/i.test(text.trim()) ||
    /^⚠️?\s*[A-Z][A-Z_0-9]+ \(code [45]\d\d\): [^\n]+$/.test(text.trim());
}

export interface ToolState {
  name: string; kind?: string; readPath?: string; foreground: boolean;
  input: AcpParams; result: string;
}

// A prompt response may precede the last foreground tool update. Wait for a
// quiet interval after its completion, but never terminate or replay a write on silence.
export class TurnBarrier {
  private revision = 0;
  private notify?: () => void;
  touch() { this.revision++; this.notify?.(); }
  async settle(blocked: () => boolean, cancelled: () => boolean, quietMs = 900) {
    while (!cancelled()) {
      const version = this.revision;
      const waiting = blocked();
      await new Promise<void>(resolve => {
        const wake = () => { clearTimeout(timer); this.notify = undefined; resolve(); };
        const timer = setTimeout(wake, waiting ? 1000 : quietMs);
        this.notify = wake;
      });
      if (!waiting && version === this.revision && !blocked()) return;
    }
  }
}
