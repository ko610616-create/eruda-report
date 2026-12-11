import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createStoryBatch,runStoryBatch} from '../../story-batch.mjs';
const files=n=>Array.from({length:n},(_,i)=>({name:'photo'+i}));
let id=0;const create=n=>createStoryBatch(files(n),()=>String(++id));
test('50 photos use separate IDs; 51 rejected',()=>{assert.equal(new Set(create(50).map(x=>x.id)).size,50);assert.throws(()=>create(51))});
test('all 50 saved, successful items are never rewritten on retry',async()=>{
 const items=create(50),writes=[];
 const ctx={active:()=>true,prepare:async i=>({id:i.id}),write:async s=>writes.push(s.id),wait:p=>p,onChange:()=>{}};
 assert.equal(await runStoryBatch(items,ctx),50);await runStoryBatch(items,ctx);assert.equal(writes.length,50);
});
test('retry only failed item, preserve stable ID',async()=>{
 const items=create(3),writes=[];let fail=true;
 const ctx={active:()=>true,prepare:async i=>({id:i.id}),write:async s=>{writes.push(s.id);if(s.id===items[1].id&&fail)throw Error('temporary')},wait:p=>p,onChange:()=>{}};
 assert.equal(await runStoryBatch(items,ctx),2);fail=false;assert.equal(await runStoryBatch(items,ctx),3);assert.deepEqual(writes,[items[0].id,items[1].id,items[2].id,items[1].id]);
});
test('timeout pauses queue, retry reuses pending write',async()=>{
 const items=create(2),writes=[];let resolve;
 const pending=new Promise(r=>resolve=r);let first=true;
 const ctx={active:()=>true,prepare:async i=>({id:i.id}),write:async s=>{writes.push(s.id);if(s.id===items[0].id)await pending},wait:p=>first?Promise.reject({code:'timeout'}):p,onChange:()=>{}};
 assert.equal(await runStoryBatch(items,ctx),0);first=false;resolve();assert.equal(await runStoryBatch(items,ctx),2);assert.deepEqual(writes,items.map(i=>i.id));
});
