import {createHash} from 'node:crypto';
import {FieldPath, FieldValue, Timestamp} from 'firebase-admin/firestore';
import push from './notification.js';

const day = 86400000;
const pageSize = 250;
const reservedTimeout = 10 * 60000;
const stamp = () => FieldValue.serverTimestamp();
const millis = t => typeof t?.toMillis === 'function' ? t.toMillis() : NaN;
const hash = text => createHash('sha256').update(text).digest('hex');
const validId = id => typeof id === 'string' && /^[^/]{1,128}$/u.test(id) && id !== '.' && id !== '..';
const legacy = g => !g.sponsor && /^[^/@]+@parent\.example\.com$/.test(g.email || '');
const dataMap = snap => new Map(snap.docs.map(doc => [doc.id, doc.data()]));

export async function readConfig(db, expectedOwner) {
  const config = (await db.doc('pushConfig/web').get()).data();
  if (!validId(expectedOwner) || config?.ownerUid !== expectedOwner || config.enabled !== true ||
      !Number.isFinite(millis(config.legacyBefore))) throw Error('큰사범님 UID 또는 푸시 활성 설정을 확인하세요.');
  return config;
}

export function requestNotice(snap, config, test = false) {
  const d = snap.data();
  const keys = ['ownerUid', 'preset', 'message', 'createdAt', ...(test ? ['testUid'] : [])];
  if (!d || Object.keys(d).some(k => !keys.includes(k)) || d.ownerUid !== config.ownerUid ||
      !Number.isFinite(millis(d.createdAt)) || (test && !validId(d.testUid))) return null;
  // The immutable Firestore create time, not a backdated client field, determines compatibility.
  const before = millis(config.legacyBefore);
  const historic = !test && millis(snap.createTime) < before && millis(d.createdAt) < before;
  return push.broadcast(d, historic);
}

function isParent(g, own, guardians, primary) {
  if (g?.status !== 'approved') return false;
  if (g.sponsor && guardians.get(g.sponsor)?.status !== 'approved') return false;
  if (!own.length) return legacy(g);
  return own.some(({sid, from}) => {
    if (!validId(sid)) return false;
    if (!from) return true;
    const sponsor = guardians.get(from);
    return sponsor?.status === 'approved' && !sponsor.sponsor && primary(from, sid);
  });
}

async function audience(db) {
  const [people, links] = await Promise.all([db.collection('guardians').get(), db.collection('grants').get()]);
  const guardians = dataMap(people), grants = dataMap(links), byUid = new Map();
  for (const g of grants.values()) {
    if (!byUid.has(g.uid)) byUid.set(g.uid, []);
    byUid.get(g.uid).push(g);
  }
  const primary = (uid, sid) => {
    const g = grants.get(uid + '_' + sid);
    return g?.uid === uid && g.sid === sid && !g.from;
  };
  return [...guardians.keys()].filter(uid => isParent(guardians.get(uid), byUid.get(uid) || [], guardians, primary));
}

async function eligibleNow(db, uid) {
  const [guardian, links] = await Promise.all([db.doc('guardians/' + uid).get(),
    db.collection('grants').where('uid', '==', uid).get()]);
  const g = guardian.data(), own = links.docs.map(d => d.data());
  if (g?.status !== 'approved') return false;
  const refs = new Set();
  if (validId(g.sponsor)) refs.add('guardians/' + g.sponsor);
  for (const grant of own) if (validId(grant.from) && validId(grant.sid)) {
    refs.add('guardians/' + grant.from);
    refs.add('grants/' + grant.from + '_' + grant.sid);
  }
  const docs = refs.size ? await db.getAll(...[...refs].map(p => db.doc(p))) : [];
  const values = new Map(docs.map(d => [d.ref.path, d.data()]));
  const sponsors = new Map(docs.filter(d => d.ref.parent.id === 'guardians').map(d => [d.id, d.data()]));
  return isParent(g, own, sponsors, (from, sid) => {
    const link = values.get('grants/' + from + '_' + sid);
    return link?.uid === from && link.sid === sid && !link.from;
  });
}

function freshToken(d, now) {
  const age = now - millis(d?.updatedAt);
  return typeof d?.token === 'string' && d.token.trim() && age >= -60000 && age < 30 * day;
}

