// 학년: 유-5·6·7 → 초-1~6 → 중-1~3 → 고-1~3 (에듀 표기). 읽을 수 없는 학년은 next가 비어 자동으로 올리지 않음
const LAST={유:7,초:6,중:3,고:3},NEXT={유:'초-1',초:'중-1',중:'고-1',고:''},KEYS=Object.keys(LAST);
export const GRADES=['유-5','유-6','유-7',...['초','중','고'].flatMap(k=>Array.from({length:LAST[k]},(_,i)=>`${k}-${i+1}`))];
export function parseGrade(value){
  const g=String(value||'').normalize('NFKC').replace(/\s/g,'');
  const m=g.match(/^(유|초|중|고)(?:치부|치원|아|등부|등학교|등|학교|학생)?-?(\d)(?:학년|세)?$/),k=m?m[1]:/^[567]세?$/.test(g)?'유':'',n=+(m?m[2]:g[0]);
  if(!k||n<1||n>LAST[k])return {label:g||'학년 없음',rank:g?98:99,next:''};
  return {label:`${k}-${n}`,rank:KEYS.indexOf(k)*10+n,next:n<LAST[k]?`${k}-${n+1}`:NEXT[k]};
}
export function gradeGroups(list){
  const map=new Map();
  for(const s of list){const g=parseGrade(s.grade);if(!map.has(g.label))map.set(g.label,{...g,list:[]});map.get(g.label).list.push(s)}
  return [...map.values()].sort((a,b)=>a.rank-b.rank||a.label.localeCompare(b.label,'ko'));
}
// 두 번 눌러 두 학년 오르는 것 방지: 반년 안에 올렸고 학년이 그대로면 '이미 올림'
export const raisedRecently=(s,today)=>!!s.gradeUp&&s.grade===s.gradeUp.to&&Date.parse(today)-Date.parse(s.gradeUp.at)<180*864e5;
