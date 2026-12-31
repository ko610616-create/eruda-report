const partSize=655360;
const formats='png jpg jpeg webp gif pdf txt md csv json html htm css js jsx ts tsx py zip docx pptx xlsx hwp hwpx'.split(' ');
const safeName=name=>name.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_').trim();
const fileLabel=r=>r.fileName+' · '+Math.ceil(r.fileSize/1024).toLocaleString('ko-KR')+' KB';

async function submitRequest(F,db,requests,data,file){
  if(!file)return F.addDoc(requests,data);
  const ref=F.doc(requests),batch=F.writeBatch(db);
  batch.set(ref,{...data,fileName:safeName(file.name),fileSize:file.size});
  const bytes=new Uint8Array(await file.arrayBuffer());
  for(let i=0;i*partSize<bytes.length;i++){
    batch.set(F.doc(ref,'parts',String(i)),{bytes:F.Bytes.fromUint8Array(bytes.subarray(i*partSize,(i+1)*partSize))});
  }
  await batch.commit()
}

async function download(F,r,current){
  const name=safeName(r.fileName);
  if(!(r.fileSize>0&&r.fileSize<=5242880))throw Error();
  const parts=await Promise.all(Array.from({length:Math.ceil(r.fileSize/partSize)},async (_,i)=>{
    const snap=await F.getDocFromServer(F.doc(r.ref,'parts',String(i)));
    return snap.data().bytes.toUint8Array()
  }));
  const blob=new Blob(parts,{type:'application/octet-stream'});
  if(blob.size!==r.fileSize||!current())throw Error();
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=formats.includes(name.split('.').pop().toLowerCase())?name:name+'.bin';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}

const labels={pending:'검토 대기',approved:'승인',held:'보류',done:'반영 완료'};
const actions={pending:['approved','held'],held:['approved'],approved:['done','held'],done:[]};
const order=['pending','approved','held','done'];

