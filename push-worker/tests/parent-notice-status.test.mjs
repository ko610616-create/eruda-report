import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parentNoticeStatus,newestParentNotices} from '../../parent-notice-status.mjs';
test('only explicit staff names confirm a notice',()=>{
 assert.equal(parentNoticeStatus({checked:true}).confirmed,false);
 assert.equal(parentNoticeStatus({reply:{byName:'사범님'}}).confirmed,false);
 assert.equal(parentNoticeStatus({checkedBy:{a:'',b:null,c:' '}}).confirmed,false);
 assert.deepEqual(parentNoticeStatus({checkedBy:{a:'큰사범님',b:'상담실장님',c:'큰사범님'}}),{confirmed:true,names:['큰사범님','상담실장님']});
});
test('latest sent notice sorts first, without mutating data',()=>{
 const rows=[{id:'a',createdAt:'2026-12-10'},{id:'b',createdAt:'2026-12-11'}];
 assert.equal(newestParentNotices(rows)[0].id,'b');assert.equal(rows[0].id,'a');
});
