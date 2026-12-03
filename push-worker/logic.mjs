export const BROADCAST_MESSAGES=Object.freeze({"band":"밴드 공지사항을 확인해 주세요.","schedule":"도장 일정 안내를 확인해 주세요.","event":"행사 및 특강 안내를 확인해 주세요.","general":"도장 공지사항을 확인해 주세요."});
export function reportMonth(r){
 const months=(r.records||[]).map(x=>String(x.date||'').slice(0,7)).filter(x=>/^\d{4}-(0[1-9]|1[0-2])$/.test(x)).sort();
 const month=months.at(-1)||String(r.updatedAt||'').slice(0,7);
 return /^\d{4}-(0[1-9]|1[0-2])$/.test(month)?month:null;
}
export function recipients(events,guardians,grants,staff,owner){
 const out=new Map();
 const add=(uid,kind,id)=>{if(!uid||!id)return;const k=uid+'|'+kind;if(!out.has(k))out.set(k,{uid,kind,ids:new Set()});out.get(k).ids.add(id)};
 const approved=(uid,sid)=>{
   const g=guardians.get(uid);if(g?.status!=='approved')return false;
   return grants.some(x=>x.uid===uid&&x.sid===sid&&(!x.from||
     guardians.get(x.from)?.status==='approved'&&!guardians.get(x.from)?.sponsor&&grants.some(y=>y.uid===x.from&&y.sid===sid&&!y.from)));
 };
 for(const e of events){
   if(e.kind==='kids'){
     for(const uid of new Set(grants.filter(g=>g.sid===e.id).map(g=>g.uid)))if(approved(uid,e.id))add(uid,'parent',reportMonth(e.data));
   }else if(e.kind==='reports'){
     for(const [uid,g] of guardians)if(g.status==='approved'&&!g.sponsor&&g.email===e.id+'@parent.example.com'&&!grants.some(x=>x.uid===uid))add(uid,'parent',reportMonth(e.data));
   }else if(e.kind==='pushBroadcasts'){
     if(e.data.ownerUid!==owner||!Object.hasOwn(BROADCAST_MESSAGES,e.data.preset))continue;
     for(const [uid,g] of guardians){
       if(g.status!=='approved')continue;
       const own=grants.filter(x=>x.uid===uid);
       if(own.some(x=>approved(uid,x.sid))||(!own.length&&!g.sponsor&&/@parent\.example\.com$/.test(g.email||'')))add(uid,'broadcast',e.id);
     }
   }else if(e.kind==='guardians'){
     const g=guardians.get(e.id);if(g?.status==='pending'&&g.via==='signup')add(owner,'signup',e.id);
   }else if(e.kind==='notices'){
     const key=String(e.data.key||''),author=key.startsWith('owner:')||key.startsWith('staff-note:')?key.split(':')[1]:null;
     if(key.startsWith('test:')||String(e.data.name||'').startsWith('[테스트]')){add(owner,'staff',e.id);continue}
     if(author&&author!==owner&&(staff.get(author)?.approved!==true||staff.get(author)?.noticeWrite!==true))continue;
     for(const uid of new Set([owner,...[...staff].filter(([,v])=>v.approved===true).map(([id])=>id)]))if(uid!==author)add(uid,'staff',e.id);
   }
 }
 return [...out.values()].map(x=>({...x,ids:[...x.ids]}));
}
export function shouldReserve(read,sent){return !read&&!sent}
