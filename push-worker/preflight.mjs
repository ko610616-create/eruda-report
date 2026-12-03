import {initializeApp,applicationDefault,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {readFile} from 'node:fs/promises';
const file=process.env.GOOGLE_APPLICATION_CREDENTIALS,uid=process.env.ERUDA_OWNER_UID;
if(!file||!uid)throw Error('Set GOOGLE_APPLICATION_CREDENTIALS and ERUDA_OWNER_UID locally.');
const creds=JSON.parse(await readFile(file,'utf8'));
if(creds.project_id!=='eruda-report'||creds.type!=='service_account')throw Error('Wrong project or credential type.');
const app=initializeApp({credential:applicationDefault(),projectId:'eruda-report'});
try{
 const user=await getAuth(app).getUser(uid);
 if(user.disabled||!user.email||/@(parent|guardian)\.example\.com$/.test(user.email))throw Error('Owner UID is not an enabled admin candidate.');
 const db=getFirestore(app);
 for(const name of ['guardians','grants','staff','kids','reports','notices','pushBroadcasts']){
   await db.collection(name).limit(1).select().get();
   console.log(name+': readable');
 }
 console.log('Credentials and basic reads OK. No documents changed, no notifications sent. Verify owner identity, FCM HTTP v1, and client security rules separately.');
}finally{await deleteApp(app)}
