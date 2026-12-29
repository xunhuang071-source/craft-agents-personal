import { test, expect } from 'bun:test'
import { selectedModel } from './magpie-images'
import { getToolDefsAsJsonSchema } from '@craft-agent/session-tools-core'
const models = ['test/gpt-image-2','test/seedream-5.5']
const [first, second] = models
const draw = (text:string, requested?:string, ids:string[]=[]) => selectedModel(models,{text,ids},requested,first)
test('only user selection changes the image model', () => {
  expect(draw('画图')).toBe(first)
  expect(draw('请用 Seedream 5.5 画图')).toBe(second)
  expect(draw('不要用 Seedream 5.5')).toBe(first)
  expect(() => draw('对比 Seedream 5.5',second)).toThrow()
  expect(() => draw('画图',second)).toThrow()
  expect(draw('画图',undefined,[second!])).toBe(second)
  expect(draw('对比',second,models)).toBe(second)
  expect(() => draw('对比',undefined,models)).toThrow()
  expect(() => selectedModel(models,{text:'',ids:[]},undefined,'missing')).toThrow()
})
test('one short tool descriptor without a model catalog',()=>{
  const tools=getToolDefsAsJsonSchema().filter(t=>t.name==='generate_image')
  expect(tools.length).toBe(1)
  expect(JSON.stringify(tools[0]).length).toBeLessThan(700)
  expect(JSON.stringify(tools[0])).not.toContain('seedream')
})
