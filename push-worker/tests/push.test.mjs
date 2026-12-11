import {after, before, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment, assertFails, assertSucceeds} from '@firebase/rules-unit-testing';
import {doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, collection, serverTimestamp, setLogLevel} from 'firebase/firestore';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,FieldValue,Timestamp} from 'firebase-admin/firestore';
import {pollBroadcasts,runTestBroadcast} from '../broadcast.mjs';
import {sendReportOrStaff} from '../report-delivery.mjs';
import {recipients} from '../logic.mjs';
import push from '../notification.js';

const projectId='demo-eruda-push', owner='fixture-owner', parent='fixture-parent', adminStamp=FieldValue.serverTimestamp;
const hash=s=>createHash('sha256').update(s).digest('hex');
let env, app, db, services, calls;
const client=uid=>uid ? env.authenticatedContext(uid,{email:uid===owner?'ko610616@gmail.com':uid+'@example.test'}).firestore() : env.unauthenticatedContext().firestore();
const request=(message='오늘 수업 안내',preset='custom')=>({ownerUid:owner,preset,message,createdAt:serverTimestamp()});
const write=(uid,path,data)=>setDoc(doc(client(uid),path),data);
const get=async path=>(await db.doc(path).get()).data();
const queue=(id,message,preset='custom')=>write(owner,'pushBroadcasts/'+id,request(message,preset));
const send=()=>pollBroadcasts(services,owner);
async function seedParent(uid, token, props={}) {
  const batch=db.batch(), sid='kid-'+uid;
  batch.set(db.doc('guardians/'+uid),{status:'approved',sponsor:'',email:uid+'@guardian.example.com',...props});
  batch.set(db.doc('grants/'+uid+'_'+sid),{uid,sid,from:''});
  if(token)batch.set(db.doc('pushDevices/'+uid+'/devices/phone'),{token,updatedAt:adminStamp()});
  await batch.commit();
}
before(async()=>{
  const local=/^(localhost|127\.0\.0\.1):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST||'');
  assert.ok(local,'Set FIRESTORE_EMULATOR_HOST to a loopback emulator; no production backend is allowed.');
  setLogLevel('silent');
  const rules=process.env.ERUDA_RULES_FILE ? await readFile(process.env.ERUDA_RULES_FILE,'utf8')
    : await readFile(new URL('../../firestore.rules',import.meta.url),'utf8');
  env=await initializeTestEnvironment({projectId,firestore:{host:local[1],port:Number(local[2]),rules}});
  app=initializeApp({projectId},'push-tests'); db=getFirestore(app);
});
beforeEach(async()=>{
  await env.clearFirestore(); calls=[];
  await db.doc('pushConfig/web').set({ownerUid:owner, enabled:true, broadcastsEnabled:true, legacyBefore:adminStamp()});
  services={db, auth:{getUser:async uid=>({uid, disabled:uid==='disabled'})},
    fcm:{send:async payload=>{calls.push(payload);return 'mock-fcm-accepted';}}};
});
after(async()=>{if(env)await env.cleanup();if(app)await deleteApp(app);});

test('rules allow only the configured UID to create/read notices, templates and history; all client history writes denied',async()=>{
  const testReq={...request(),testUid:parent}, template={message:'문구',updatedAt:serverTimestamp()};
  await db.doc('staff/director').set({approved:true,noticeWrite:true});
  await db.doc('staff/teacher').set({approved:true});
  await assertSucceeds(queue('owner','직접 공지'));
  await assertSucceeds(write(owner,'pushBroadcastTests/a',testReq));
  await assertSucceeds(write(owner,'pushBroadcastTemplates/a',template));
  await assertSucceeds(getDocs(collection(client(owner),'pushBroadcasts')));
  await assertSucceeds(getDocs(collection(client(owner),'pushBroadcastResults')));
  for(const uid of ['director','teacher',parent,null]){
    await assertFails(write(uid,'pushBroadcasts/blocked',request()));
    await assertFails(write(uid,'pushBroadcasts/spoof',{...request(),ownerUid:uid}));
    await assertFails(write(uid,'pushBroadcastTests/blocked',testReq));
    await assertFails(write(uid,'pushBroadcastTemplates/blocked',template));
    await assertFails(getDoc(doc(client(uid),'pushBroadcasts/owner')));
    await assertFails(getDocs(collection(client(uid),'pushBroadcastResults')));
  }
  for(const uid of [owner,'director','teacher',parent,null]){
    for(const path of ['pushBroadcastResults/a','pushBroadcastTestResults/a','pushBroadcastState/cursor','pushSent/other/notices/key',
      'pushBroadcastResults/a/audience/0','pushConfig/web'])await assertFails(write(uid,path,{accepted:99}));
    await assertFails(updateDoc(doc(client(uid),'pushBroadcasts/owner'),{message:'변경'}));
    await assertFails(deleteDoc(doc(client(uid),'pushBroadcasts/owner')));
  }
  await assertSucceeds(updateDoc(doc(client(owner),'pushBroadcastTemplates/a'),{message:'수정',updatedAt:serverTimestamp()}));
  await assertSucceeds(deleteDoc(doc(client(owner),'pushBroadcastTemplates/a')));
});

