// 확인 자동 답장 푸시: Firestore 에뮬레이터 + 모의 Auth/FCM. 실제 발송 없음.
import {after,before,beforeEach,test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {sendConfirmations,watchConfirmations,confirmCutover} from '../confirm-delivery.mjs';
import shared from '../notification.js';
const projectId='demo-eruda-confirm',owner='owner-x';let app,db,sent;
const at=new Date().toISOString(),since=Date.now()-3600000;
const svc=()=>({db,auth:{getUser:async uid=>({uid,email:uid+'@guardian.example.com',disabled:false})},fcm:{send:async m=>{sent.push(m)}}});
const notice=(x={})=>({key:'p1',sid:'k1',type:'결석',name:'가아이',memo:'비밀 메모',createdAt:at,...x});
const run=async(id,n,s=since)=>{await db.doc('notices/'+id).set(n);return sendConfirmations(svc(),id,n,owner,s)};
const all={[owner]:'큰사범님',s1:'상담실장님',s2:'김도경',s3:'다른 사범님'};
before(()=>{app=initializeApp({projectId},'confirm');db=getFirestore(app)});
after(()=>deleteApp(app));
beforeEach(async()=>{sent=[];
  await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}/databases/(default)/documents`,{method:'DELETE'});
  await db.doc('guardians/p1').set({status:'approved',sponsor:'',email:'p1@guardian.example.com'});
  await db.doc('grants/p1_k1').set({uid:'p1',sid:'k1',from:''});
  await db.doc('pushDevices/p1/devices/d').set({token:'tok',updatedAt:Timestamp.now()});
  for(const [id,name] of [['s1','실장님'],['s2','김도경'],['s3','다른 사범님']])await db.doc('staff/'+id).set({approved:true,name});
});
test('세 분은 따로 한 번씩, 다른 지도진 제외, 개인정보 없음',async()=>{
  await run('n1',notice({checkedBy:{[owner]:'큰사범님'}}));assert.equal(sent.length,1);
  await run('n1',notice({checkedBy:all}));await run('n1',notice({checkedBy:all}));
  assert.deepEqual(sent.map(m=>shared.notification(m.data).body).sort(),['김도경 사범님이 확인했습니다. 감사합니다.','상담실장님이 확인했습니다. 감사합니다.','큰사범님이 확인했습니다. 감사합니다.']);
  assert.ok(!/가아이|비밀/.test(JSON.stringify(sent)));
});
test('여러 날 알림은 사람마다 한 번만',async()=>{
  for(const id of ['a','b','c'])await run(id,notice({checkedBy:{s2:'김도경'}}));assert.equal(sent.length,1);
});
test('켜기 전 알림·테스트·지도진 메모·차단 보호자·미승인 지도진 제외',async()=>{
  const checkedBy={[owner]:'큰사범님'};
  await run('n1',notice({checkedBy}),Date.now()+1000);
  await run('n2',notice({checkedBy,name:'[테스트] 가'}));
  await run('n3',notice({checkedBy,key:'owner:x'}));
  await db.doc('staff/s2').update({approved:false});await run('n4',notice({checkedBy:{s2:'김도경'}}));
  await db.doc('guardians/p1').update({status:'revoked'});await run('n5',notice({checkedBy}));
  assert.equal(sent.length,0);
});
test('실시간 구독이 확인을 감지해 보내고 재시작해도 다시 안 보냄',async()=>{
  await db.doc('notices/n1').set(notice());
  let w=watchConfirmations(svc(),owner,since);
  try{
    await new Promise(r=>setTimeout(r,500));await w.flush();assert.equal(sent.length,0);
    await db.doc('notices/n1').update({['checkedBy.'+owner]:'큰사범님'});
    for(let i=0;i<20&&!sent.length;i++){await new Promise(r=>setTimeout(r,100));await w.flush()}
    assert.equal(sent.length,1);
  }finally{w.close()}
  w=watchConfirmations(svc(),owner,since);
  try{await new Promise(r=>setTimeout(r,700));await w.flush();assert.equal(sent.length,1)}finally{w.close()}
});
test('기준 시각은 처음 한 번만 정함',async()=>{
  const p=join(await mkdtemp(join(tmpdir(),'eruda-')),'c.json');
  assert.equal(await confirmCutover(p,111),111);assert.equal(await confirmCutover(p,222),111);
});
test('일반 답장 문구는 그대로',()=>{
  for(const d of [{kind:'parent-reply'},{kind:'parent-reply',confirm:'x'}])assert.match(shared.notification(d).body,/새 답장이 도착/);
});
