import {createHash} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {shouldReserve} from './logic.mjs';

// Report read markers and reservations are keyed by parent UID and measurement month.
export async function reserve(db, uid, kind, ids) {
  const list = ids.slice(0,100);
  return db.runTransaction(async tx => {
    const refs = list.map(id => kind === 'parent' ? db.doc('pushSent/'+uid+'/months/'+id)
      : db.doc('pushSent/'+uid+'/notices/'+createHash('sha256').update(kind === 'signup' ? 'signup:'+id : id).digest('hex')));
    const readRefs = kind === 'parent' ? list.map(id=>db.doc('pushReads/'+uid+'/months/'+id)) : [];
    const sent = await tx.getAll(...refs), read = readRefs.length ? await tx.getAll(...readRefs) : [];
    const selected = [];
    for (let i=0; i<list.length; i++) if (shouldReserve(read[i]?.exists,sent[i].exists)) {
      tx.create(refs[i],{reservedAt:FieldValue.serverTimestamp(),status:'reserved'});
      selected.push({id:list[i],ref:refs[i]});
    }
    return selected;
  });
}
export async function stillUnread(db, uid, selected) {
  const docs = await db.getAll(...selected.map(x=>db.doc('pushReads/'+uid+'/months/'+x.id)));
  return docs.some(d=>!d.exists);
}

// Staff and parent notices are sent one alert per notice, with the writer's name and text.
function payloadFor(kind, id, notices) {
  const data = {kind};
  const n = kind === 'staff' && id ? notices.get(id) : null;
  if (n) {
    const clip = (v, max) => Array.from(String(v ?? '')).slice(0, max).join('');
    data.nid = clip(id, 64);
    data.name = clip(n.name, 40);
    data.type = clip(n.type, 20);
    data.date = clip(n.date, 10);
    data.memo = clip(n.memo, 400);
  }
  return {data, webpush:{headers:{TTL:'300',Urgency:'normal'}}};
}

export async function sendReportOrStaff({db,auth,fcm}, t, now, notices = new Map()) {
   let account;
   try{account=await auth.getUser(t.uid)}catch(e){if(e.code==='auth/user-not-found')return;throw e}
   if(account.disabled)return;
   const devices=await db.collection('pushDevices').doc(t.uid).collection('devices').orderBy('updatedAt','desc').limit(5).get();
   const device=devices.docs.find(d=>typeof d.data().token==='string'&&d.data().token&&now-(d.data().updatedAt?.toMillis()||0)<30*86400000);
   if(!device)return;
   // One account, one notification per measurement month, even across multiple devices.
   // Reserve before sending: ambiguous network errors are not retried (avoid duplicate alerts).
   const size=100;
   for(let offset=0;offset<t.ids.length;offset+=size){
     const reserved=await reserve(db,t.uid,t.kind,t.ids.slice(offset,offset+size));if(!reserved.length)continue;
     const groups=t.kind==='staff'?reserved.map(x=>[x]):[reserved];
     for(const group of groups){
       let status='skipped_read';
       try{
         if(t.kind!=='parent'||await stillUnread(db,t.uid,group)){
           await fcm.send({token:device.data().token,...payloadFor(t.kind,group[0].id,notices)});
           status='accepted';
         }
       }catch(e){
         status='failed_no_retry';console.error('Send failed:',e.code||'unknown');
         if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(e.code)){
           await db.runTransaction(async tx=>{const fresh=await tx.get(device.ref);if(fresh.exists&&fresh.data().token===device.data().token)tx.delete(device.ref)});
         }
       }
       const batch=db.batch();group.forEach(x=>batch.update(x.ref,{status,finishedAt:FieldValue.serverTimestamp()}));await batch.commit();
     }
   }
}
