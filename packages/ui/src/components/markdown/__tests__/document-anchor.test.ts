import { expect, test } from 'bun:test'
import { locateSource } from '../document-anchor'
const original = '# 方案\r\n\r\n🙂你好，**你好**，你好，第四个你好，第五个你好。'
const start = original.indexOf('**') + 2
const anchor = {
  start,
  end: start + 2,
  before: original.slice(0, start),
  after: original.slice(start + 2),
  raw: '你好',
}
test('Chinese columns use source markup, emoji and CRLF, end exclusive', () => {
  expect(locateSource(anchor, original, original)?.range).toBe('3:7–3:9')
  expect(locateSource(anchor, original, '前言\n' + original)?.range).toBe('4:7–4:9')
})
test('do not substitute a different greeting or choose between identical paragraphs', () => {
  expect(locateSource(anchor, original, original + original)).toBeUndefined()
  expect(locateSource(anchor, original, '别处你好')).toBeUndefined()
  expect(locateSource(anchor, original, original.replace('**你好**', ''))).toBeUndefined()
})

test('whitespace drift keeps only a unique contextual match',()=>{
 const anchor={start:2,end:5,before:'先 ',after:' 后',raw:'甲 乙'}
 expect(locateSource(anchor,'先 甲 乙 后','先  甲\n乙 后')?.range).toBe('1:4–2:2')
})
