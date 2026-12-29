import { it, expect } from 'bun:test'
import { rank } from '../mention-ranking'
import { encodeReference, decodeReference } from '@craft-agent/shared/mentions'
const image = { type:'model', image:true, id:'image:mock/art', label:'art' }
const chat = { type:'model', id:'mock/text', label:'article' }
const skill = { type:'skill', id:'words', label:'arts' }
for (const tab of ['all','model'] as const) for (const query of ['','art']) {
  it(`images last despite exact match and recent use: ${tab} ${query}`,()=>{
    const results = rank([image,chat,skill,{...skill,id:'more'},{...skill,id:'other'}],tab,query,{'model:image:mock/art':{n:9999,at:Date.now()}})
    expect(results.at(-1)).toBe(image)
    expect(results[0]).not.toBe(image)
  })
}
it('roundtrips image identity, never with reasoning effort',()=>{
  const ref = {kind:'model', image:true, connection:'magpie', label:'art', id:'mock/art'} as const
  expect(decodeReference(encodeReference(ref))).toEqual(ref)
  expect(decodeReference(encodeReference({...ref,level:'high'}))).toBeUndefined()
})
