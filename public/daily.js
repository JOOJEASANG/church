/* 홈의 오늘의 나눔: 말씀 한 구절, 질문 하나, 한 줄 답과 아멘. */
export function setupDaily({ api, state, esc, ib, notice, requireUser, cleanError }) {
  const box = document.getElementById('dailyBlock');
  const SHORT = 5;
  let data = null, date = '', all = false, turn = 0;
  const shift = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
  const label = (d) => { const [, m, day] = d.split('-').map(Number); return `${m}월 ${day}일 (${'일월화수목금토'[new Date(d).getUTCDay()]})`; };
  function answer(r) {
    const amen = r.mine ? (r.amens ? `<span class="daily-amens">아멘 ${r.amens}</span>` : '')
      : `<button type="button" class="amen-btn" data-daily="amen" data-id="${esc(r.id)}" aria-pressed="${r.amened}">아멘${r.amens ? ` ${r.amens}` : ''}</button>`;
    const tools = r.mine ? `<button type="button" class="text-btn ib" title="내 나눔 지우기" data-daily="remove" data-id="${esc(r.id)}">${ib('trash', '지우기')}</button>`
      : state.profile ? `<button type="button" class="text-btn ib" title="신고" data-action="reportPost" data-post="${esc(data.id)}" data-comment="${esc(r.id)}">${ib('flag', '신고')}</button><button type="button" class="text-btn ib" title="이 사람 차단" data-action="block" data-post="${esc(data.id)}" data-comment="${esc(r.id)}">${ib('remove', '차단')}</button>` : '';
    return `<li><div><b>${esc(r.nickname)}</b>${r.hidden ? ' <small>검토 중</small>' : ''}<p>${esc(r.body)}</p></div><span class="daily-tools">${amen}${tools}</span></li>`;
  }
  function render() {
    box.hidden = !data;
    if (!data) return;
    const draft = box.querySelector('[name=body]')?.value || '', isToday = data.date === data.today, mine = data.items.some((r) => r.mine);
    const rows = all ? data.items : data.items.slice(0, SHORT);
    box.innerHTML = `<div class="section-head"><h2>오늘의 나눔</h2><span class="daily-nav"><button type="button" class="text-btn" data-daily="prev"${data.date <= shift(data.today, -6) ? ' disabled' : ''}>이전 날</button><span>${label(data.date)}</span><button type="button" class="text-btn" data-daily="next"${isToday ? ' disabled' : ''}>다음 날</button></span></div>
      <div class="daily-card"><blockquote>${esc(data.text)}<cite>${esc(data.ref)}</cite></blockquote><h3>${esc(data.question)}</h3>
      ${!isToday || mine ? '' : state.profile ? '<form id="dailyForm"><label class="sr-only" for="dailyBody">한 줄 나눔</label><input class="input" id="dailyBody" name="body" minlength="2" maxlength="100" autocomplete="off" placeholder="한 줄로 나눠주세요" required><button class="primary-btn" type="submit">나누기</button></form><p class="helper-note">나눔과 닉네임은 누구나 볼 수 있어요.</p>' : '<button type="button" class="primary-btn" data-action="auth">로그인하고 한 줄 나누기</button>'}
      ${rows.length ? `<ul class="daily-list">${rows.map(answer).join('')}</ul>` : `<p class="helper-note">${isToday ? '첫 나눔을 기다리고 있어요.' : '이날은 나눔이 없었어요.'}</p>`}
      <div class="daily-foot">${data.items.length > SHORT ? `<button type="button" class="text-btn" data-daily="all">${all ? '접기' : `나눔 ${data.items.length}개 모두 보기`}</button>` : ''}<button type="button" class="text-btn ib" title="질문 공유하기" data-daily="share">${ib('share', '질문 공유하기')}</button></div></div>`;
    const input = box.querySelector('[name=body]');
    if (input) input.value = draft;
  }
  async function load() {
    const now = ++turn;
    if (state.user && !state.profile) { data = null; render(); return; }
    try { const r = await api('daily', { date }); if (now === turn) { data = r; render(); } }
    catch (e) { if (now !== turn) return; if (date) { date = ''; notice(cleanError(e)); load(); } else { data = null; render(); } }
  }
  box.addEventListener('click', async (event) => {
    const b = event.target.closest('[data-daily]');
    if (!b) return;
    const kind = b.dataset.daily;
    try {
      if (kind === 'prev' || kind === 'next') { const to = shift(data.date, kind === 'prev' ? -1 : 1); date = to >= data.today ? '' : to; all = false; await load(); }
      else if (kind === 'all') { all = !all; render(); }
      else if (kind === 'amen') { if (!requireUser()) return; b.disabled = true; await api('amen', { id: data.id, commentId: b.dataset.id, on: b.getAttribute('aria-pressed') !== 'true' }); await load(); }
      else if (kind === 'remove') { if (!confirm('내 나눔을 지울까요?')) return; await api('deleteComment', { id: data.id, commentId: b.dataset.id }); await load(); }
      else if (kind === 'share') {
        const text = `${data.text} (${data.ref})\n\n${data.question}`, url = location.origin + '/';
        if (navigator.share) await navigator.share({ title: '오늘의 나눔', text, url }).catch((e) => { if (e.name !== 'AbortError') throw e; });
        else { await navigator.clipboard.writeText(text + '\n' + url); notice('말씀과 질문을 복사했습니다.'); }
      }
    } catch (e) { b.disabled = false; notice(cleanError(e)); }
  });
  box.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.target, btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try { await api('dailyWrite', { body: form.elements.body.value, date: data.date }); form.reset(); notice('나눠주셔서 고마워요.'); await load(); }
    catch (e) { btn.disabled = false; notice(cleanError(e)); if (['functions/failed-precondition', 'functions/already-exists'].includes(e.code)) load(); }
  });
  return load;
}
