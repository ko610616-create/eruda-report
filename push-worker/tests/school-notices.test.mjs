import {test} from 'node:test';
import assert from 'node:assert/strict';
import {schoolToday,pinned,sortedNotices,hasRead,validSchoolNotice,broadcastSchoolNotice} from '../../school-notices.mjs';
const stamp=n=>({toMillis:()=>n,isEqual:v=>v?.toMillis()===n});
test('Korea calendar and pin expiry inclusive',()=>{
  assert.equal(schoolToday(new Date('2026-12-10T15:00:00Z')),'2026-12-11');
  assert.equal(pinned({pinUntil:'2026-12-11'},'2026-12-11'),true);
  assert.equal(pinned({pinUntil:'2026-12-11'},'2026-12-12'),false);
  const a={id:'a',pinUntil:'2026-12-11',createdAt:stamp(1)},b={id:'b',pinUntil:'',createdAt:stamp(2)};
  assert.deepEqual(sortedNotices([b,a],'2026-12-11'),[a,b]);
  assert.deepEqual(sortedNotices([a,b],'2026-12-12'),[b,a]);
});
test('read receipt only matches the exact revision',()=>{
  const n={updatedAt:stamp(10)};
  assert.equal(hasRead(n,{version:stamp(10)}),true);
  assert.equal(hasRead(n,{version:stamp(9)}),false);
  assert.equal(hasRead(n,null),false);
});
test('validation and broadcast mirror',()=>{
  assert.equal(validSchoolNotice('제목','내용','2026-12-11'),true);
  assert.equal(validSchoolNotice('제목','내용','2027-02-29'),false);
  assert.equal(validSchoolNotice(' ','내용',''),false);
  assert.equal(validSchoolNotice('제목','a'.repeat(1001),''),false);
  assert.deepEqual(broadcastSchoolNotice({serverTimestamp:()=>1},'owner','내용'),{ownerUid:'owner',title:'도장 공지',body:'내용',pinUntil:'',createdAt:1,updatedAt:1});
});
