import './push-worker/notification.js';
import {broadcastSchoolNotice} from './school-notices.mjs';
const push = globalThis.ErudaPush;
const koreaTime = new Intl.DateTimeFormat('ko-KR', {dateStyle:'medium', timeStyle:'medium', timeZone:'Asia/Seoul'});
const time = stamp => stamp?.toDate ? koreaTime.format(stamp.toDate()) : '대기 중';

export function broadcastUI({F, db, sheet, esc, toast, owner, config, test}) {
  const queue = test ? 'pushBroadcastTests' : 'pushBroadcasts';
  const results = test ? 'pushBroadcastTestResults' : 'pushBroadcastResults';
  const templates = F.collection(db, 'pushBroadcastTemplates');
  const maySend = () => (test || config()?.broadcastsEnabled === true) && owner();
  const audience = test ? '지정한 테스트 학부모 1명' : '전체 승인 학부모';
  function modal(html) {
    if (document.querySelector('[data-broadcast-modal]')) return null;
    const bg = sheet(html);
    bg.dataset.broadcastModal = '';
    return bg;
  }

  function compose() {
    const uid = maySend();
    if (!uid) return;
    const bg = modal(`<h3>${test ? '테스트 기기 공지' : '전체 학부모 공지'}</h3>
      <div class="note">${test ? 'PC 허용 목록에 지정한 테스트 기기 한 대로만 전송합니다.' : '전체 승인 학부모의 사이트 공지함에 저장되고 알림을 허용한 기기에 푸시가 발송됩니다. 원생의 개인정보를 제외해 주세요.'}</div>
      ${test ? '<label for="testUid">테스트 학부모 UID</label><input id="testUid" autocomplete="off">' : ''}
      <label for="broadcastPreset">공지 문구 선택</label><select id="broadcastPreset">
        <optgroup label="기본 문구">${Object.entries(push.presets).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</optgroup>
        <option value="custom">직접 작성</option><optgroup label="저장 문구" data-saved></optgroup></select>
      <label for="broadcastMessage">공지 내용</label><textarea id="broadcastMessage" rows="4" aria-describedby="broadcastCount"></textarea>
      <div id="broadcastCount" class="meta"></div>
      <div class="row" style="flex-wrap:wrap"><button class="btn ghost sm" data-save>새 문구로 저장</button>
      <button class="btn ghost sm" data-edit hidden>저장 원본 수정</button><button class="btn ghost sm" data-delete hidden>저장 원본 삭제</button></div>
      <div class="card" style="margin-top:12px"><div class="meta">휴대폰 알림 미리보기</div><b>${esc(push.title)}</b>
      <div id="broadcastPreview" class="push-body"></div></div>
      <div class="row"><button class="btn ghost grow" data-close>닫기</button>
      <button class="btn grow" id="broadcastSend">${test ? '테스트 발송 확인' : '전체 발송 확인'}</button></div>
      <div role="status" id="broadcastStatus" class="note"></div>`);
    if (!bg) return;
    const el = s => bg.querySelector(s);
    const select = el('#broadcastPreset'), input = el('#broadcastMessage'), send = el('#broadcastSend');
    const status = el('#broadcastStatus'), target = el('#testUid');
    const saved = new Map();
    let previous = select.value, busy = false, attempt;
    const savedId = () => select.value.startsWith('saved:') ? select.value.slice(6) : null;
    const original = k => k.startsWith('saved:') ? saved.get(k.slice(6)) : push.presets[k];
    const active = () => bg.isConnected && maySend() === uid;
    const messageOK = () => push.validMessage(input.value);
    function update() {
      const count = push.length(input.value);
      el('#broadcastCount').textContent = count + ' / 150자' + (count > 150 ? ' · ' + (count-150) + '자 줄여 주세요.' : '');
      el('#broadcastPreview').textContent = input.value;
      const editable = Boolean(savedId());
      el('[data-edit]').hidden = el('[data-delete]').hidden = !editable;
      input.disabled = select.disabled = el('[data-close]').disabled = busy;
      if (target) target.disabled = busy;
      el('[data-save]').disabled = busy || !messageOK();
      el('[data-edit]').disabled = busy || !messageOK() || input.value === original(select.value);
      el('[data-delete]').disabled = busy;
      send.disabled = busy || !messageOK() || (test && !/^[^/]{1,128}$/u.test(target.value.trim()));
    }
    function options(selected) {
      const group = el('[data-saved]');
      group.replaceChildren(...[...saved].map(([id,text]) => new Option(text, 'saved:'+id)));
      select.value = selected;
      previous = select.value;
      update();
    }
    select.onchange = () => {
      if (input.value && input.value !== (original(previous) || '') && !confirm('작성 중인 내용을 선택한 문구로 바꿀까요?')) {
        select.value = previous;
        return;
      }
      previous = select.value;
      input.value = original(previous) || '';
      update();
    };
    input.value = original(previous);
    input.oninput = update;
    if (target) target.oninput = update;
    el('[data-close]').onclick = () => { if (!busy) bg.remove(); };
    bg.addEventListener('click', e => { if (busy && e.target === bg) e.stopImmediatePropagation(); }, true);
    update();

    let loadingTemplates = true;
    F.getDocsFromServer(F.query(templates,F.orderBy('updatedAt','desc'))).then(snap => {
      if (!active()) return;
      snap.docs.forEach(d => { if (push.validMessage(d.data().message)) saved.set(d.id,d.data().message); });
      options(select.value);
    }).catch(() => { if (active()) status.textContent = '저장 문구를 불러오지 못했어요.'; })
      .finally(() => { loadingTemplates = false; });

    async function changeTemplate(action) {
      if (!active() || busy || (action !== 'delete' && !messageOK())) return;
      if (loadingTemplates) { status.textContent = '저장 문구를 불러오는 중이에요.'; return; }
      const id = savedId(), text = input.value;
      if (action !== 'save' && (!id || !confirm(action === 'delete' ? '이 저장 문구를 삭제할까요?' : '저장 원본을 현재 내용으로 수정할까요?'))) return;
      busy = true; update();
      try {
        const ref = action === 'save' ? F.doc(templates) : F.doc(templates,id);
        if (action === 'delete') await F.deleteDoc(ref);
        else if (action === 'edit') await F.updateDoc(ref,{message:text, updatedAt:F.serverTimestamp()});
        else await F.setDoc(ref,{message:text, updatedAt:F.serverTimestamp()});
        if (!active()) return;
        if (action === 'delete') saved.delete(ref.id); else saved.set(ref.id,text);
        options(action === 'delete' ? 'custom' : 'saved:'+ref.id);
        status.textContent = action === 'delete' ? '저장 원본을 삭제했어요.' : '문구를 저장했어요.';
      } catch { status.textContent = '저장 문구 변경에 실패했어요.'; }
      finally { busy = false; update(); }
    }
    for (const action of ['save','edit','delete']) el('[data-'+action+']').onclick = () => changeTemplate(action);
    send.onclick = async () => {
      if (!active() || send.disabled || busy) return;
      const preset = savedId() ? 'custom' : select.value, message = input.value;
      const notice = push.broadcast({preset,message});
      if (!notice) return;
      const testUid = target?.value.trim();
      if (!confirm(audience + (test ? ' ('+testUid+')' : '') + '에게 아래 공지를 보낼까요?\n\n' + notice.title + '\n' + notice.body)) return;
      busy = true; update();
      const payload = {ownerUid:uid, preset, message, ...(test ? {testUid} : {})};
      const key = JSON.stringify(payload);
      if (attempt?.key !== key) attempt = {key, ref:F.doc(F.collection(db,queue))};
      const ref = attempt.ref;
      try {
        status.textContent = '발송 요청 등록 중…';
        await F.runTransaction(db, async tx => {
          const old = await tx.get(ref);
          if (!active()) throw Error('계정이 변경되었어요.');
          if (!old.exists()) {tx.set(ref, {...payload, createdAt:F.serverTimestamp()});if(!test)tx.set(F.doc(db,'schoolNotices',ref.id),broadcastSchoolNotice(F,uid,message));}
          else if (!Object.entries(payload).every(([k,v])=>old.data()[k] === v)) throw Error('요청이 일치하지 않아요.');
        });
        if (!active()) return;
        bg.remove();
        toast(test ? '테스트 요청을 등록했어요. 테스트 내역에서 요청 ID를 확인하세요.' : '사이트 공지 저장 및 푸시 요청 등록을 완료했어요. 발송 내역에서 진행 상황을 확인하세요.');
      } catch { status.textContent = '등록을 확인하지 못했어요. 같은 내용으로 다시 확인해 주세요.'; }
      finally { busy = false; update(); }
    };
  }

  function history() {
    const uid = owner();
    if (!uid) return;
    const bg = modal(`<h3>${test ? '테스트 발송 내역' : '전체 공지 발송 내역'}</h3>
      <div class="note">대상은 처리 시작 시 승인·자녀 연결 기준을 충족한 학부모 계정 수예요. 계정당 기기 한 대를 선택해요.
      토큰이 없거나 만료된 계정과 처리 전 권한이 사라진 계정은 미발송에 포함돼요. FCM 요청 성공은 발송 서버의 접수 건수예요.</div>
      <div data-rows></div><div class="row"><button class="btn ghost grow" data-refresh>새로고침</button>
      <button class="btn ghost grow" data-more hidden>이전 내역</button><button class="btn grow" data-close>닫기</button></div>
      <div class="note" role="status" data-status></div>`);
    if (!bg) return;
    const el = s=>bg.querySelector(s), rows = el('[data-rows]'), more = el('[data-more]'), refresh = el('[data-refresh]');
    let cursor;
    function row(doc, result) {
      const d = doc.data(), h = result.data(), cutover = config().legacyBefore.toMillis();
      const notice = push.broadcast(d, d.createdAt?.toMillis() < cutover);
      const counts = h ? `대상 ${h.target}명 · FCM 요청 성공 ${h.accepted}건 · 실패 ${h.failed}건<br>
        미발송 ${h.skipped}건 (토큰 없음·만료 ${h.noToken}건) · 처리 대기·진행 ${h.target-h.accepted-h.failed-h.skipped-h.unknown}건 · FCM 결과 불명 ${h.unknown}건`
        : (d.createdAt?.toMillis() < cutover ? '이전 요청 · 당시 발송 집계 미기록' : '발송기 대기 · 대상 및 발송 건수 미집계');
      return `<article class="card"><b>${esc(h?.title || notice?.title || push.title)}</b>
        <div class="push-body">${esc(h?.message || notice?.body || '유효하지 않은 공지')}</div>
        <div class="meta">요청 ${esc(time(d.createdAt))}<br>처리 시작 ${esc(time(h?.startedAt))} · 완료 ${esc(time(h?.finishedAt))}</div>
        <div>${h?.state === 'invalid' ? '요청 검증 실패 · 발송 제외' : counts}</div>
        <div class="meta">기기 수신 미확인</div>${test ? '<div class="meta">테스트 요청 ID <code>'+esc(doc.id)+'</code></div>' : ''}</article>`;
    }
    async function load(reset) {
      if (refresh.disabled || owner() !== uid) return;
      refresh.disabled = more.disabled = true;
      try {
        const constraints=[F.orderBy('createdAt','desc')];
        if (!reset && cursor) constraints.push(F.startAfter(cursor));
        const docs = (await F.getDocsFromServer(F.query(F.collection(db,queue),...constraints,F.limit(10)))).docs;
        const summaries = await Promise.all(docs.map(d=>F.getDocFromServer(F.doc(db,results,d.id))));
        if (owner() !== uid || !bg.isConnected) return;
        if (reset) rows.replaceChildren();
        rows.insertAdjacentHTML('beforeend',docs.map((d,i)=>row(d,summaries[i])).join(''));
        cursor = docs.at(-1); more.hidden = docs.length < 10;
        el('[data-status]').textContent = !rows.childElementCount ? '등록된 공지가 없어요.' : '';
      } catch { el('[data-status]').textContent = '발송 내역을 불러오지 못했어요. 새로고침해 주세요.'; }
      finally { more.disabled = refresh.disabled = false; }
    }
    el('[data-close]').onclick = ()=>bg.remove();
    refresh.onclick = ()=>load(true); more.onclick = ()=>load(false); load(true);
  }
  return {compose, history, maySend};
}
