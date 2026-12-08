// 개별 답장 푸시: Firestore 에뮬레이터 + 모의 Auth/FCM. 실제 발송 없음.
import {after, before, beforeEach, test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {pollParentReplies} from '../reply-delivery.mjs';

const projectId='demo-eruda-reply', owner='owner-x';
let app, db, sent;
const now=()=>Date.now();
const services=()=>({db,
  auth:{getUser:async uid=>({uid,email:uid+'@guardian.example.com',disabled:false})},
  fcm:{send:async m=>{sent.push(m)}}});
async function parent(uid,extra={}){
  await db.doc('guardians/'+uid).set({status:'approved',sponsor:'',email:uid+'@guardian.example.com',...extra});
  await db.doc('grants/'+uid+'_kid-'+uid).set({uid,sid:'kid-'+uid,from:''});
  await db.doc('pushDevices/'+uid+'/devices/d').set({token:'tok-'+uid,updatedAt:Timestamp.now()});
}
const notice=(id,uid,reply={})=>db.doc('notices/'+id).set({key:uid,sid:'kid-'+uid,type:'결석',name:'가아이',
  reply:{text:'비밀 답장 본문',byUid:owner,byName:'큰사범님',createdAt:Timestamp.now(),...reply}});
const poll=(since=now()-3600000)=>pollParentReplies(services(),owner,since,now()+1000);

before(async()=>{app=initializeApp({projectId},'reply');db=getFirestore(app)});
after(()=>deleteApp(app));
beforeEach(async()=>{sent=[];await fetch(`http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${projectId}/databases/(default)/documents`,{method:'DELETE'})});

test('전환 시각이 없으면 아무것도 보내지 않음',async()=>{
  await parent('p1');await notice('n1','p1');
  for(const since of [0,NaN,now()+999999])assert.deepEqual(await pollParentReplies(services(),owner,since),{disabled:true});
  assert.equal(sent.length,0);
});
test('보낸 보호자에게만 한 번, 본문·이름 없이',async()=>{
  await parent('p1');await parent('p2');await notice('n1','p1');
  await poll();await poll();
  assert.equal(sent.length,1);assert.equal(sent[0].token,'tok-p1');
  assert.ok(!JSON.stringify(sent[0]).includes('비밀 답장'));assert.ok(!JSON.stringify(sent[0]).includes('가아이'));
});
test('차단 계정·남의 아이·무권한 작성자·옛 답장은 제외',async()=>{
  await parent('p1',{status:'revoked'});await notice('n1','p1');
  await parent('p2');await db.doc('grants/p2_kid-p2').delete();await notice('n2','p2');
  await parent('p3');await db.doc('staff/s1').set({approved:true,noticeWrite:false,name:'상담실장님'});
  await notice('n3','p3',{byUid:'s1',byName:'상담실장님'});
  await parent('p4');await notice('n4','p4',{createdAt:Timestamp.fromMillis(now()-7200000)});
  await poll();assert.equal(sent.length,0);
});
test('실장 답장은 발송',async()=>{
  await parent('p1');await db.doc('staff/s1').set({approved:true,noticeWrite:true,name:'상담실장님'});
  await notice('n1','p1',{byUid:'s1',byName:'상담실장님'});await poll();assert.equal(sent.length,1);
});
