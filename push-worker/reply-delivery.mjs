import {FieldValue,Timestamp} from 'firebase-admin/firestore';
import {createHash} from 'node:crypto';

export async function pollReplies({db,auth,fcm},lowerMs,now){
  const snap=await db.collection('noticeReplies').where('createdAt','>',Timestamp.fromMillis(lowerMs)).where('createdAt','<=',Timestamp.fromMillis(now)).get();
  for(const doc of snap.docs){
    const reply=doc.data();if(reply.readAt||!reply.parentKey||typeof reply.parentKey!=='string')continue;
    const original=await db.doc('notices/'+reply.noticeId).get();
    if(!original.exists||original.data().key!==reply.parentKey||original.data().name!==reply.childName||original.data().date!==reply.noticeDate)continue;
    let account;
    try{
      // Modern account keys are UIDs; legacy keys are synthetic email prefixes.
      if(original.data().sid)account=await auth.getUser(reply.parentKey);
      else if(/^[a-f0-9]{40}$/.test(reply.parentKey))account=await auth.getUserByEmail(reply.parentKey+'@parent.example.com');
      else account=await auth.getUser(reply.parentKey);
    }catch(e){if(e.code==='auth/user-not-found')continue;throw e}
    if(account.disabled)continue;
    const guardian=await db.doc('guardians/'+account.uid).get(),g=guardian.data();
    if(g&&['held','revoked','rejected'].includes(g.status))continue;
    if(account.uid===reply.parentKey){
      if(g?.status!=='approved')continue;
      if(g.sponsor&&(await db.doc('guardians/'+g.sponsor).get()).data()?.status!=='approved')continue;
    }else if(account.email!==reply.parentKey+'@parent.example.com')continue;
    const devices=await db.collection('pushDevices').doc(account.uid).collection('devices').orderBy('updatedAt','desc').limit(5).get();
    const device=devices.docs.find(d=>typeof d.data().token==='string'&&d.data().token&&now-(d.data().updatedAt?.toMillis()||0)<30*86400000);
    if(!device)continue;
    const ref=db.doc('pushSent/'+account.uid+'/notices/'+createHash('sha256').update('reply:'+doc.id).digest('hex'));
    const reserved=await db.runTransaction(async tx=>{
      const [fresh,prior]=await tx.getAll(doc.ref,ref);
      if(!fresh.exists||fresh.data().readAt||prior.exists)return false;
      tx.create(ref,{status:'reserved',reservedAt:FieldValue.serverTimestamp()});return true;
    });
    if(!reserved)continue;
    let status='failed_no_retry';
    try{
      await fcm.send({token:device.data().token,data:{kind:'reply',eventId:doc.id},webpush:{headers:{TTL:'300',Urgency:'normal'}}});
      status='accepted';
    }catch(e){console.error('Reply push failed:',e.code||'unknown')}
    await ref.update({status,finishedAt:FieldValue.serverTimestamp()});
  }
}
