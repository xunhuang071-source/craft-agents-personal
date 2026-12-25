import {expect,test} from 'bun:test';
import {assistantFailure, failure, preview, TurnBarrier} from './turn.ts';

test('cancellation wakes a blocked turn and silence never replays a write', async()=>{
  const barrier=new TurnBarrier(); let cancelled=false;
  const done=barrier.settle(()=>true,()=>cancelled);
  cancelled=true; barrier.touch(); await done;
},500);
test('distinguish terminal CLI error and example text',()=>{
  expect(assistantFailure('⚠ RESOURCE_EXHAUSTED (code 429): retry later')).toBe(true);
  expect(assistantFailure('Example: ⚠ RESOURCE_EXHAUSTED (code 429): retry later')).toBe(false);
  expect(failure('429 Bearer exampletoken')).not.toContain('exampletoken');
  expect(preview('a'.repeat(40000)).length).toBeLessThan(16100);
});
