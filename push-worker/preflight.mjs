import {initializeApp,applicationDefault,deleteApp} from 'firebase-admin/app';
import {getFirestore,FieldValue} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {readFile} from 'node:fs/promises';
import {readConfig} from './broadcast.mjs';

const file=process.env.GOOGLE_APPLICATION_CREDENTIALS, uid=process.env.ERUDA_OWNER_UID;
if (!file || !uid) throw Error('Set GOOGLE_APPLICATION_CREDENTIALS and ERUDA_OWNER_UID locally.');
const creds=JSON.parse(await readFile(file,'utf8'));
if (creds.project_id!=='eruda-report' || creds.type!=='service_account') throw Error('Wrong project or credential type.');
const app=initializeApp({credential:applicationDefault(),projectId:'eruda-report'});
try {
  const user=await getAuth(app).getUser(uid);
  if (user.disabled || user.email?.toLowerCase() !== 'ko610616@gmail.com') throw Error('큰사범님 계정을 확인하세요.');
  const db=getFirestore(app), args=process.argv.slice(2);
  if (args[0]==='--configure-test' && args.length===2) {
    const key=args[1];
    if (!/^[A-Za-z0-9_-]{87}$/.test(key) || Buffer.from(key,'base64url')[0]!==4) throw Error('Firebase 프로젝트의 공개 VAPID 키가 필요합니다.');
    const ref=db.doc('pushConfig/web');
    await db.runTransaction(async tx=>{
      const previous=(await tx.get(ref)).data();
      if (previous && (previous.ownerUid!==uid || previous.vapidKey!==key)) throw Error('기존 소유자 또는 키 불일치');
      if (!previous) tx.create(ref,{ownerUid:uid,vapidKey:key,enabled:true,broadcastsEnabled:false,legacyBefore:FieldValue.serverTimestamp()});
    });
  } else if (args.length) throw Error('지원하지 않는 옵션');
  await readConfig(db,uid);
  for (const name of ['guardians','grants','staff','kids','reports','notices','pushBroadcasts','pushBroadcastResults']) {
    await db.collection(name).limit(1).select().get();
  }
  console.log('프로젝트·큰사범님 UID·발송기 읽기 확인 완료. FCM 호출 0건.');
} finally { await deleteApp(app); }
