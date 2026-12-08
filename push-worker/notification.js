// Shared by the classic service worker, the page and the Node dispatcher.
(() => {
  const title = '경희대 이루다 태권도';
  const presets = Object.freeze({
    band: '밴드 공지사항을 확인해 주세요.',
    schedule: '도장 일정 안내를 확인해 주세요.',
    event: '행사 및 특강 안내를 확인해 주세요.',
    general: '도장 공지사항을 확인해 주세요.'
  });
  const limit = 150;
  const length = value => Array.from(value).length;
  function validMessage(value) {
    return typeof value === 'string' && value.trim() !== '' && length(value) <= limit
      && !/[\uD800-\uDFFF]/u.test(value);
  }
  function broadcast(data, allowPresetOnly = false) {
    if (!data || (data.preset !== 'custom' && !Object.hasOwn(presets, data.preset))) return null;
    if (Object.hasOwn(data, 'title') && data.title !== title) return null;
    const body = Object.hasOwn(data, 'message') ? data.message : allowPresetOnly ? presets[data.preset] : null;
    return validMessage(body) ? {title, body} : null;
  }
  // Staff and parent notices show who wrote it and what they wrote, like a chat alert.
  const staffLimit = 200;
  function clip(value, max) {
    const chars = Array.from(String(value ?? '').replace(/\s+/g, ' ').trim());
    return chars.length > max ? chars.slice(0, max - 1).join('') + '…' : chars.join('');
  }
  function staffBody(data) {
    const who = clip(data.name, 20), type = clip(data.type, 10), date = clip(data.date, 10), memo = clip(data.memo, staffLimit);
    if (!who && !memo) return '새 전달사항이 있어요. 알림함을 확인해 주세요.';
    const head = [type && '[' + type + ']', who].filter(Boolean).join(' ');
    const meta = [head, date].filter(Boolean).join(' · ');
    return clip(memo ? meta + ': ' + memo : meta, staffLimit);
  }
  function replyBody(data) {
    const who = clip(data.byName, 20) || '도장', text = clip(data.text, staffLimit);
    if (!text) return '도장에서 새 답장이 도착했어요. 알리기 메뉴의 답장 수신함을 확인해 주세요.';
    const about = [clip(data.type, 10), clip(data.child, 20)].filter(Boolean).join(' · ');
    return clip((about ? '[' + about + '] ' : '') + who + ' 답장: ' + text, staffLimit);
  }
  function notification(data) {
    if (data?.kind === 'broadcast') return broadcast(data, true);
    const body = data?.kind === 'parent-reply' ? replyBody(data)
      : data?.kind === 'signup' ? '새 학부모 가입 신청이 있어요. 학부모 관리에서 확인해 주세요.'
      : data?.kind === 'staff' ? staffBody(data) : '새 성장 리포트가 등록되었어요.';
    return {title, body};
  }
  const shared = Object.freeze({title, presets, limit, length, validMessage, broadcast, notification, staffBody, replyBody});
  if (typeof module === 'object' && module.exports) module.exports = shared;
  else globalThis.ErudaPush = shared;
})();
