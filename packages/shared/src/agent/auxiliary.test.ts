import {expect,test} from 'bun:test'
import {routeAuxiliary,catalog,validateSettings,type Target} from './auxiliary.ts'
const current={model:'main',connection:'one'},target={model:'chosen',connection:'two'}
const settings={target,thinking:'low' as const}
const list=[{slug:'two',name:'Second',models:['chosen'],providerType:'pi'}, {slug:'agy',models:['x'],providerType:'antigravity_acp'}] as any
const ask={prompt:'test'}
test('catalog omits Antigravity and exposes only model identity',()=>{
 expect(catalog(list)).toEqual([{connection:'two',provider:'Second',model:'chosen'}]); expect(validateSettings(settings,list)).toEqual(settings)
 expect(()=>validateSettings(settings,[])).toThrow()
})
test('explicit selection never falls back',async()=>{
 const calls:Target[]=[]
 await expect(routeAuxiliary(current,settings,{...ask,...target},async t=>{calls.push(t);throw Error('denied')})).rejects.toThrow('denied')
 expect(calls).toEqual([target])
})
test('default failure retries once on the main model with independent effort',async()=>{
 const calls:Target[]=[]
 await routeAuxiliary(current,settings,ask,async(t,l)=>{expect(l).toBe('low');calls.push(t);return {text:t===current?'yes':''}})
 expect(calls).toEqual([target,current])
})
test('no duplicate fallback when following main',async()=>{
 let n=0;await expect(routeAuxiliary(current,{thinking:'off'},ask,async()=>{n++;throw Error('failed')})).rejects.toThrow();expect(n).toBe(1)
})
test('single call overrides do not change the setting',async()=>{
 const r=await routeAuxiliary(current,settings,{...ask,model:'x',thinkingLevel:'high'},async(t,l)=>({text:t.model+l}))
 expect(r.text).toBe('xhigh'); expect(settings.thinking).toBe('low')
})
