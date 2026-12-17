import { test, expect } from 'bun:test'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { shutter } from './shutter'
for (const reverse of [false, true])
  test('shutter lifecycle, selection first ' + !reverse, () => {
    const root = mkdtempSync(join(tmpdir(), 'shutter-'))
    try {
      const call = (op: string, args: Record<string, unknown> = {}) =>
        shutter(root, { op, sid: 's', ...args })
      const note = {
        source: '源标题',
        project: '原组',
        projectId: 'p',
        mid: 'm',
        text: '**原文**及其他',
      }
      const part = {
        ...note,
        start: 0,
        end: 2,
        quote: '原文',
        text: '**原文**',
      }
      const [a, b] = reverse ? [note, part] : [part, note]
      expect(call('capture', a)).toBe('saved')
      expect(call('capture', b)).toBe('saved')
      expect(call('capture', a)).toBe('duplicate')
      expect(call('read')).toBe(a.text + '\n\n---\n\n' + b.text)
      call('renameGroup', { group: '原组', name: '新组' })
      call('create', { name: '自定' })
      call('move', { group: '自定' })
      call('rename', { name: '书摘' })
      const shown: string[] = []
      const reveal = () => shutter(root, { op: 'reveal', sid: 's', path: '/ignored' }, file => { shown.push(file) })
      reveal()
      expect(shown).toEqual([join(root, 'shutter', '自定', '书摘.md')])
      call('capture', { ...note, mid: 'two', source: '更名' })
      expect(String(call('read')).endsWith(note.text)).toBe(true)
      for (const sid of ['b', 'c']) call('capture', { ...note, sid })
      const list = () => (call('list') as any).notes
      expect(list().length).toBe(3)
      expect(list().find((n: any) => n.meta.sid === 'b').group).toBe('新组')
      expect(list().find((n: any) => n.meta.sid === 's').meta.source).toBe(
        '源标题',
      )
      call('removeGroup', { group: '新组' })
      expect(list().filter((n: any) => n.group === '未分类').length).toBe(2)
      expect(() => call('move', { group: '..' })).toThrow()
      call('remove')
      expect(reveal).toThrow('Missing note')
      expect(shown.length).toBe(1)
      expect(list().length).toBe(2)
      expect(call('capture', a)).toBe('saved')
      symlinkSync(root, join(root, 'shutter', '外部'))
      expect(() =>
        call('capture', { ...note, sid: 'x', project: '外部', projectId: 'x' }),
      ).toThrow()
    } finally {
      rmSync(root, { recursive: true })
    }
  })
