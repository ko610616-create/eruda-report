// Candidate for integration into the existing authenticated PC sender.
// No startup side effects; call pollParentReplies from the existing loop only after
// live rules, recipient tests and service worker deployment are verified.
export function eligibleReply(id,n,owner,enabledSince,now){
  const r=n?.reply,t=r?.createdAt?.toMillis?.();
  return typeof id==='string'&&!!id&&!id.includes('/')
    && !!n&&typeof n.key==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(n.key)
    && typeof n.sid==='string'&&!!n.sid&&!n.sid.includes('/')
    && ['결석','지각','조퇴','시간 변경','차량 변동','기타'].includes(n.type)
    && !String(n.name||'').startsWith('[테스트]')
    && typeof r?.text==='string'&&!!r.text.trim()&&r.text.length<=500
    && typeof r.byUid==='string'&&!!r.byUid&&!r.byUid.includes('/')
    && r.byUid!==n.key
    && (r.byUid===owner?r.byName==='큰사범님':r.byName==='상담실장님')
    && Number.isFinite(t)&&t>=enabledSince&&t>=now-86400000&&t<=now;
}
export function validGuardian(g,account,grant,uid,sid,sponsor,sponsorGrant){
  if(!g||g.status!=='approved'||!account||account.disabled||account.uid!==uid
     ||g.email!==account.email||!grant||grant.uid!==uid||grant.sid!==sid)return false;
  if(g.sponsor==='')return grant.from==='';
  return !!g.sponsor&&grant.from===g.sponsor&&sponsor?.status==='approved'
    && sponsor.sponsor===''&&sponsorGrant?.uid===g.sponsor
    && sponsorGrant?.sid===sid&&sponsorGrant?.from==='';
}
export function validWriter(staff){
  return staff?.approved===true&&staff.noticeWrite===true
    && ['김경옥','원장님','원장','실장님','상담실장','상담실장님'].includes(staff.name);
}
export function replyPayload(token,uid,id){
  return {token,data:{kind:'parent-reply',recipientUid:uid,eventId:id},webpush:{headers:{TTL:'300',Urgency:'normal'}}};
}
const value=s=>s?.exists?s.data():null;
export async function approvedRecipient({db,auth},n){
  const uid=n.key,sid=n.sid;
  let account;try{account=await auth.getUser(uid)}catch(e){if(e.code==='auth/user-not-found')return false;throw e}
  const [gSnap,grantSnap]=await db.getAll(db.doc('guardians/'+uid),db.doc('grants/'+uid+'_'+sid));
  const g=value(gSnap),grant=value(grantSnap);
  let sponsor,sponsorGrant;
  if(typeof g?.sponsor==='string'&&g.sponsor&&!g.sponsor.includes('/')){
    const [a,b]=await db.getAll(db.doc('guardians/'+g.sponsor),db.doc('grants/'+g.sponsor+'_'+sid));
    sponsor=value(a);sponsorGrant=value(b);
  }
  return validGuardian(g,account,grant,uid,sid,sponsor,sponsorGrant);
}
async function approvedWriter(db,n,owner){
  if(n.reply.byUid===owner)return n.reply.byName==='큰사범님';
  return validWriter(value(await db.doc('staff/'+n.reply.byUid).get()));
}
export async function pollParentReplies({db,auth,fcm},owner,enabledSince,now=Date.now()){
  // A missing/invalid explicit cutover setting disables sending. Never backfill old notices.
  if(!owner||!Number.isFinite(enabledSince)||enabledSince<=0||enabledSince>now)return {disabled:true};
  const lower=new Date(Math.max(enabledSince,now-86400000)),upper=new Date(now);
  const q=db.collection('notices').where('reply.createdAt','>=',lower).where('reply.createdAt','<=',upper).orderBy('reply.createdAt').limit(100);
  let after=null,accepted=0,failed=0,skipped=0;
  for(let page=0;page<20;page++){
    const snap=await (after?q.startAfter(after):q).get();if(!snap.size)break;
    for(const row of snap.docs){
      const n=row.data(),id=row.id;
      if(!eligibleReply(id,n,owner,enabledSince,now)){skipped++;continue}
      const uid=n.key,ref=db.doc('pushSent/'+uid+'/replyNotices/'+id);
      if((await ref.get()).exists){skipped++;continue}
      if(!await approvedWriter(db,n,owner)||!await approvedRecipient({db,auth},n)){skipped++;continue}
      const devices=await db.collection('pushDevices').doc(uid).collection('devices').orderBy('updatedAt','desc').limit(5).get();
      const device=devices.docs.find(d=>{const a=d.data(),t=a.updatedAt?.toMillis?.();return typeof a.token==='string'&&!!a.token&&Number.isFinite(t)&&t<=now&&now-t<30*86400000});
      if(!device){skipped++;continue}
      // Verify the source and recipient again immediately before reserving and sending.
      const fresh=value(await row.ref.get());
      if(!eligibleReply(id,fresh,owner,enabledSince,now)||fresh.key!==uid||fresh.sid!==n.sid
         ||fresh.reply.byUid!==n.reply.byUid||fresh.reply.createdAt.toMillis()!==n.reply.createdAt.toMillis()
         ||!await approvedWriter(db,fresh,owner)||!await approvedRecipient({db,auth},fresh)){skipped++;continue}
      const current=value(await device.ref.get());
      if(!current||current.token!==device.data().token){skipped++;continue}
      const reserved=await db.runTransaction(async tx=>{
        const [old,notice]=await tx.getAll(ref,row.ref),d=value(notice);
        if(old.exists||!eligibleReply(id,d,owner,enabledSince,now)||d.key!==uid||d.sid!==n.sid
           ||d.reply.byUid!==n.reply.byUid||d.reply.createdAt.toMillis()!==n.reply.createdAt.toMillis())return false;
        tx.create(ref,{reservedAt:new Date(now),status:'reserved'});return true;
      });
      if(!reserved){skipped++;continue}
      let status='skipped_revoked';
      try{
        if(await approvedRecipient({db,auth},fresh)&&await approvedWriter(db,fresh,owner)){
          const latest=value(await device.ref.get());
          if(latest?.token===current.token){
            // A parent or authorized staff member may delete the notice after reservation.
            // Recheck immediately before FCM; an already-in-flight send cannot be recalled.
            const finalNotice=value(await row.ref.get());
            if(eligibleReply(id,finalNotice,owner,enabledSince,now)&&finalNotice.key===uid
                &&finalNotice.sid===fresh.sid&&finalNotice.reply.byUid===fresh.reply.byUid
                &&finalNotice.reply.createdAt.toMillis()===fresh.reply.createdAt.toMillis()
                &&finalNotice.reply.text===fresh.reply.text&&finalNotice.reply.byName===fresh.reply.byName){
              await fcm.send(replyPayload(current.token,uid,id));status='accepted';accepted++;
            }else{status='skipped_notice_deleted_or_changed';skipped++}
          }else status='skipped_device_changed';
        }
      }catch(e){status='failed_no_retry';failed++} // ambiguous delivery must not retry
      await ref.update({status,finishedAt:new Date()});
    }
    after=snap.docs.at(-1);if(snap.size<100)break;
  }
  return {accepted,failed,skipped};
}