export function openRequests({F,db,uid,owner,current,authorName,esc}){
  if(!current()||document.querySelector('#featureBox'))return;
  const box=document.createElement('dialog');
  box.id='featureBox';
  box.setAttribute('aria-labelledby','featureHeading');
  box.innerHTML=`
    <div class="frHead"><strong id="featureHeading">기능 건의함</strong><button class="btn sm ghost" data-close>닫기</button></div>
    <div class="frContent">
      <details ${owner?'':'open'}>
        <summary>새 기능 건의하기</summary>
        <form>
          <label>제목<input required maxlength="60" name="title" placeholder="예) 차량 일정 날짜별 검색"></label>
          <label>어떤 기능이 필요하세요?<textarea required maxlength="1000" rows="4" name="detail" placeholder="어느 화면에서 무엇이 불편한지, 어떻게 바뀌면 좋을지 적어 주세요."></textarea></label>
          <label>파일 첨부 (선택)<input type="file" name="attachment" accept="${formats.map(x=>'.'+x).join(',')}"></label>
          <small>최대 5MB · 이미지, PDF, 문서, HTML, 코드 등 파일 1개. 여러 개는 ZIP으로 묶어 주세요.</small>
          <small>글과 파일에 개인정보나 비밀번호, API 키를 넣지 마세요.</small>
          <button class="btn full" type="submit">건의 등록</button>
        </form>
      </details>
      <div class="frBar"><b>${owner?'전체 건의':'내 건의'}</b><select aria-label="처리 상태 필터"><option value="">전체</option>${order.map(k=>`<option value="${k}">${labels[k]}</option>`).join('')}</select></div>
      <div data-list>불러오는 중…</div>
    </div><div role="status"></div>`;
  document.body.append(box);
  const find=s=>box.querySelector(s),form=find('form'),list=find('[data-list]'),filter=find('select');
  const active=()=>box.isConnected&&current();
  const say=msg=>{if(active())find('[role=status]').textContent=msg};
  const requests=F.collection(db,'featureRequests');
  let rows=[],saving=false;
  function draw(){
    if(!active())return;
    const visible=rows.filter(r=>!filter.value||filter.value===r.status);
    list.innerHTML=visible.map(r=>{
      const date=r.created?.toDate().toLocaleDateString('ko-KR',{timeZone:'Asia/Seoul'})||'저장 중';
      return `<article>
        <div class="frMeta"><span data-state="${r.status}">${labels[r.status]}</span> ${owner?esc(authorName(r.author))+' · ':''}${date}</div>
        <b>${esc(r.title)}</b><p>${esc(r.detail)}</p>
        ${r.fileName?`<button type="button" class="btn sm ghost frFile" data-file>↓ ${esc(fileLabel(r))}</button>`:''}
        ${owner?`<div class="frActions">${actions[r.status].map(k=>`<button class="btn sm ${k==='held'?'ghost':''}" data-next="${k}">${labels[k]}</button>`).join('')}${r.status==='approved'?'<button class="btn sm ghost" data-copy>요청 복사</button>':''}</div>`:''}
      </article>`;
    }).join('')||'<p class="frEmpty">해당하는 건의가 없습니다.</p>';
    list.querySelectorAll('article').forEach((el,i)=>{
      const r=visible[i];
      el.onclick=async e=>{
        const b=e.target.closest('button');
        if(!b||!active()||saving)return;
        if(b.hasAttribute('data-file')){
          b.disabled=true;say('파일을 가져오는 중…');
          try{await download(F,r,active);say('다운로드를 요청했습니다. 파일은 출처를 확인한 뒤 열어 주세요.')}
          catch{say('파일을 받지 못했습니다. 연결과 계정 권한을 확인해 주세요.')}
          finally{b.disabled=false}
          return;
        }
        if(!owner)return;
        if(b.hasAttribute('data-copy')){
          const text='이루다 사이트 승인 건의\n'+r.title+'\n'+r.detail+(r.fileName?'\n첨부: '+r.fileName:'');
          try{await navigator.clipboard.writeText(text);say('복사했습니다. Codex 채팅에 붙여 넣어 주세요.')}
          catch{if(active())window.prompt('내용을 복사해 주세요.',text)}
          return;
        }
        const status=b.dataset.next;
        if(!actions[r.status].includes(status)||!confirm('이 건의를 ‘'+labels[status]+'’ 상태로 변경할까요?')||!active())return;
        saving=true;say('저장 중…');
        try{
          await F.runTransaction(db,async tx=>{
            const snap=await tx.get(r.ref);
            if(!active()||snap.data()?.status!==r.status)throw Error();
            tx.update(r.ref,{status,reviewed:F.serverTimestamp()});
          });
          say(labels[status]+' 상태로 변경했습니다.')
        }catch{say('처리하지 못했습니다. 현재 상태와 연결을 확인해 주세요.')}
        finally{saving=false}
      }
    })
  }
  filter.onchange=draw;
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!active()||form.querySelector('button').disabled)return;
    const title=form.elements.title.value.trim(),detail=form.elements.detail.value.trim();
    if(!title||!detail)return say('제목과 내용을 모두 입력해 주세요.');
    const file=form.elements.attachment.files[0];
    if(file){
      if(!file.size||file.size>5242880)return say('빈 파일은 첨부할 수 없어요. 최대 5MB까지 가능합니다.');
      if(file.name.length>180||!file.name.includes('.')||!formats.includes(file.name.split('.').pop().toLowerCase()))return say('파일명을 180자 이내로 줄이거나 ZIP으로 압축해 주세요.');
    }
    const controls=[...form.elements];
    controls.forEach(c=>c.disabled=true);say('등록 중…');
    try{
      await submitRequest(F,db,requests,{title,detail,author:uid,status:'pending',created:F.serverTimestamp()},file);
      if(!active())return;
      form.reset();find('details').open=false;filter.value='';draw();say('건의를 등록했습니다.');
    }catch{say('등록하지 못했습니다. 연결과 계정 권한을 확인해 주세요.')}
    finally{controls.forEach(c=>c.disabled=false)}
  };
  const stop=F.onSnapshot(owner?requests:F.query(requests,F.where('author','==',uid)),snap=>{
    if(!active())return box.close();
    rows=snap.docs.map(d=>({...d.data(),ref:d.ref})).sort((a,b)=>order.indexOf(a.status)-order.indexOf(b.status)||(b.created?.toMillis()??Infinity)-(a.created?.toMillis()??Infinity));
    draw()
  },()=>{list.textContent='불러오지 못했습니다. 로그인 상태를 확인하고 다시 열어 주세요.';filter.disabled=true});
  find('[data-close]').onclick=()=>box.close();
  box.onclose=()=>{stop();box.remove()};
  box.showModal();
}
