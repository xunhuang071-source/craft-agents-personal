import { createHash } from 'node:crypto'
import type { PoolClient, PoolCallToolOptions } from './client.ts'
import type { ProxyToolDef } from './mcp-pool.ts'

type Args = Record<string, unknown>
const digest = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 24)
const text = (s: string) => ({ content: [{ type: 'text', text: s }] })
const conflict = (s: string) => ({
  ...text(
    `No edit sent. ${s} Fetch the current passage, preserve manual edits and reconcile before retrying. Never fall back to replacing the page.`,
  ),
  isError: true,
})
const key = (id: string, args: Args) =>
  JSON.stringify([
    args.workspace ?? '',
    id
      .split(/[?#]/)[0]!
      .match(/[0-9a-f-]{32,36}$/i)?.[0]
      ?.replaceAll('-', '')
      .toLowerCase() ?? id,
  ])
const custom = ['craft_focus', 'craft_radius', 'craft_section', 'craft_full', 'craft_revision', 'craft_start']
export function readingDef(def: ProxyToolDef) {
  if (def.name !== 'mcp__notion__notion-fetch') return def
  return {
    ...def,
    description:
      def.description +
      ' Long pages return an outline and excerpt. Focus with unique exact text, inspect adjacent lines or the section. Use craft_full for full review. Never infer missing text.',
    inputSchema: {
      ...def.inputSchema,
      properties: {
        ...(def.inputSchema.properties as Args),
        craft_focus: { type: 'string', description: 'Unique literal passage or heading' },
        craft_radius: {
          type: 'integer',
          minimum: 0,
          maximum: 50,
          description: 'Adjacent lines on each side (default 2)',
        },
        craft_section: { type: 'boolean', description: 'Return enclosing section of focus' },
        craft_start: { type: 'integer', minimum: 1, description: 'Read from this 1-based line' },
        craft_revision: {
          type: 'string',
          description: 'Previous view revision if its exact text is still in context',
        },
        craft_full: { type: 'boolean', description: 'Return complete original response' },
      },
    },
  }
}
function parse(raw: unknown) {
  const result = raw as { content?: { type: string; text?: string }[]; isError?: boolean }
  if (!result || result.isError || result.content?.length !== 1) return
  let body = result.content[0]?.text
  if (typeof body !== 'string') return
  let meta: Args = {}
  if (body.trimStart().startsWith('{')) {
    try {
      const { text: page, ...fields } = JSON.parse(body)
      if (typeof page !== 'string') return
      body = page
      meta = fields
    } catch {
      return
    }
  }
  const match = body.match(/^([\s\S]*?<content>\r?\n?)([\s\S]*)<\/content>([\s\S]*)$/)
  if (!match || !/<page\b/.test(match[1]!)) return
  const content = match[2]!,
    header = match[1]! + match[3]!
  const incomplete =
    /(?:truncated[=" :]+true|unknown_block_count[=" :]+[1-9]|<unknown\b)/i.test(header + content) ||
    !!meta.truncated ||
    Number(meta.unknown_block_count) > 0
  return { content, header, meta, incomplete }
}
function indexPage(content: string) {
  const lines = content.split('\n'),
    headings: { line: number; level: number; title: string }[] = []
  let code = false
  lines.forEach((s, line) => {
    if (/^\s*```/.test(s)) code = !code
    const h = !code && /^(#{1,6})\s+(.+)/.exec(s)
    if (h) headings.push({ line, level: h[1]!.length, title: s.slice(0, 160) })
  })
  return { content, lines, headings }
}
type Page = ReturnType<typeof indexPage>
function locate(p: Page, q: string) {
  const pos = p.content.indexOf(q)
  if (!q.trim() || pos < 0 || p.content.indexOf(q, pos + 1) !== -1) return
  const line = p.content.slice(0, pos).split('\n').length - 1
  return { line, end: line + q.split('\n').length }
}
function neighborhood(p: Page, q: string) {
  const hit = locate(p, q)
  if (!hit) return
  const title = p.headings.filter((h) => h.line <= hit.line).at(-1)?.title
  return JSON.stringify([title, p.lines.slice(Math.max(0, hit.line - 2), hit.end + 2)])
}
function view(p: Page, a: Args, info: NonNullable<ReturnType<typeof parse>>) {
  const q = String(a.craft_focus ?? ''),
    hit = locate(p, q),
    r = Math.min(50, Math.max(0, Number(a.craft_radius ?? 2)))
  let start = hit ? Math.max(0, hit.line - r) : Math.max(0, Number(a.craft_start ?? 1) - 1),
    end = hit ? hit.end + r : start + 60
  const head = p.headings.filter((h) => h.line <= (hit?.line ?? start)).at(-1)
  if (hit && a.craft_section) {
    start = head?.line ?? 0
    end = p.headings.find((h) => h.line > hit.line && h.level <= (head?.level ?? 6))?.line ?? p.lines.length
  }
  end = Math.min(p.lines.length, end)
  const outline = p.headings.slice(0, 50).map((h) => [h.line + 1, h.title])
  const meta = {
    metadata: info.meta,
    header: info.header.slice(0, 1300),
    sourceIncomplete: info.incomplete,
    lines: p.lines.length,
    outlineLimited: p.headings.length > 50,
  }
  if (q && !hit)
    return {
      ...text(
        JSON.stringify({
          ...meta,
          outline,
          error: 'Missing or ambiguous focus. Use longer literal text or craft_start.',
        }),
      ),
      isError: true,
    }
  if (start >= p.lines.length) return { ...text('craft_start exceeds page length'), isError: true }
  if (!hit) while (end > start + 1 && p.lines.slice(start, end).join('\n').length > 3200) end--
  const body = p.lines.slice(start, end).join('\n')
  const revision = digest(
    JSON.stringify([body, head?.title, q, r, a.craft_section, info.incomplete, info.meta.url]),
  )
  const fields = {
    ...meta,
    craft_revision: revision,
    section: head?.title,
    range: [start + 1, end],
    partial: start > 0 || end < p.lines.length,
  }
  if (q && a.craft_revision === revision)
    return text(
      JSON.stringify({
        unchanged: true,
        craft_revision: revision,
        range: fields.range,
        sourceIncomplete: info.incomplete,
        section: head?.title,
      }),
    )
  return text(JSON.stringify({ ...fields, ...(!hit ? { outline } : {}), body }))
}

// Session/connection-local snapshots. A fresh fetch is required before reuse and before a patch.
export class NotionPages {
  private pages = new Map<string, Page>()
  private complete = new WeakSet<Page>()
  private visible = new WeakMap<Page, Set<number>>()
  private epoch = 0
  clear() {
    this.epoch++
    this.pages.clear()
  }
  private remember(k: string, p: Page) {
    this.pages.delete(k)
    if (p.content.length > 1_000_000) return
    this.pages.set(k, p)
    while (
      this.pages.size > 8 ||
      [...this.pages.values()].reduce((n, x) => n + x.content.length, 0) > 2_000_000
    )
      this.pages.delete(this.pages.keys().next().value!)
  }
  async run(client: PoolClient, name: string, args: Args, options?: PoolCallToolOptions): Promise<unknown> {
    const epoch = this.epoch
    if (name === 'notion-fetch' && typeof args.id === 'string') {
      const clean = { ...args }
      for (const f of custom) delete clean[f]
      const k = key(args.id, args),
        previous = this.pages.get(k)
      const raw = await client.callTool(name, clean, options).catch((error) => {
        this.pages.delete(k)
        throw error
      })
      if (epoch !== this.epoch) return conflict('Connection or page changed.')
      const info = parse(raw)
      if (!info || info.incomplete || args.id.startsWith('notion://')) {
        if (!info || info.incomplete) this.pages.delete(k)
        return raw
      }
      const p = previous?.content === info.content ? previous : indexPage(info.content)
      const output =
        args.include_discussions ||
        args.include_transcript ||
        args.craft_full ||
        (!args.craft_focus && !args.craft_start && !args.craft_revision && p.content.length < 4500)
          ? raw
          : view(p, args, info)
      if (output === raw) this.complete.add(p)
      else if (!(output as { isError?: boolean }).isError) {
        const { range } = JSON.parse((output as ReturnType<typeof text>).content[0]!.text)
        if (range) {
          const lines = this.visible.get(p) ?? new Set<number>()
          for (let i = range[0] - 1; i < range[1]; i++) lines.add(i)
          this.visible.set(p, lines)
        }
      }
      if (!(output as { isError?: boolean }).isError) this.remember(k, p)
      return output
    }
    if (name !== 'notion-update-page') return client.callTool(name, args, options)
    const k = key(String(args.page_id), args),
      prior = this.pages.get(k)
    if (['update_content', 'replace_content', 'insert_content'].includes(String(args.command))) {
      if (!prior) return conflict('Read this page first.')
      if (args.command === 'replace_content' && !this.complete.has(prior))
        return conflict('Full replacement requires a full read.')
      const raw = await client.callTool(
        'notion-fetch',
        { id: args.page_id, ...(args.workspace ? { workspace: args.workspace } : {}) },
        options,
      )
      const info = parse(raw)
      if (!info || info.incomplete || epoch !== this.epoch || this.pages.get(k) !== prior) {
        this.pages.delete(k)
        return conflict('Cannot verify latest page.')
      }
      const fresh = info.content === prior.content ? prior : indexPage(info.content)
      if (args.command === 'update_content') {
        if (!Array.isArray(args.content_updates) || !args.content_updates.length)
          return conflict('Missing changes.')
        for (const op of args.content_updates) {
          if (typeof op?.old_str !== 'string') return conflict('Missing original text.')
          if (
            op.replace_all_matches &&
            this.complete.has(prior) &&
            prior === fresh &&
            op.old_str.trim() &&
            prior.content.includes(op.old_str)
          )
            continue
          const hit = locate(prior, op.old_str)
          if (hit && !this.complete.has(prior))
            for (let i = hit.line; i < hit.end; i++) {
              if (!this.visible.get(prior)?.has(i)) return conflict('Read the target passage first.')
            }
          const old = neighborhood(prior, op.old_str)
          if (!old || old !== neighborhood(fresh, op.old_str))
            return conflict('Original text is missing, ambiguous or its surrounding lines changed.')
        }
      } else if (fresh !== prior) return conflict('Page changed.')
    }
    this.pages.delete(k)
    this.epoch++
    try {
      return await client.callTool(name, args, options)
    } finally {
      this.pages.delete(k)
      this.epoch++
    }
  }
}

// Only offer personal context tools after the user names that operation. Generic page reads stay available.
export function notionRequested(name: string, message: string, input?: Args) {
  if (!name.startsWith('mcp__notion__')) return true
  const operation = name.slice('mcp__notion__notion-'.length)
  if (
    /(?:不要|禁止|无需|别|不必).{0,16}(?:技能|记忆|个人指令|综合上下文|综合背景)/i.test(message) &&
    (operation.includes('skill') ||
      operation.includes('memory') ||
      operation === 'get-context' ||
      input?.id === 'memory' ||
      input?.parent === 'memory')
  )
    return false
  if (operation === 'get-context')
    return /notion-get-context|(?:读取|加载|获取|调用|调取).{0,10}(?:Notion|诺申).{0,4}(?:综合上下文|个人指令|综合背景)|load notion context/i.test(
      message,
    )
  if (operation.includes('skill'))
    return /(?:使用|用一下|调用|读取|查看|列出|启用|查找|打开|更新|配置|创建|上传|下载|按).{0,32}(?:技能|skill)|(?:技能|skill).{0,18}(?:目录|列表|用一下|使用)|notion-[\w-]*skill|\[skill:|\$[a-z]/i.test(
      message,
    )
  if (
    operation.includes('memory') ||
    (operation === 'fetch' && ['memory', 'notion://docs/memory'].includes(String(input?.id))) ||
    input?.parent === 'memory'
  )
    return /记忆|about\b|memor(?:y|ies)|记到|记住/i.test(message)
  return true
}
