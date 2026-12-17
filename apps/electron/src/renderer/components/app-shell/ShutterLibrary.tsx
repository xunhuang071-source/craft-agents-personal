import React from 'react'
import {
  Camera,
  Folder,
  Inbox,
  Plus,
  Ellipsis,
  ChevronLeft,
  Files,
  ArrowUpRight,
} from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Markdown } from '@/components/markdown'
import { toast } from 'sonner'
import './shutter-library.css'

type Note = {
  group: string
  body: string
  meta: {
    title: string
    source: string
    sid: string
    marks: { time: number }[]
  }
}
type Data = { notes: Note[]; groups: string[] }
type Request = { op: string; sid?: string; name?: string; group?: string }
const inbox = '未分类'
const api = (q: Request) => (window as any).shutter(q)
export function ShutterLibrary({
  open,
  close,
  workspace,
  sessions,
  projects,
  jump,
}: {
  open: boolean
  close: () => void
  workspace?: string | null
  sessions: ReadonlyMap<string, { name?: string; projectId?: string }>
  projects: readonly { id: string; name: string }[]
  jump: (id: string) => void
}) {
  const [data, set] = React.useState<Data>({ notes: [], groups: [] })
  const [group, select] = React.useState(''),
    [sid, read] = React.useState('')
  const [action, ask] = React.useState<Request | null>(null),
    [name, edit] = React.useState('')
  const [body, load] = React.useState('')
  React.useEffect(() => {
    let alive = true
    load('')
    if (open && sid)
      api({ op: 'read', sid })
        .then((v: string) => {
          if (alive) load(v)
        })
        .catch(() => {
          if (alive) {
            toast.error('无法打开笔记')
            read('')
          }
        })
    return () => {
      alive = false
    }
  }, [sid, open])
  const note = data.notes.find((n) => n.meta.sid === sid)
  const refresh = React.useCallback(async () => {
    const d: Data = await api({ op: open ? 'list' : 'marks' })
    d.notes.sort(
      (a, b) => b.meta.marks.at(-1)!.time - a.meta.marks.at(-1)!.time,
    )
    set(d)
    ;(window as any).shutterMarks = new Map(
      d.notes.map((n) => [n.meta.sid, n.meta.marks]),
    )
    window.dispatchEvent(new Event('shutter:refresh'))
  }, [open])
  React.useEffect(() => {
    if (workspace && 'shutter' in window)
      void refresh().catch(() => toast.error('无法读取快门笔记'))
  }, [workspace, open, refresh])
  React.useEffect(() => {
    const capture = async (e: Event) => {
      const q = (e as CustomEvent).detail,
        session = sessions.get(q.sid)
      const project = projects.find((p) => p.id === session?.projectId)
      try {
        const result = await api({
          ...q,
          op: 'capture',
          source: session?.name,
          projectId: session?.projectId,
          project: project?.name,
        })
        toast(result === 'duplicate' ? '已保存' : '已保存到快门', {
          id: 'shutter-capture',
          duration: 1200,
        })
      } catch {
        toast.error('摘录保存失败，请检查工作区写入权限')
        return
      }
      await refresh().catch(() => toast.error('请重新打开快门刷新笔记'))
    }
    window.addEventListener('shutter:capture', capture)
    return () => window.removeEventListener('shutter:capture', capture)
  }, [sessions, projects, refresh])
  function promptFor(op: string) {
    edit(
      op === 'renameGroup'
        ? group
        : op === 'rename'
          ? note?.meta.title || ''
          : '',
    )
    ask({ op, group, sid })
  }
  async function apply(q: Request) {
    try {
      await api(q)
      await refresh()
      ask(null)
      if (['renameGroup', 'create'].includes(q.op)) {
        select(q.name!)
        read('')
      }
      if (q.op === 'removeGroup') select(inbox)
      if (q.op === 'remove') read('')
      if (q.op === 'move') select(q.group!)
    } catch {
      toast.error('操作未完成，请检查名称和文件权限')
    }
  }
  const titles: Record<string, string> = {
    reveal: '在访达中显示',
    rename: '重命名笔记',
    renameGroup: '重命名分组',
    create: '新建分组',
    move: '移动到',
    remove: '删除整份笔记？',
    removeGroup: '删除分组？',
  }
  const removing = action?.op.startsWith('remove')
  const items = data.notes.filter((n) => !group || group === n.group)
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) close()
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="shutter-book !flex !gap-0 !p-0 !w-[96vw] !max-w-[1440px] h-[93vh] overflow-hidden !rounded-2xl"
      >
        <aside>
          <DialogTitle className="flex gap-2 items-center text-base">
            <Camera size={17} />
            快门
          </DialogTitle>
          {['', ...data.groups].map((g, i) => {
            const Icon = !g ? Files : g === inbox ? Inbox : Folder
            return (
              <React.Fragment key={g}>
                {i === 1 && (
                  <div className="shutter-folders">
                    分组
                    <button
                      aria-label="新建分组"
                      onClick={() => promptFor('create')}
                    >
                      <Plus />
                    </button>
                  </div>
                )}
                <button
                  className="shutter-row"
                  aria-current={group === g}
                  onClick={() => {
                    select(g)
                    read('')
                  }}
                >
                  <Icon />
                  <span className="truncate">{g || '全部摘录'}</span>
                </button>
              </React.Fragment>
            )
          })}
        </aside>
        <main>
          <header>
            {note && (
              <button aria-label="返回" onClick={() => read('')}>
                <ChevronLeft />
              </button>
            )}
            <b className="truncate">{group || '全部摘录'}</b>
            {(note || (group && group !== inbox)) && (
              <details
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget))
                    e.currentTarget.open = false
                }}
              >
                <summary aria-label="更多操作">
                  <Ellipsis />
                </summary>
                <div className="bg-background shadow-strong">
                  {(note
                    ? ['reveal', 'rename', 'move', 'remove']
                    : ['renameGroup', 'removeGroup']
                  ).map((op) => (
                    <button
                      key={op}
                      onClick={(e) => {
                        e.currentTarget.closest('details')!.open = false
                        if (op === 'reveal') {
                          void api({ op, sid }).catch(() => toast.error('无法定位笔记，请检查文件是否仍在快门目录中'))
                          return
                        }
                        promptFor(op)
                      }}
                    >
                      {titles[op]?.replace('？', '')}
                    </button>
                  ))}
                </div>
              </details>
            )}
          </header>
          {note ? (
            <article key={sid} className="bg-background shadow-middle">
              <section>
                <h1>{note.meta.title}</h1>
                <button
                  className="shutter-link"
                  onClick={() => {
                    if (!sessions.has(sid)) return toast('原始会话已不存在')
                    close()
                    jump(sid)
                  }}
                >
                  {note.meta.source === note.meta.title
                    ? '原始会话'
                    : note.meta.source}
                  <ArrowUpRight />
                </button>
                <hr />
                <Markdown mode="full">{body}</Markdown>
              </section>
            </article>
          ) : (
            <div className="shutter-grid">
              {items.map((n) => (
                <button
                  key={n.meta.sid}
                  className="shutter-card"
                  onClick={() => read(n.meta.sid)}
                >
                  <div
                    className="shutter-paper bg-background shadow-middle"
                    ref={(el) => {
                      if (el) el.inert = true
                    }}
                  >
                    <div>
                      <Markdown mode="full">{n.body}</Markdown>
                    </div>
                  </div>
                  <strong className="block truncate">{n.meta.title}</strong>
                  <small>{n.meta.marks.length} 条摘录</small>
                </button>
              ))}
              {!items.length && (
                <div className="shutter-empty">
                  <Camera size={28} />
                  <b>还没有摘录</b>
                  <span>选中文字或在回答下方点击「快门」即可保存</span>
                </div>
              )}
            </div>
          )}
        </main>
        <Dialog
          open={!!action}
          onOpenChange={(v) => {
            if (!v) ask(null)
          }}
        >
          <DialogContent aria-describedby={undefined} className="sm:max-w-sm">
            <DialogTitle>{action && titles[action.op]}</DialogTitle>
            {action && (
              <form
                className="grid gap-4 text-sm"
                onSubmit={(e) => {
                  e.preventDefault()
                  void apply({ ...action, name: name.trim() })
                }}
              >
                {action.op === 'move' ? (
                  data.groups
                    .filter((g) => g !== note?.group)
                    .map((g) => (
                      <button
                        type="button"
                        className="text-left rounded-lg p-2 hover:bg-foreground/5"
                        key={g}
                        onClick={() => void apply({ ...action, group: g })}
                      >
                        {g}
                      </button>
                    ))
                ) : (
                  <>
                    {removing ? (
                      <p>
                        {action.op === 'remove'
                          ? '将删除这份笔记中的全部摘录，并清除会话中的快门标记。'
                          : '分组中的笔记将全部移入「未分类」。'}
                      </p>
                    ) : (
                      <input
                        autoFocus
                        required
                        value={name}
                        maxLength={72}
                        pattern={'[^/\\\\:*?"<>|]+'}
                        onChange={(e) => edit(e.target.value)}
                        className="border rounded-lg px-3 py-2 bg-transparent"
                      />
                    )}
                    <div className="flex justify-end gap-3">
                      <button type="button" onClick={() => ask(null)}>
                        取消
                      </button>
                      <button
                        disabled={!removing && !name.trim()}
                        className="rounded-lg px-4 py-1.5 bg-foreground text-background"
                      >
                        {removing ? '删除' : '保存'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </DialogContent>
        </Dialog>
      </DialogContent>
    </Dialog>
  )
}