test('rules and shared UI/worker validation agree on blank, Korean, multiline, emoji, 150 and 151 code points',async()=>{
  const values=['', ' \t\n　\u00a0\ufeff','가'.repeat(150),'가'.repeat(151),'😀'.repeat(150),'😀'.repeat(151),
    '👨‍👩‍👧‍👦\n'+'한'.repeat(142),'한\n😀 ','\n'.repeat(149)+'끝','\n'.repeat(150)+'끝'];
  for(const [i,v] of values.entries()){
    const check=push.validMessage(v)?assertSucceeds:assertFails;
    await check(queue('body'+i,v,'band'));
    await check(write(owner,'pushBroadcastTemplates/t'+i,{message:v,updatedAt:serverTimestamp()}));
    await check(write(owner,'pushBroadcastTests/t'+i,{...request(v),testUid:parent}));
  }
  for(const d of [
    {ownerUid:owner,preset:'band',createdAt:serverTimestamp()}, {...request(),message:null},
    {...request(),preset:'anything'}, {...request(),extra:true}, {...request(),ownerUid:parent},
    {...request(),testUid:parent}, {...request(),createdAt:new Date(0)}
  ])await assertFails(write(owner,'pushBroadcasts/invalid',d));
});
test('registration and monthly read markers remain private; test-only activation blocks the normal queue',async()=>{
  const token={token:'fixture',updatedAt:serverTimestamp()};
  await assertSucceeds(write(parent,'pushDevices/'+parent+'/devices/phone',token));
  await assertFails(getDoc(doc(client('director'),'pushDevices/'+parent+'/devices/phone')));
  await assertSucceeds(write(parent,'pushReads/'+parent+'/months/2026-12',{readAt:serverTimestamp()}));
  await assertFails(write('director','pushReads/'+parent+'/months/2026-12',{readAt:serverTimestamp()}));
  await assertFails(write(parent,'pushReads/'+parent+'/months/2026-13',{readAt:serverTimestamp()}));
  await db.doc('pushConfig/web').update({broadcastsEnabled:false});
  await assertFails(queue('broadcast','전체'));
  await assertSucceeds(write(owner,'pushBroadcastTests/test',{...request('테스트'),testUid:parent}));
  await send();assert.equal(calls.length,0);
});
test('one monthly report, two distinct announcements, exact immutable text; replay/concurrent poll adds no sends or counts',async()=>{
  await seedParent(parent,'fixture-phone');
  const people=new Map([[parent,{status:'approved'}]]), grants=[{uid:parent,sid:'child',from:''}];
  const target=recipients([{kind:'kids',id:'child',data:{records:[{date:'2026-12-01'}]}}],people,grants,new Map(),owner)[0];
  await sendReportOrStaff(services,target,Date.now());await sendReportOrStaff(services,target,Date.now());
  assert.equal((await get('pushSent/'+parent+'/months/2026-12')).status,'accepted');
  await write(parent,'pushReads/'+parent+'/months/2026-12',{readAt:serverTimestamp()});
  await write(parent,'pushReads/'+parent+'/months/2027-01',{readAt:serverTimestamp()});
  await sendReportOrStaff(services,{...target,ids:['2027-01']},Date.now());
  assert.equal(calls.length,1);
  const texts=['  직접 쓴 공지\n🥋  ','수정한 밴드 공지\n금요일에 만나요!'];
  await write(owner,'pushBroadcastTemplates/k',{message:texts[0],updatedAt:serverTimestamp()});
  await queue('a',texts[0]); await queue('b',texts[1],'band');
  await Promise.all([send(),send()]);
  await db.doc('pushBroadcastState/cursor').delete();await send();
  await updateDoc(doc(client(owner),'pushBroadcastTemplates/k'),{message:'수정',updatedAt:serverTimestamp()});
  await deleteDoc(doc(client(owner),'pushBroadcastTemplates/k'));
  assert.deepEqual(calls.map(x=>x.data.kind).sort(),['broadcast','broadcast','parent']);
  assert.deepEqual(calls.filter(x=>x.data.kind==='broadcast').map(x=>x.data.message).sort(),texts.toSorted());
  for(const [i,id] of ['a','b'].entries()){
    const h=await get('pushBroadcastResults/'+id);
    assert.deepEqual([h.target,h.accepted,h.failed,h.skipped,h.unknown,h.message],[1,1,0,0,0,texts[i]]);
    assert.ok(h.finishedAt&&h.startedAt&&h.requestedAt);
    const data=calls.find(c=>c.data.eventId===id).data;
    assert.deepEqual(push.notification(data),{title:h.title,body:texts[i]});
  }
});
test('eligible family and legacy accounts; revoked sponsors/links, pending users, disabled and missing tokens',async()=>{
  await seedParent(parent,'phone');
  await seedParent('tokenless');await seedParent('disabled','disabled-token');
  await seedParent('pending','pending-token',{status:'pending'});
  await seedParent('revoked','revoked-token',{status:'revoked'});
  for(const [uid,from] of [['family',parent],['removed-link',parent],['revoked-family','revoked']]){
    await db.doc('guardians/'+uid).set({status:'approved',sponsor:from});
    const sid=uid==='removed-link'?'different':'kid-'+from;
    await db.doc('grants/'+uid+'_'+sid).set({uid,sid,from});
    await db.doc('pushDevices/'+uid+'/devices/phone').set({token:uid,updatedAt:adminStamp()});
  }
  await db.doc('guardians/legacy').set({status:'approved',sponsor:'',email:'old@parent.example.com'});
  await db.doc('pushDevices/legacy/devices/phone').set({token:'old',updatedAt:adminStamp()});
  await queue('family','안내');await send();
  assert.deepEqual(calls.map(c=>c.data.recipientUid).sort(),['family',parent,'legacy'].sort());
  const h=await get('pushBroadcastResults/family');assert.deepEqual([h.target,h.accepted,h.skipped,h.noToken],[5,3,2,1]);
});
test('legacy compatibility uses immutable create time; invalid requests never fall back to a known preset',async()=>{
  await seedParent(parent,'fixture');
  const old={ownerUid:owner,preset:'event',createdAt:adminStamp()};
  await db.doc('pushBroadcasts/old').set(old);
  await db.doc('pushBroadcasts/invalidOldCustom').set({...old,preset:'custom'});
  await db.doc('pushConfig/web').update({legacyBefore:adminStamp()});
  await db.doc('pushBroadcasts/newWithoutBody').set({...old,createdAt:Timestamp.fromMillis(Date.now()-3000)});
  await db.doc('pushBroadcasts/newBlank').set({...old,message:'　'});
  await db.doc('pushBroadcasts/wrongOwner').set({...old,message:'안내',ownerUid:'director'});
  await db.doc('pushBroadcasts/extra').set({...old,message:'안내',testUid:parent});
  await send();assert.deepEqual(calls.map(c=>c.data.message),[push.presets.event]);
  for(const id of ['invalidOldCustom','newWithoutBody','newBlank','wrongOwner','extra'])
    assert.equal((await get('pushBroadcastResults/'+id)).state,'invalid');
});
test('historical accepted ledger is adopted once; interrupted FCM is uncertain, never automatically retried',async()=>{
  await seedParent(parent,'fixture');
  for(const [id,status] of [['accepted','accepted'],['interrupted','reserved']]){
    await queue(id,'알림');
    await db.doc('pushSent/'+parent+'/notices/'+hash('broadcast:'+id)).set({status,reservedAt:Timestamp.fromMillis(Date.now()-3600000)});
  }
  await send();await send();assert.equal(calls.length,0);
  assert.equal((await get('pushBroadcastResults/accepted')).accepted,1);
  assert.equal((await get('pushBroadcastResults/interrupted')).unknown,1);
});
test('definitive FCM rejection, ambiguous outcome and active reservations have distinct totals',async()=>{
  await seedParent(parent,'fixture');
  await queue('reject','안내');
  services.fcm.send=async p=>{calls.push(p);throw Object.assign(Error(),{code:'messaging/mismatched-credential'});};
  await send();assert.equal((await get('pushBroadcastResults/reject')).failed,1);
  await queue('network','안내');services.fcm.send=async p=>{calls.push(p);throw Error('timeout');};
  await send();assert.equal((await get('pushBroadcastResults/network')).unknown,1);
  await queue('inflight','안내');
  const ref=db.doc('pushSent/'+parent+'/notices/'+hash('broadcast:inflight'));
  await ref.set({status:'reserved',reservedAt:adminStamp()});
  await send();assert.equal((await get('pushBroadcastResults/inflight')).state,'processing');
  await ref.update({reservedAt:Timestamp.fromMillis(Date.now()-3600000)});await send();await send();
  assert.equal((await get('pushBroadcastResults/inflight')).unknown,1);assert.equal(calls.length,2);
});
test('test runner pins a single registered UID/device/token and the production poller cannot consume either test request',async()=>{
  await seedParent(parent,'pin');await seedParent('other','other-phone');
  await db.doc('pushDevices/'+parent+'/devices/newest').set({token:'different-device',updatedAt:adminStamp()});
  const d={...request('테스트 첫 줄\n🥋'),testUid:parent};
  await write(owner,'pushBroadcastTests/test1',d);await write(owner,'pushBroadcastTests/test2',{...d,preset:'schedule',message:'일정 변경\n17시'});
  await send();assert.equal(calls.length,0);
  const pin={uid:parent,deviceId:'phone',tokenSha256:hash('pin')}, run=(id,pins)=>runTestBroadcast(services,owner,id,pins);
  for(const bad of [[],[{}],[{...pin,uid:'other'}],[pin,pin],[{...pin,deviceId:'newest'}],[{...pin,tokenSha256:hash('wrong')}]])
    await assert.rejects(run('test1',bad));
  await assert.rejects(run('test1',[pin].map(p=>({...p,deviceId:'unknown'}))));
  assert.equal(calls.length,0);await assert.rejects(runTestBroadcast(services,'director','test1',[pin]));
  await Promise.all([run('test1',[pin]),run('test2',[pin])]);await run('test1',[pin]);await send();
  assert.deepEqual(calls.map(c=>[c.token,c.data.message]).sort(),[['pin','일정 변경\n17시'],['pin','테스트 첫 줄\n🥋']].sort());
  assert.equal((await db.collection('pushBroadcastResults').get()).size,0);
  await db.doc('guardians/'+parent).update({status:'revoked'});
  await assert.rejects(run('test1',[pin]));assert.equal(calls.length,2);
});

