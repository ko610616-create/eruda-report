import {initializeApp, applicationDefault, deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {getMessaging} from 'firebase-admin/messaging';
import {readFile} from 'node:fs/promises';
import {runTestBroadcast} from './broadcast.mjs';

const file = process.env.ERUDA_PUSH_TEST_ALLOWLIST;
if (!file || !process.env.GOOGLE_APPLICATION_CREDENTIALS || !process.env.ERUDA_OWNER_UID || process.argv.length !== 3)
  throw Error('PC 전용 허용 목록, 서비스 계정, 큰사범님 UID와 테스트 요청 ID 한 개가 필요합니다.');
const pins = JSON.parse(await readFile(file,'utf8'));
if (!Array.isArray(pins) || !pins.length) throw Error('테스트 허용 목록이 비어 있습니다.');
const app = initializeApp({credential:applicationDefault(),projectId:'eruda-report'});
try {
  const result = await runTestBroadcast({db:getFirestore(app),auth:getAuth(app),fcm:getMessaging(app)},
    process.env.ERUDA_OWNER_UID, process.argv[2], pins);
  console.log(JSON.stringify({state:result.state, title:result.title, message:result.message, accepted:result.accepted,
    failed:result.failed, skipped:result.skipped, unknown:result.unknown, device:'기기 수신 미확인'}));
} finally { await deleteApp(app); }
