import {initializeApp,applicationDefault} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {getAuth} from 'firebase-admin/auth';
import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createServer} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {recipients} from './logic.mjs';
import {sendReportOrStaff} from './report-delivery.mjs';
import {pollBroadcasts} from './broadcast.mjs';
import {pollReplies} from './reply-delivery.mjs';
const owner=process.env.ERUDA_OWNER_UID;
if(!owner||!process.env.GOOGLE_APPLICATION_CREDENTIALS||!process.env.ERUDA_PUSH_STATE_DIR)throw Error('Missing private configuration');
const dir=resolve(process.env.ERUDA_PUSH_STATE_DIR);
await mkdir(dir,{recursive:true});
// A loopback socket releases automatically when the process or PC stops.
const lock=createServer(socket=>socket.destroy());
await new Promise((ok,fail)=>{lock.once('error',fail);lock.listen(47634,'127.0.0.1',ok)});
const app=initializeApp({credential:applicationDefault(),projectId:'eruda-report'}),db=getFirestore(app),fcm=getMessaging(app),auth=getAuth(app);
const statePath=join(dir,'cursor.json'),replyStatePath=join(dir,'reply-cursor.json'),expiry=86400000;
let replyCursor;
try{replyCursor=JSON.parse(await readFile(replyStatePath,'utf8')).cursor;if(!Number.isFinite(replyCursor))throw Error('Invalid reply cursor')}
catch(e){if(e.code!=='ENOENT')throw e;replyCursor=Date.now()}
async function saveReplyCursor(){await writeFile(replyStatePath+'.tmp',JSON.stringify({cursor:replyCursor}),{mode:0o600});await rename(replyStatePath+'.tmp',replyStatePath)}
await saveReplyCursor();
let cursor;
try{cursor=JSON.parse(await readFile(statePath,'utf8')).cursor;if(!Number.isFinite(cursor))throw Error('Invalid cursor')}
catch(e){if(e.code!=='ENOENT')throw e;cursor=Date.now()}
async function saveCursor(){await writeFile(statePath+'.tmp',JSON.stringify({cursor}),{mode:0o600});await rename(statePath+'.tmp',statePath)}
await saveCursor();
const maps=snap=>new Map(snap.docs.map(d=>[d.id,d.data()]));
async function collect(now){
 const lower=new Date(Math.max(cursor-10000,now-expiry)).toISOString(),upper=new Date(now).toISOString();
 const query=async(kind,field,fields)=>{
   const snap=await db.collection(kind).where(field,'>',lower).where(field,'<=',upper).select(...fields).get();
   return snap.docs.map(d=>({kind,id:d.id,data:d.data()}));
 };
 return (await Promise.all([query('kids','updatedAt',['updatedAt','records']),query('reports','updatedAt',['updatedAt','records']),query('notices','createdAt',['createdAt','key','name']),query('guardians','createdAt',['createdAt'])])).flat();
}
async function dispatch(now){
 const events=await collect(now);if(!events.length)return;
 const [g,gr,s]=await Promise.all(['guardians','grants','staff'].map(c=>db.collection(c).get()));
 const targets=recipients(events,maps(g),gr.docs.map(d=>d.data()),maps(s),owner);
 for(const t of targets)await sendReportOrStaff({db,auth,fcm},t,now);
}
while(true){
  const now=Date.now();
  try{await dispatch(now);cursor=now;await saveCursor()}catch(e){console.error('Report/staff cycle failed:',e.code||e.message)}
  // Separate reply polling: never block existing report/staff/broadcast delivery.
  try{await pollReplies({db,auth,fcm},Math.max(replyCursor-10000,now-expiry),now);replyCursor=now;await saveReplyCursor()}catch(e){console.error('Reply cycle failed:',e.code||e.message)}
  try{await pollBroadcasts({db,auth,fcm},owner)}catch(e){console.error('Broadcast cycle failed:',e.code||e.message)}
  await sleep(60000);
}
