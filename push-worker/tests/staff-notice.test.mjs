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