export function testPin(entries, uid) {
  if (!Array.isArray(entries) || !entries.length || !validId(uid)) throw Error('테스트 허용 목록 또는 UID가 비어 있습니다.');
  const matches = entries.filter(p => p?.uid === uid);
  if (matches.length !== 1 || !validId(matches[0].deviceId) || !/^[0-9a-f]{64}$/.test(matches[0].tokenSha256))
    throw Error('테스트 UID와 기기 하나를 정확히 지정하세요.');
  return Object.freeze({...matches[0]});
}

async function checkPinnedDevice(db, uid, pin, now) {
  if (!pin || pin.uid !== uid || !validId(pin.deviceId)) throw Error('테스트 대상 불일치');
  const snap = await db.doc('pushDevices/' + uid + '/devices/' + pin.deviceId).get();
  const device = snap.data();
  if (!freshToken(device, now) || hash(device.token) !== pin.tokenSha256) throw Error('테스트 기기 토큰 불일치 또는 만료');
  return snap;
}

async function activeUser(auth, uid) {
  try { return !(await auth.getUser(uid)).disabled; }
  catch (e) { if (e.code === 'auth/user-not-found') return false; throw e; }
}

async function plan(db, snap, config, test) {
  const result = db.doc((test ? 'pushBroadcastTestResults/' : 'pushBroadcastResults/') + snap.id);
  if ((await result.get()).exists) return result;
  const notice = requestNotice(snap, config, test);
  const uids = !notice ? [] : test ? [snap.get('testUid')] : await audience(db);
  const pages = Math.ceil(uids.length / pageSize);
  await db.runTransaction(async tx => {
    if ((await tx.get(result)).exists) return;
    tx.create(result, {ownerUid:config.ownerUid, requestedAt:snap.get('createdAt'), startedAt:stamp(),
      title:notice?.title || '', message:notice?.body || '', target:uids.length, pages,
      accepted:0, failed:0, skipped:0, noToken:0, unknown:0,
      state:!notice ? 'invalid' : uids.length ? 'processing' : 'done', finishedAt:uids.length ? null : stamp()});
    for (let i = 0; i < pages; i++) tx.create(result.collection('audience').doc(String(i)),
      {uids:uids.slice(i * pageSize, (i + 1) * pageSize)});
  });
  return result;
}

const terminal = new Set(['accepted', 'failed', 'skipped', 'unknown']);
// Always move the ledger and its total together. Never perform I/O with FCM inside a transaction.
function settle(tx, receipt, result, summary, id, status, reason) {
  tx.set(receipt, {broadcastId:id, status, reason, finishedAt:stamp(), counted:true}, {merge:true});
  const done = summary.accepted + summary.failed + summary.skipped + summary.unknown + 1 === summary.target;
  const patch = {[status]:FieldValue.increment(1)};
  if (reason === 'no_token') patch.noToken = FieldValue.increment(1);
  if (done) Object.assign(patch, {state:'done', finishedAt:stamp()});
  tx.update(result, patch);
}

async function claim(db, receipt, result, skip, now) {
  return db.runTransaction(async tx => {
    const [r, h] = await tx.getAll(receipt, result), old = r.data();
    if (old?.counted) return false;
    if (r.exists) {
      // The old worker already reserved this account/request, possibly before this release.
      if (old.status === 'reserved' && now - millis(old.reservedAt) < reservedTimeout) return false;
      const status = terminal.has(old.status) ? old.status : old.status === 'failed_no_retry' ? 'failed' : 'unknown';
      settle(tx, receipt, result, h.data(), result.id, status, 'previous_attempt');
      return false;
    }
    if (skip) {
      settle(tx, receipt, result, h.data(), result.id, 'skipped', skip);
      return false;
    }
    tx.create(receipt, {broadcastId:result.id, status:'reserved', reservedAt:stamp()});
    return true;
  });
}

async function finish(db, receipt, result, status, reason) {
  await db.runTransaction(async tx => {
    const [r, h] = await tx.getAll(receipt, result);
    if (r.get('status') === 'reserved' && !r.get('counted')) settle(tx, receipt, result, h.data(), result.id, status, reason);
  });
}

