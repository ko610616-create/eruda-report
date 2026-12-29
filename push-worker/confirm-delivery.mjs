// 지도진 확인 자동 답장 푸시. 큰사범님·상담실장님·김도경 사범님이 확인하면 사람마다 한 번씩 보낸다.
// checkedBy에는 시각이 없으므로 실시간 구독으로 변경분만 읽고(무료 읽기 한도 보호), pushSent 기록으로 중복을 막는다.
import {readFile,writeFile} from 'node:fs/promises';
import {approvedRecipient} from './reply-delivery.mjs';
const DAY=86400000,WINDOW=7*DAY;
const TYPES=['결석','지각','조퇴','시간 변경','차량 변동','기타'];
export function confirmWho(uid,owner,staff){
  if(uid===owner)return 'owner';
  if(staff?.approved!==true)return null;
  const name=String(staff.name||'').trim();
  if(['김경옥','원장님','원장','실장님','상담실장','상담실장님'].includes(name))return 'counsel';
  return ['김도경','김도경 사범님'].includes(name)?'kim':null;
}
export function eligibleNotice(id,n,since,now){
  const t=Date.parse(n?.createdAt);
  return /^[A-Za-z0-9_-]{1,128}$/.test(id)&&typeof n?.key==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(n.key)
    &&typeof n.sid==='string'&&!!n.sid&&!n.sid.includes('/')&&TYPES.includes(n.type)
    &&!String(n.name||'').startsWith('[테스트]')&&Number.isFinite(t)&&t>=since&&t>=now-WINDOW&&t<=now+60000;
}
// 기존 앱에서도 안전하게 '새 답장' 안내가 뜨도록 kind는 parent-reply를 쓴다. 이름·본문은 넣지 않는다.
export function confirmPayload(token,uid,id,who){
  return {token,data:{kind:'parent-reply',recipientUid:uid,eventId:id,confirm:who},webpush:{headers:{TTL:'86400',Urgency:'normal'}}};
}
// 처음 켠 시각. 그 전에 접수된 알림에는 보내지 않는다.
export async function confirmCutover(path,now=Date.now()){
  try{const v=JSON.parse(await readFile(path,'utf8')).since;if(!Number.isFinite(v)||v<=0)throw Error('Invalid confirm cutover');return v}
  catch(e){if(e.code!=='ENOENT')throw e}
  await writeFile(path,JSON.stringify({since:now}),{mode:0o600});return now;
}
const checkers=n=>Object.entries(n?.checkedBy||{}).filter(([uid,v])=>uid&&!uid.includes('/')&&typeof v==='string'&&v.trim()).map(([uid])=>uid);
export async function sendConfirmations({db,auth,fcm},id,n,owner,since,now=Date.now()){
  if(!eligibleNotice(id,n,since,now))return 0;
  let accepted=0;
  for(const actor of checkers(n)){
    if(actor===n.key)continue;
    // 여러 날 알림은 날짜별 문서지만 접수 시각이 같으므로 한 번만 울린다.
    const ref=db.doc('pushSent/'+n.key+'/confirmNotices/'+Date.parse(n.createdAt)+'_'+n.sid+'_'+actor);
    if((await ref.get()).exists)continue;
    const who=confirmWho(actor,owner,actor===owner?null:(await db.doc('staff/'+actor).get()).data());
    if(!who||!await approvedRecipient({db,auth},n))continue;
    const devices=await db.collection('pushDevices').doc(n.key).collection('devices').orderBy('updatedAt','desc').limit(5).get();
    const device=devices.docs.map(d=>d.data()).find(d=>typeof d.token==='string'&&d.token&&now-(d.updatedAt?.toMillis?.()||0)<30*DAY);
    // 예약 직전에 원본이 삭제되거나 확인이 취소되지 않았는지 다시 본다.
    const reserved=await db.runTransaction(async tx=>{
      const [old,snap]=await tx.getAll(ref,db.doc('notices/'+id)),d=snap.data();
      if(old.exists||!d||d.key!==n.key||d.sid!==n.sid||!checkers(d).includes(actor))return false;
      tx.create(ref,{reservedAt:new Date(now),status:device?'reserved':'no_device'});return true;
    });
    if(!reserved||!device)continue;
    let status='accepted';
    try{await fcm.send(confirmPayload(device.token,n.key,id,who));accepted++}
    catch(e){status='failed_no_retry';console.error('Confirm send failed:',e.code||'unknown')}
    await ref.update({status,finishedAt:new Date()});
  }
  return accepted;
}
export function watchConfirmations(services,owner,since){
  const pending=new Map();let stop=null;
  const start=()=>{
    const from=new Date(Math.max(since,Date.now()-WINDOW)).toISOString();
    stop=services.db.collection('notices').where('createdAt','>=',from).onSnapshot(snap=>{
      for(const c of snap.docChanges()){
        if(c.type==='removed')pending.delete(c.doc.id);
        else if(checkers(c.doc.data()).length)pending.set(c.doc.id,c.doc.data());
      }
    },e=>{console.error('Confirm listener failed:',e.code||e.message);stop=null});
  };
  start();
  return {
    async flush(){
      if(!stop)start();
      let accepted=0;
      for(const [id,n] of [...pending]){
        accepted+=await sendConfirmations(services,id,n,owner,since); // 오류면 남겨 두고 다음 주기에 다시 시도
        if(pending.get(id)===n)pending.delete(id);
      }
      return accepted;
    },
    close(){stop?.();stop=null}
  };
}
