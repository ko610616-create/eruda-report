// The existing checkedBy map records explicit staff confirmation, not mere viewing.
export function parentNoticeStatus(notice,displayName=n=>n){
  const raw=Object.values(notice?.checkedBy||{}).filter(v=>typeof v==='string'&&v.trim());
  const names=[...new Set(raw.map(v=>displayName(v.trim())).filter(Boolean))];
  return {confirmed:names.length>0,names};
}
export function newestParentNotices(rows){
  return [...rows].sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||''))||String(b.id).localeCompare(String(a.id)));
}
