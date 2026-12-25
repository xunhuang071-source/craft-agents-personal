import { MentionEffort } from './mention-effort'
import * as React from 'react'
import { createPortal } from 'react-dom'
import { type Reference, encodeReference } from '@craft-agent/shared/mentions'
import { remember, type MentionItem } from './mention-menu'

type Row = { id: string; role: string; timestamp: number; content: string }
type FileNode = { name: string; path: string; type: string; children?: FileNode[] }
function paths(nodes: FileNode[], prefix = ''): string[] {
  return nodes.flatMap((n) => {
    const path = prefix + n.name
    if (!prefix && !['attachments', 'data', 'downloads', 'plans'].includes(n.name)) return []
    return n.type === 'directory' ? paths(n.children ?? [], path + '/') : [path]
  })
}
export function ReferenceEditor({
  item,
  anchor,
  value,
  close,
  save,
}: {
  anchor?: DOMRect
  item: MentionItem
  value: Reference
  close: () => void
  save: (r: Reference) => void
}) {
  const [rows, setRows] = React.useState<Row[]>([]),
    [files, setFiles] = React.useState<string[]>([])
  const [filter, query] = React.useState(''),
    [after, setAfter] = React.useState(''),
    [before, setBefore] = React.useState('')
  const [draft, set] = React.useState(value),
    [state, status] = React.useState('正在读取…')
  const dialog = React.useRef<HTMLDialogElement>(null)
  React.useEffect(() => {
    if (value.kind === 'model' && item.levels?.length && anchor) return
    const el = dialog.current!
    el.showModal()
    let live = true
    if (value.kind === 'conversation')
      Promise.all([
        window.electronAPI.getSessionMessages(value.id),
        window.electronAPI.getSessionFiles(value.id).catch(() => []),
      ])
        .then(([session, tree]) => {
          if (!live) return
          if (!session || session.isArchived || session.hidden) {
            status('此对话已不可用')
            return
          }
          setRows(
            session.messages.filter(
              (m) => (m.role === 'assistant' || m.role === 'user') && !m.isIntermediate && !m.hidden,
            ),
          )
          setFiles(paths(tree))
          status('')
        })
        .catch(() => {
          if (live) status('无法加载对话')
        })
    return () => {
      live = false
      el.close()
    }
  }, [value])
  const visible = rows.filter(
    (m) =>
      (!after || m.timestamp >= Date.parse(after)) &&
      (!before || m.timestamp < Date.parse(before) + 60000) &&
      m.content.toLowerCase().includes(filter.toLowerCase()),
  )
  const [problem, showProblem] = React.useState('')
  const [count, more] = React.useState(40)
  const button = 'text-xs px-2 py-1.5 rounded-md bg-foreground/5 hover:bg-foreground/10'
  if (draft.kind === 'model' && item.levels?.length && anchor) {
    return (
      <MentionEffort
        levels={item.levels}
        value={draft.level}
        anchor={anchor}
        dismiss={close}
        select={(level) => {
          remember(item.id, level)
          save({ ...draft, label: item.label, level })
        }}
      />
    )
  }
  return createPortal(
    <dialog
      ref={dialog}
      onCancel={close}
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto w-[460px] max-w-[94vw] max-h-[78vh] p-4 bg-background text-foreground rounded-xl shadow-modal-small backdrop:bg-black/30 text-sm"
    >
      <div className="font-medium truncate mb-3">{item.label}</div>
      {draft.kind === 'model' ? (
        <div>当前模型不支持调整思考强度</div>
      ) : state ? (
        <p>{state}</p>
      ) : (
        <>
          <label className="flex gap-2 items-center mb-3">
            <input
              type="checkbox"
              checked={!!draft.send}
              onChange={(e) => set({ ...draft, send: e.target.checked })}
            />
            发送任务给此对话
          </label>
          {draft.send ? (
            <p className="text-xs">发送时将向目标会话投递这条指令。目标会话将继续工作。</p>
          ) : (
            <>
              <input
                className="w-full rounded-md p-2 bg-foreground/5"
                placeholder="搜索对话内容"
                value={filter}
                onChange={(e) => query(e.target.value)}
              />
              <div className="flex gap-2 text-xs my-2">
                <input
                  aria-label="起始时间"
                  className="min-w-0 w-1/2"
                  type="datetime-local"
                  value={after}
                  onChange={(e) => setAfter(e.target.value)}
                />
                <input
                  aria-label="结束时间"
                  className="min-w-0 w-1/2"
                  type="datetime-local"
                  value={before}
                  onChange={(e) => setBefore(e.target.value)}
                />
              </div>
              <div className="flex gap-2 items-center text-xs">
                <button
                  type="button"
                  className={button}
                  onClick={() => set({ ...draft, from: undefined, to: undefined })}
                >
                  按需读取
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={!visible.length}
                  onClick={() => set({ ...draft, from: visible[0]?.id, to: visible.at(-1)?.id })}
                >
                  首尾之间全部消息
                </button>
                {draft.from ? '已指定范围' : '默认只读'}
              </div>
              <div className="max-h-[28vh] overflow-y-auto my-2">
                {visible.length > count && (
                  <button type="button" className={button} onClick={() => more(count + 40)}>
                    更早消息
                  </button>
                )}
                {visible.slice(-count).map((m) => (
                  <div className="border-b border-foreground/10 py-2 text-xs" key={m.id}>
                    <span className="text-muted-foreground">
                      {m.role === 'user' ? '用户' : '助手'} · {new Date(m.timestamp).toLocaleString()}
                    </span>
                    <button
                      className={button}
                      type="button"
                      onClick={() => set({ ...draft, from: m.id, to: m.id })}
                    >
                      {draft.from === m.id ? '已选起点' : '仅此条'}
                    </button>
                    {draft.from && rows.findIndex((x) => x.id === draft.from) < rows.indexOf(m) && (
                      <button className={button} type="button" onClick={() => set({ ...draft, to: m.id })}>
                        {draft.to === m.id ? '已选终点' : '选至此处'}
                      </button>
                    )}
                    <p className="whitespace-pre-wrap break-words mt-1">{m.content.slice(0, 1200)}</p>
                  </div>
                ))}
              </div>
              {files.length > 0 && (
                <details>
                  <summary>附件与成果 · {draft.files?.length ?? 0} / 8</summary>
                  {files.map((path) => (
                    <label key={path} className="block break-all text-xs py-1">
                      <input
                        type="checkbox"
                        checked={draft.files?.includes(path) ?? false}
                        disabled={!draft.files?.includes(path) && (draft.files?.length ?? 0) >= 8}
                        onChange={(e) =>
                          set({
                            ...draft,
                            files: e.target.checked
                              ? [...(draft.files ?? []), path]
                              : draft.files?.filter((x) => x !== path),
                          })
                        }
                      />{' '}
                      {path}
                    </label>
                  ))}
                </details>
              )}
            </>
          )}
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={button} onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="text-xs rounded-md bg-foreground text-background px-3"
          disabled={draft.kind === 'conversation' && !!state}
          onClick={() => {
            if (draft.kind === 'model' && draft.level) remember(item.id, draft.level)
            const next: Reference =
              draft.kind === 'conversation' && draft.send
                ? { kind: 'conversation', id: draft.id, label: item.label, send: true }
                : { ...draft, label: item.label }
            if (encodeReference(next).length > 32000) {
              showProblem('所选内容过多，请减少附件数量')
              return
            }
            save(next)
          }}
        >
          确定
        </button>
      </div>
    </dialog>,
    document.body,
  )
}