async function deliver({db, auth, fcm}, snap, result, summary, uid, pin, test) {
  const receipt = test ? result.collection('receipts').doc(uid)
    : db.doc('pushSent/' + uid + '/notices/' + hash('broadcast:' + snap.id));
  const prior = await receipt.get();
  if (prior.exists) { if (!prior.get('counted')) await claim(db, receipt, result, null, Date.now()); return; }

  let device, skip = '';
  if (!await eligibleNow(db, uid) || !await activeUser(auth, uid)) skip = 'inactive';
  else if (test) device = await checkPinnedDevice(db, uid, pin, Date.now());
  else {
    const devices = await db.collection('pushDevices').doc(uid).collection('devices').orderBy('updatedAt','desc').limit(5).get();
    device = devices.docs.find(d => freshToken(d.data(), Date.now()));
    if (!device) skip = 'no_token';
  }
  if (!await claim(db, receipt, result, skip, Date.now())) return;
  const data = {kind:'broadcast', eventId:(test ? 'test-' : '') + snap.id, preset:snap.get('preset'),
    title:summary.title, message:summary.message, recipientUid:uid};
  let status = 'accepted', reason = '';
  try {
    await fcm.send({token:device.get('token'), data, webpush:{headers:{TTL:'300', Urgency:'normal'}}});
  } catch (e) {
    reason = typeof e.code === 'string' ? e.code : 'transport';
    status = ['messaging/invalid-registration-token','messaging/registration-token-not-registered',
      'messaging/mismatched-credential','messaging/invalid-argument','messaging/invalid-payload',
      'messaging/authentication-error','messaging/third-party-auth-error'].includes(reason) ? 'failed' : 'unknown';
  }
  await finish(db, receipt, result, status, reason);
  if (!test && ['messaging/invalid-registration-token','messaging/registration-token-not-registered'].includes(reason)) {
    await db.runTransaction(async tx => {
      const latest = await tx.get(device.ref);
      if (latest.get('token') === device.get('token')) tx.delete(device.ref);
    });
  }
}

async function processPlan(services, snap, result, config, test, pin) {
  const summary = (await result.get()).data();
  if (summary.state !== 'processing' || summary.ownerUid !== config.ownerUid) return;
  const notice = requestNotice(snap, config, test);
  if (!notice || notice.body !== summary.message || notice.title !== summary.title) throw Error('공지 원본과 발송 내역 불일치');
  for (let i = 0; i < summary.pages; i++) {
    const uids = (await result.collection('audience').doc(String(i)).get()).get('uids');
    for (const uid of uids) await deliver(services, snap, result, summary, uid, pin, test);
  }
}

// The normal daemon only polls these two production collections. Its durable ordered cursor
// advances after the complete audience has been committed. Unfinished plans resume separately.
export async function pollBroadcasts(services, owner) {
  const {db} = services, config = await readConfig(db, owner);
  if (config.broadcastsEnabled !== true) return;
  const state = db.doc('pushBroadcastState/cursor'), cursor = (await state.get()).data();
  let q = db.collection('pushBroadcasts').where('createdAt','>=',Timestamp.fromMillis(millis(config.legacyBefore) - day))
    .where('createdAt','<=',Timestamp.now()).orderBy('createdAt').orderBy(FieldPath.documentId());
  if (cursor) q = q.startAfter(cursor.at, cursor.id);
  for (const doc of (await q.limit(25).get()).docs) {
    await plan(db, doc, config, false);
    await state.set({at:doc.get('createdAt'), id:doc.id});
  }
  const pending = await db.collection('pushBroadcastResults').where('state','==','processing').get();
  for (const doc of pending.docs) {
    const snap = await db.doc('pushBroadcasts/' + doc.id).get();
    await processPlan(services, snap, doc.ref, config, false);
  }
}

export async function runTestBroadcast(services, owner, id, entries) {
  if (!validId(id)) throw Error('테스트 요청 ID가 필요합니다.');
  const {db, auth} = services, config = await readConfig(db, owner);
  const snap = await db.doc('pushBroadcastTests/' + id).get();
  if (!snap.exists || !requestNotice(snap, config, true)) throw Error('유효한 테스트 공지 요청이 없습니다.');
  const uid = snap.get('testUid'), pin = testPin(entries, uid);
  if (!await eligibleNow(db, uid) || !await activeUser(auth, uid)) throw Error('승인된 테스트 학부모 계정이 필요합니다.');
  await checkPinnedDevice(db, uid, pin, Date.now());
  const result = await plan(db, snap, config, true);
  await processPlan(services, snap, result, config, true, pin);
  return (await result.get()).data();
}
