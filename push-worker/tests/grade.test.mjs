import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GRADES,parseGrade,gradeGroups,raisedRecently} from '../../grade.mjs';
test('every grade moves exactly one step and the last one stops',()=>{
  GRADES.forEach((g,i)=>assert.equal(parseGrade(g).next,GRADES[i+1]||''));
});
test('other spellings are read; unknown or blank grades are never raised',()=>{
  for(const [g,next] of [['초6','중-1'],['초등 3학년','초-4'],['7세','초-1'],['유치부7세','초-1'],['중학교3','고-1']])assert.equal(parseGrade(g).next,next,g);
  for(const g of ['',undefined,'미취학','성인','초-7','초-12','3학년'])assert.equal(parseGrade(g).next,'',String(g));
});
test('groups run from youngest to oldest with unknown and blank last',()=>{
  assert.deepEqual(gradeGroups([{grade:''},{grade:'중-1'},{grade:'성인'},{grade:'초1'},{grade:'유-7'},{grade:'초-1'}]).map(g=>[g.label,g.list.length]),[['유-7',1],['초-1',2],['중-1',1],['성인',1],['학년 없음',1]]);
});
test('a second press within half a year is blocked, next year or a re-import is not',()=>{
  const s={grade:'초-2',gradeUp:{at:'2026-12-28',from:'초-1',to:'초-2'}};
  assert.equal(raisedRecently(s,'2027-03-02'),true);
  assert.equal(raisedRecently(s,'2027-12-28'),false);
  assert.equal(raisedRecently({...s,grade:'초-1'},'2027-03-02'),false);
  assert.equal(raisedRecently({grade:'초-1'},'2027-03-02'),false);
});
