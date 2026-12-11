// Persistent school announcements, independent of FCM permission or delivery.
export const schoolToday = (now = new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const millis = value => value?.toMillis?.() ?? 0;
const format = value => value?.toDate ? new Intl.DateTimeFormat('ko-KR',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Seoul'}).format(value.toDate()) : '저장 중';
export const pinned = (notice, today = schoolToday()) => Boolean(notice.pinUntil && notice.pinUntil >= today);
export const sortedNotices = (items,today=schoolToday()) => [...items].sort((a,b)=>Number(pinned(b,today))-Number(pinned(a,today))||millis(b.createdAt)-millis(a.createdAt)||b.id.localeCompare(a.id));
export const hasRead = (notice, read) => Boolean(notice.updatedAt && read?.version && (notice.updatedAt.isEqual?.(read.version) ?? millis(notice.updatedAt)===millis(read.version)));
export function validSchoolNotice(title,body,pinUntil) {
  return typeof title==='string' && !!title.trim() && title.length<=80 && typeof body==='string' && !!body.trim() && body.length<=1000 &&
    (pinUntil==='' || (/^\d{4}-\d{2}-\d{2}$/.test(pinUntil) && Number.isFinite(Date.parse(pinUntil)) && new Date(pinUntil).toISOString().slice(0,10)===pinUntil));
}
export function broadcastSchoolNotice(F, uid, message) {
  return {ownerUid:uid,title:'도장 공지',body:message,pinUntil:'',createdAt:F.serverTimestamp(),updatedAt:F.serverTimestamp()};
}
export function schoolInbox({F,db,uid,active,onChange,esc,toast}) {
  let notices=[],reads=new Map(),stops=[],ready=[false,false],error='',generation=0,opened=new Set(),saving=new Set(),limit=30;
  const rows=()=>sortedNotices(notices);
  function stop(){
    generation++;stops.forEach(fn=>fn());stops=[];notices=[];reads=new Map();ready=[false,false];opened.clear();saving.clear();error='';limit=30;
  }
  function start(){
    if(stops.length||!active())return;
    const run=++generation;
    const current=()=>run===generation&&active();
    const fail=e=>{if(!current())return;error=e?.code==='permission-denied'?'공지함 접근 권한을 확인해 주세요.':'공지함 연결에 실패했어요.';onChange()};
    stops=[
      F.onSnapshot(F.collection(db,'schoolNotices'),{includeMetadataChanges:true},snap=>{if(!current()||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;notices=snap.docs.map(d=>({...d.data(),id:d.id}));ready[0]=true;onChange()},fail),
      F.onSnapshot(F.collection(db,'schoolNoticeReads',uid,'items'),{includeMetadataChanges:true},snap=>{if(!current()||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;reads=new Map(snap.docs.map(d=>[d.id,d.data()]));ready[1]=true;onChange()},fail)
    ];
  }
  const unread=()=>ready.every(Boolean)&&!error?notices.filter(n=>!hasRead(n,reads.get(n.id))).length:null;
  function render(box,targetId=''){
    if(!box?.isConnected)return;
    if(!active()){box.innerHTML='<div class="note">도장 승인 및 자녀 연결 후 전체 공지를 확인할 수 있어요.</div>';return}
    if(error){box.innerHTML='<div class="note">'+esc(error)+'</div><button class="btn ghost full" data-retry>다시 연결</button>';box.querySelector('[data-retry]').onclick=()=>{stop();start();onChange()};return}
    if(!ready.every(Boolean)){box.innerHTML='<div class="note">공지함을 서버에서 확인 중이에요…</div>';return}
    const all=rows();
    if(targetId){const found=all.find(n=>n.id===targetId);if(found){limit=Math.max(limit,all.indexOf(found)+1);opened.add(found.id)}}
    const shown=all.slice(0,limit);
    box.innerHTML='<div class="row"><h3 class="grow">전체 공지 ('+all.length+'건)</h3><span class="tag B">미확인 '+unread()+'건</span></div>'+
      (all.length?shown.map(n=>'<article class="card" style="margin:8px 0"><button class="btn ghost full" style="text-align:left;white-space:normal;overflow-wrap:anywhere" data-school-open="'+esc(n.id)+'" aria-expanded="'+opened.has(n.id)+'">'+(pinned(n)?'📌 ':'')+(hasRead(n,reads.get(n.id))?'':'🔴 NEW · ')+esc(n.title)+'</button><div class="meta">'+esc(format(n.createdAt))+(pinned(n)?' · '+esc(n.pinUntil)+'까지 중요 공지':'')+'</div>'+(opened.has(n.id)?'<div style="white-space:pre-wrap;overflow-wrap:anywhere;margin-top:10px">'+esc(n.body)+'</div><div class="meta">'+(hasRead(n,reads.get(n.id))?'✓ 확인 완료':saving.has(n.id)?'확인 저장 중…':'<button class="btn ghost sm" data-school-read="'+esc(n.id)+'">읽음 확인</button>')+'</div>':'')+'</article>').join(''):'<div class="note">아직 등록된 공지가 없어요.</div>')+
      (shown.length<all.length?'<button class="btn ghost full" data-more-school>이전 공지 더 보기</button>':'');
    async function mark(n){
      if(!active()||!n?.updatedAt||saving.has(n.id)||hasRead(n,reads.get(n.id)))return;
      const run=generation;saving.add(n.id);
      try{await F.setDoc(F.doc(db,'schoolNoticeReads',uid,'items',n.id),{version:n.updatedAt,readAt:F.serverTimestamp()})}
      catch(e){if(run===generation&&active())toast('읽음 확인을 저장하지 못했어요. 다시 눌러 주세요.')}
      finally{if(run===generation&&active()){saving.delete(n.id);onChange()}}
    }
    box.querySelectorAll('[data-school-open]').forEach(b=>b.onclick=()=>{const id=b.dataset.schoolOpen;if(opened.has(id))opened.delete(id);else{opened.add(id);void mark(notices.find(n=>n.id===id))}render(box)});
    box.querySelectorAll('[data-school-read]').forEach(b=>b.onclick=()=>void mark(notices.find(n=>n.id===b.dataset.schoolRead)));
    const more=box.querySelector('[data-more-school]');if(more)more.onclick=()=>{limit+=30;render(box)};
    if(targetId){const n=all.find(x=>x.id===targetId);if(n){void mark(n);[...box.querySelectorAll('[data-school-open]')].find(b=>b.dataset.schoolOpen===targetId)?.scrollIntoView({block:'center'})}}
  }
  return {start,stop,unread,render,ready:()=>ready.every(Boolean)&&!error};
}

export function schoolAdmin({F,db,owner,esc,sheet,toast}){
  function open(){
    const uid=owner();if(!uid||document.querySelector('[data-school-admin]'))return;
    const bg=sheet('<h3>학부모 전체 공지함 관리</h3><div class="note">푸시 발송과 별도로 사이트에만 공지할 수 있어요. 개인정보는 넣지 마세요. 기존 전체 푸시 발송 시에도 새 공지가 함께 저장됩니다.</div><div data-editor></div><div data-list></div><button class="btn ghost full" data-close-school>닫기</button>');
    bg.dataset.schoolAdmin='';const active=()=>bg.isConnected&&owner()===uid;
    const editor=bg.querySelector('[data-editor]'),list=bg.querySelector('[data-list]');
    let rows=[],busy=false,editId=null,attempt=null;
    bg.querySelector('[data-close-school]').onclick=()=>{if(!busy)bg.remove()};
    function form(n){
      editId=n?.id||null;attempt=null;
      editor.innerHTML='<label>공지 제목</label><input data-title maxlength="80" value="'+esc(n?.title||'')+'"><label>공지 내용</label><textarea data-body maxlength="1000" rows="5">'+esc(n?.body||'')+'</textarea><label>중요 공지 고정 종료일 (선택 · 당일까지)</label><input type="date" data-pin value="'+esc(n?.pinUntil||'')+'"><div class="row"><button class="btn grow" data-save-school>'+(n?'수정 저장':'사이트 공지 등록')+'</button>'+(n?'<button class="btn ghost grow" data-cancel>취소</button>':'')+'</div><div class="meta" data-status-school></div>';
      const cancel=editor.querySelector('[data-cancel]');if(cancel)cancel.onclick=()=>{if(!busy)form()};
      editor.querySelector('[data-save-school]').onclick=async()=>{
        if(!active()||busy)return;
        const title=editor.querySelector('[data-title]').value.trim(),body=editor.querySelector('[data-body]').value.trim(),pinUntil=editor.querySelector('[data-pin]').value;
        if(!validSchoolNotice(title,body,pinUntil)){toast('제목·내용·고정 날짜를 확인해 주세요.');return}
        if(!confirm(editId?'공지를 수정할까요? 수정된 공지는 다시 미확인으로 표시돼요.':'모든 승인 학부모의 사이트 공지함에 등록할까요? 휴대폰 푸시는 보내지 않아요.'))return;
        busy=true;const save=editor.querySelector('[data-save-school]');save.disabled=true;
        const payload={title,body,pinUntil},key=JSON.stringify(payload),currentId=editId;
        if(!currentId&&attempt?.key!==key)attempt={key,ref:F.doc(F.collection(db,'schoolNotices'))};
        const ref=currentId?F.doc(db,'schoolNotices',currentId):attempt.ref;
        try{
          await F.runTransaction(db,async tx=>{const snap=await tx.get(ref);if(!active())throw Error('계정 변경');
            if(currentId){if(!snap.exists()||!hasRead(n,{version:snap.data().updatedAt}))throw Error('공지 변경');tx.update(ref,{...payload,updatedAt:F.serverTimestamp()})}
            else if(!snap.exists())tx.set(ref,{...payload,ownerUid:uid,createdAt:F.serverTimestamp(),updatedAt:F.serverTimestamp()});
            else if(!Object.entries(payload).every(([k,v])=>snap.data()[k]===v))throw Error('요청 불일치');
          });
          if(active()){toast(currentId?'공지를 수정했어요.':'사이트 공지를 등록했어요.');form();await load()}
        }catch(e){if(active())editor.querySelector('[data-status-school]').textContent='저장을 확인하지 못했어요. 변경 내역을 새로 확인해 주세요.'}
        finally{busy=false;save.disabled=false}
      };
    }
    async function load(){
      if(!active())return;list.textContent='공지 목록 불러오는 중…';
      try{const snap=await F.getDocsFromServer(F.collection(db,'schoolNotices'));if(!active())return;
        rows=sortedNotices(snap.docs.map(d=>({...d.data(),id:d.id})));
        list.innerHTML='<h3>등록된 공지 ('+rows.length+'건)</h3>'+(rows.length?rows.map(n=>'<article class="card" data-school-id="'+esc(n.id)+'"><b>'+(pinned(n)?'📌 ':'')+esc(n.title)+'</b><div class="meta">'+esc(format(n.createdAt))+'</div><div style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(n.body)+'</div><div class="row" style="flex-wrap:wrap"><button class="btn ghost sm" data-edit-school>수정</button><button class="btn ghost sm" data-count-school>확인 현황</button><button class="btn danger sm" data-del-school>삭제</button></div><div class="meta" data-count-result></div></article>').join(''):'<div class="note">등록된 공지가 없어요.</div>');
        list.querySelectorAll('[data-school-id]').forEach(card=>{
          const n=rows.find(v=>v.id===card.dataset.schoolId);
          card.querySelector('[data-edit-school]').onclick=()=>{if(!busy){form(n);editor.scrollIntoView({block:'start'})}};
          card.querySelector('[data-del-school]').onclick=async()=>{if(!active()||busy||!confirm('사이트 공지에서 삭제할까요? 이미 발송한 휴대폰 푸시는 회수되지 않아요.'))return;busy=true;try{await F.runTransaction(db,async tx=>{const ref=F.doc(db,'schoolNotices',n.id),snap=await tx.get(ref);if(!active()||!snap.exists()||!hasRead(n,{version:snap.data().updatedAt}))throw Error('공지 변경');tx.delete(ref)});if(active()){form();await load();toast('공지를 삭제했어요.')}}catch(e){if(active())toast('삭제하지 못했어요. 새로 확인해 주세요.')}finally{busy=false}};
          card.querySelector('[data-count-school]').onclick=async e=>{
            if(!active()||e.target.disabled)return;const out=card.querySelector('[data-count-result]');e.target.disabled=true;out.textContent='승인 계정의 확인 상태 조회 중…';
            try{const people=(await F.getDocsFromServer(F.collection(db,'guardians'))).docs,all=new Map(people.map(p=>[p.id,p.data()]));
              const ids=people.filter(p=>p.data().status==='approved'&&(!p.data().sponsor||all.get(p.data().sponsor)?.status==='approved')).map(p=>p.id);
              let count=0;for(let i=0;i<ids.length;i+=20){const batch=await Promise.all(ids.slice(i,i+20).map(id=>F.getDocFromServer(F.doc(db,'schoolNoticeReads',id,'items',n.id))));count+=batch.filter(r=>r.exists()&&hasRead(n,r.data())).length;if(!active())return}
              if(active())out.textContent='현재 승인 계정 기준 · 확인 '+count+'명 / 미확인 '+(ids.length-count)+'명 (푸시 수신과 별개)';
            }catch(e){if(active())out.textContent='확인 현황을 불러오지 못했어요.'}finally{e.target.disabled=false}
          };
        });
      }catch(e){if(active())list.innerHTML='<div class="note">공지 목록을 읽지 못했어요. 보안 규칙 또는 연결을 확인해 주세요.</div><button class="btn ghost full" data-list-retry>재조회</button>';list.querySelector('[data-list-retry]')?.addEventListener('click',load)}
    }
    form();void load();
  }
  return {open};
}
