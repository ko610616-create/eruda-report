import {test} from 'node:test';
import assert from 'node:assert/strict';
import push from '../notification.js';

test('staff and parent notices show writer, type, date and text in the alert', () => {
  assert.deepEqual(push.notification({kind:'staff', name:'홍길동 사범님', type:'결석', date:'2026-12-08', memo:'병원에 다녀와서 6시부에 갈게요'}),
    {title:push.title, body:'[결석] 홍길동 사범님 · 2026-12-08: 병원에 다녀와서 6시부에 갈게요'});
});

test('empty staff notices keep the generic inbox message and long text is clipped', () => {
  assert.equal(push.notification({kind:'staff', name:'', memo:''}).body, '새 전달사항이 있어요. 알림함을 확인해 주세요.');
  assert.equal(Array.from(push.notification({kind:'staff', name:'김', memo:'가'.repeat(400)}).body).length, 200);
});

test('reply alerts to parents show who replied and the reply text', async () => {
  const {replyPayload} = await import('../reply-delivery.mjs');
  const n = {name:'홍길동', type:'결석', reply:{byName:'큰사범님', text:'네, 확인했어요. 쾌차하세요!'}};
  const p = replyPayload('tok', 'parent-uid', 'n1', n);
  assert.equal(p.data.recipientUid, 'parent-uid');
  assert.equal(push.notification(p.data).body, '[결석 · 홍길동] 큰사범님 답장: 네, 확인했어요. 쾌차하세요!');
  assert.equal(push.notification({kind:'parent-reply', eventId:'n1'}).body, '도장에서 새 답장이 도착했어요. 알리기 메뉴의 답장 수신함을 확인해 주세요.');
});
