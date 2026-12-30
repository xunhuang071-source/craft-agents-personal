import { constants } from 'node:fs'
import { copyFile, link, lstat, mkdir, readdir, realpath, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { executionDirectory, isLocalSession } from '@craft-agent/shared/sessions'

/** No transcript scanning, background mirror or inference from downloads. Only the
 * final response can promote a file explicitly staged for this foreground turn. */
export type OutputTurn = { session: string; stage: string; project: string; target: string; context: string }
const formats = /^(?:docx?|xlsx?|pptx?|pdf|rtf|pages|numbers|key|odt|ods|odp|md|txt|csv|tsv|json|html?|svg|png|jpe?g|webp|gif|mp[34]|m4[av]|wav|mov|srt|vtt|webm|zip)$/i
const blocked = /^(?:\.|credentials\.|secrets?\.|session\.jsonl|config\.json)|[\r\n\0]/i

export function outputTurn(workspace: string, session: string, selected: string | undefined, canPublish: boolean): OutputTurn | undefined {
  if (!isLocalSession(workspace, session)) return
  const project = resolve(selected || workspace)
  const cwd = executionDirectory(workspace, basename(session), selected)
  const work = join(session, 'work')
  const stage = canPublish && cwd === work ? join(session, 'outputs', randomUUID()) : ''
  const target = project === resolve(workspace) ? join(project, '成果', basename(session)) : join(project, '成果')
  const context = [
    'Local execution directory for relative tool paths: ' + JSON.stringify(cwd) + '. Project materials: ' + JSON.stringify(project) + '. Use absolute paths for project inputs and project instructions. Keep transient scripts, render frames, OCR and logs in ' + JSON.stringify(join(work, '.scratch')) + '.',
    'For CPU-heavy media or batch jobs, run one foreground command at a time prefixed with CRAFT_HEAVY=1. Keep thread counts low (2 where supported). Do not detach or parallelize those jobs unless explicitly requested.',
    ...(stage ? [
      'For requested deliverables and independently reusable project drafts only, create files directly inside this turn’s output directory: ' + JSON.stringify(stage) + '. Link each finished file with an absolute Markdown link in your final answer. Craft will copy those files to ' + JSON.stringify(target) + ' and update links. No directories, symlinks, credentials or temporary files. For a specific user-selected destination, local-only work or in-place edits follow the user instead and do not stage duplicates.',
    ] : []),
  ].join('\n')
  return { session, stage, project, target, context }
}

async function directDirectory(path: string, parent: string) {
  const info = await lstat(path)
  if (!info.isDirectory() || await realpath(path) !== join(parent, basename(path))) throw Error('Unsafe output directory')
}

// Build the copy under a unique name. A hard link publishes only complete bytes
// and fails atomically on name collisions. Never overwrite a user-edited version.
async function publish(turn: OutputTurn, name: string, live: () => boolean) {
  const src = join(turn.stage, name)
  const original = await lstat(src)
  if (!original.isFile() || original.nlink !== 1 || !original.size) throw Error('Invalid output')
  let parent = await realpath(turn.project)
  for (const part of relative(turn.project, turn.target).split(sep)) {
    const next = join(parent, part)
    try { await mkdir(next) } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err }
    await directDirectory(next, parent)
    parent = await realpath(next)
  }
  const temp = join(parent, `.craft-${randomUUID()}.partial`)
  await copyFile(src, temp, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
  try {
    const end = await lstat(src)
    if (original.ino !== end.ino || original.mtimeMs !== end.mtimeMs || original.size !== end.size || (await lstat(temp)).size !== end.size) throw Error('Output changed')
    const ext = extname(name)
    for (let i = 1; i <= 100; i++) {
      if (!live()) throw Error('Turn no longer active')
      const file = i === 1 ? name : basename(name, ext) + `_v${i}` + ext
      try { await link(temp, join(parent, file)); return join(turn.target, file) }
      catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (code === 'EEXIST') continue
        // Some File Provider volumes do not implement hard links.
        if (!['ENOTSUP', 'EPERM', 'EXDEV', 'EOPNOTSUPP'].includes(code || '')) throw err
        if (!live()) throw Error('Turn no longer active')
        try {
          await copyFile(temp, join(parent, file), constants.COPYFILE_EXCL)
          return join(turn.target, file)
        } catch (copyError) { if ((copyError as NodeJS.ErrnoException).code !== 'EEXIST') throw copyError }
      }
    }
    throw Error('Too many versions')
  } finally { await unlink(temp).catch(() => {}) }
}

export async function deliverOutputs(turn: OutputTurn, text: string, live: () => boolean): Promise<string> {
  if (!turn.stage || !text.includes(basename(turn.stage)) || !live()) return text
  let failed = false
  let linked = false
  try {
    const session = await realpath(turn.session)
    await directDirectory(dirname(turn.stage), session)
    await directDirectory(turn.stage, join(session, 'outputs'))
    const files = await readdir(turn.stage)
    for (const name of files) {
      if (!live()) break
      const src = join(turn.stage, name)
      const forms = [src, encodeURI(src), pathToFileURL(src).href, pathToFileURL(src).pathname]
      const links = forms.flatMap(value => [`](${value})`, `](<${value}>)`])
      if (!links.some(value => text.includes(value))) continue
      linked = true
      try {
        if (blocked.test(name) || !formats.test(extname(name).slice(1))) throw Error('Unsupported output')
        const target = await publish(turn, name, live)
        const href = pathToFileURL(target).href.replaceAll('(', '%28').replaceAll(')', '%29')
        for (const match of links) text = text.replaceAll(match, () => `](${href})`)
      } catch { failed = true }
    }
  } catch { failed = true }
  return failed || !linked ? text + '\n\n部分成果未能保存到资料空间，请从本地链接核对文件。' : text
}