test('school announcements restrict publishing and read receipts to authorized accounts', async () => {
  const path = 'schoolNotices/announcement';
  const receipt = 'schoolNoticeReads/' + parent + '/items/announcement';
  const editor = doc(client(owner), path);
  const notice = {ownerUid:owner,title:'School notice',body:'Class schedule',pinUntil:'',
    createdAt:serverTimestamp(),updatedAt:serverTimestamp()};
  await seedParent(parent);
  await seedParent('invited', null, {sponsor:parent});
  await seedParent('pending', null, {status:'pending'});
  await assertSucceeds(setDoc(editor, notice));
  await assertFails(write(parent, 'schoolNotices/unauthorized', notice));
  for (const uid of [parent, 'invited']) await assertSucceeds(getDoc(doc(client(uid), path)));
  for (const uid of [null, 'pending']) await assertFails(getDoc(doc(client(uid), path)));
  const version = (await getDoc(editor)).data().updatedAt;
  await assertFails(write('invited', receipt, {version,readAt:serverTimestamp()}));
  await assertSucceeds(write(parent, receipt, {version,readAt:serverTimestamp()}));
  await assertSucceeds(getDoc(doc(client(owner), receipt)));
  await assertSucceeds(updateDoc(editor, {body:'Updated schedule',updatedAt:serverTimestamp()}));
  await assertFails(write(parent, receipt, {version,readAt:serverTimestamp()}));
  await db.doc('guardians/' + parent).update({status:'pending'});
  for (const uid of [parent, 'invited']) await assertFails(getDoc(doc(client(uid), path)));
  await assertSucceeds(deleteDoc(editor));
});

