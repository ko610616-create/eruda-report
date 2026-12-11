import {test} from 'node:test';
import assert from 'node:assert/strict';
import {makeDeleteJobs,runDeleteJobs} from '../../story-delete.mjs';
test('50 shared photos; dedupe selection and leave others alone',async()=>{
 const ids=Array.from({length:50},(_,i)=>'p'+i);
 const jobs=makeDeleteJobs([...ids,ids[0]],()=>true,[]),calls=[];
 const ctx={active:()=>true,remove:async id=>calls.push(id),wait:p=>p,onChange:()=>{}};
 assert.equal((await runDeleteJobs(jobs,ctx)).length,50);await runDeleteJobs(jobs,ctx);
 assert.deepEqual(calls,ids);
});
test('legacy and shared partial retry never repeat successes',async()=>{
 const jobs=makeDeleteJobs(['a','b'],id=>id==='a',[{id:'1'},{id:'2'}]),calls=[];let fail=true;
 const ctx={active:()=>true,remove:async(id,student)=>{const k=id+(student?.id||'');calls.push(k);if(k==='b2'&&fail)throw Error('offline')},wait:p=>p,onChange:()=>{}};
 assert.deepEqual(await runDeleteJobs(jobs,ctx),['a']);fail=false;
 assert.deepEqual(await runDeleteJobs(jobs,ctx),['a','b']);assert.deepEqual(calls,['a','b1','b2','b2']);
});
test('timeout reuses existing promise, leaves remaining items untouched until retry',async()=>{
 const jobs=makeDeleteJobs(['a','b'],()=>true,[]),calls=[];let resolve,first=true;const pending=new Promise(r=>resolve=r);
 const ctx={active:()=>true,parallel:1,remove:async id=>{calls.push(id);if(id==='a')await pending},wait:p=>first?Promise.reject({code:'timeout'}):p,onChange:()=>{}};
 assert.deepEqual(await runDeleteJobs(jobs,ctx),[]);assert.deepEqual(calls,['a']);
 first=false;resolve();assert.deepEqual(await runDeleteJobs(jobs,ctx),['a','b']);assert.deepEqual(calls,['a','b']);
});
test('no delete after session changes',async()=>{const jobs=makeDeleteJobs(['a'],()=>true,[]);assert.deepEqual(await runDeleteJobs(jobs,{active:()=>false,remove:()=>{throw Error('unexpected')},wait:p=>p,onChange:()=>{}}),[])});
