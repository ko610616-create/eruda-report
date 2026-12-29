// The existing checkedBy map records explicit staff confirmation, not mere viewing.
export function parentNoticeStatus(notice,displayName=n=>n){
  const raw=Object.values(notice?.checkedBy||{}).filter(v=>typeof v==='string'&&v.trim());
  const names=[...new Set(raw.map(v=>displayName(v.trim())).filter(Boolean))];
  return {confirmed:names.length>0,names};
}
export function newestParentNotices(rows){
  return [...rows].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))||String(b.id).localeCompare(String(a.id)));
}
// 큰사범님·상담실장님·김도경 사범님이 확인하면 사람마다 한 건씩 자동 답장을 만든다.
const AUTO_REPLY_NAMES=['큰사범님','상담실장님','김도경 사범님'];
export function parentNoticeAutoReplies(notice,displayName=n=>n){
  const {names}=parentNoticeStatus(notice,displayName);
  return AUTO_REPLY_NAMES.filter(n=>names.includes(n)).map(name=>({name,text:name+'이 확인했습니다. 감사합니다.'}));
}
