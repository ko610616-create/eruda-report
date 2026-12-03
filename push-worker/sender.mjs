import {initializeApp,applicationDefault} from 'firebase-admin/app';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {getAuth} from 'firebase-admin/auth';
import {readFile,writeFile,rename,mkdir,open,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {recipients,shouldReserve,BROADCAST_MESSAGES} from './logic.mjs';
const owner=process.env.ERUDA_OWNER_UID;
if(!owner||!process.env.GOOGLE_APPLICATION_CREDENTIALS||!process.env.ERUDA_PUSH_STATE_DIR)throw Error('Missing private configuration');
const dir=resolve(process.env.ERUDA_PUSH_STATE_DIR);
await mkdir(dir,{recursive:true});
const lock=join(dir,'sender.lock'),handle=await open(lock,'wx');
async function stop(){await handle.close();await unlink(lock).catch(()=>{});process.exit(0)}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
const app=initializeApp({credential:applicationDefault(),projectId:'eruda-report'}),db=getFirestore(app),fcm=getMessaging(app),auth=getAuth(app);
const statePath=join(dir,'cursor.json'),expiry=86400000;
let cursor;
try{cursor=JSON.parse(await readFile(statePath,'utf8')).cursor;if(!Number.isFinite(cursor))throw Error('Invalid cursor')}
catch(e){if(e.code!=='ENOENT')throw e;cursor=Date.now()}
async function saveCursor(){await writeFile(statePath+'.tmp',JSON.stringify({cursor}),{mode:0o600});await rename(statePath+'.tmp',statePath)}
await saveCursor();
const maps=snap=>new Map(snap.docs.map(d=>[d.id,d.data()]));
async function collect(now){
 const lower=new Date(Math.max(cursor-10000,now-expiry)).toISOString(),upper=new Date(now).toISOString();
 const query=async(kind,field,fields,timestamp=false)=>{
   const snap=await db.collection(kind).where(field,'>',timestamp?new Date(lower):lower).where(field,'<=',timestamp?new Date(upper):upper).select(...fields).get();
   return snap.docs.map(d=>({kind,id:d.id,data:d.data()}));
 };
 return (await Promise.all([query('kids','updatedAt',['updatedAt','records']),query('reports','updatedAt',['updatedAt','records']),query('notices','createdAt',['createdAt','key','name']),query('guardians','createdAt',['createdAt']),query('pushBroadcasts','createdAt',['ownerUid','preset'],true)])).flat();
}
async function reserve(uid,kind,ids){
 const list=ids.slice(0,100);
 return db.runTransaction(async tx=>{
   const refs=list.map(id=>kind==='parent'?db.doc('pushSent/'+uid+'/months/'+id):db.doc('pushSent/'+uid+'/notices/'+createHash('sha256').update(kind==='signup'?'signup:'+id:kind==='broadcast'?'broadcast:'+id:id).digest('hex')));
   const readRefs=kind==='parent'?list.map(id=>db.doc('pushReads/'+uid+'/months/'+id)):[];
   const sent=await tx.getAll(...refs),read=readRefs.length?await tx.getAll(...readRefs):[];
   const selected=[];
   for(let i=0;i<list.length;i++)if(shouldReserve(read[i]?.exists,sent[i].exists)){
     tx.create(refs[i],{reservedAt:FieldValue.serverTimestamp(),status:'reserved'});selected.push({id:list[i],ref:refs[i]})
   }
   return selected;
 });
}
async function stillUnread(uid,selected){
 const docs=await db.getAll(...selected.map(x=>db.doc('pushReads/'+uid+'/months/'+x.id)));
 return selected.some((x,i)=>!docs[i].exists);
}
async function dispatch(now){
 const events=await collect(now);if(!events.length)return;
 const [g,gr,s]=await Promise.all(['guardians','grants','staff'].map(c=>db.collection(c).get()));
 const targets=recipients(events,maps(g),gr.docs.map(d=>d.data()),maps(s),owner);
 const broadcasts=new Map(events.filter(e=>e.kind==='pushBroadcasts').map(e=>[e.id,e.data.preset]));
 for(const t of targets){
   let account;
   try{account=await auth.getUser(t.uid)}catch(e){if(e.code==='auth/user-not-found')continue;throw e}
   if(account.disabled)continue;
   const devices=await db.collection('pushDevices').doc(t.uid).collection('devices').orderBy('updatedAt','desc').limit(5).get();
   const device=devices.docs.find(d=>typeof d.data().token==='string'&&d.data().token&&now-(d.data().updatedAt?.toMillis()||0)<30*expiry);
   if(!device)continue;
   // One account, one notification per measurement month, even across multiple devices.
   // Reserve before sending: ambiguous network errors are not retried (avoid duplicate alerts).
   const size=t.kind==='broadcast'?1:100;
   for(let offset=0;offset<t.ids.length;offset+=size){
     const reserved=await reserve(t.uid,t.kind,t.ids.slice(offset,offset+size));if(!reserved.length)continue;
     let status='skipped_read';
     try{
       if(t.kind!=='parent'||await stillUnread(t.uid,reserved)){
         const preset=t.kind==='broadcast'?broadcasts.get(reserved[0].id):null;
         if(t.kind==='broadcast'&&!Object.hasOwn(BROADCAST_MESSAGES,preset))throw Error('Invalid broadcast preset');
         await fcm.send({token:device.data().token,data:{kind:t.kind,...(preset?{preset,eventId:reserved[0].id}:{})},webpush:{headers:{TTL:'300',Urgency:'normal'}}});
         status='accepted';
       }
     }catch(e){
       status='failed_no_retry';console.error('Send failed:',e.code||'unknown');
       if(['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(e.code)){
         await db.runTransaction(async tx=>{const fresh=await tx.get(device.ref);if(fresh.exists&&fresh.data().token===device.data().token)tx.delete(device.ref)});
       }
     }
     const batch=db.batch();reserved.forEach(x=>batch.update(x.ref,{status,finishedAt:FieldValue.serverTimestamp()}));await batch.commit();
   }
 }
}
while(true){const now=Date.now();try{await dispatch(now);cursor=now;await saveCursor()}catch(e){console.error('Dispatch cycle failed:',e.code||'unknown')}await sleep(60000)}
