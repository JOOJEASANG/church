/** 출석체크와 성경읽기 화면 */
import { esc, toast, iconLabel } from '/group/ui.js';
import { readingHtml, recentMarks } from '/group/reading.js';

const PLANS = [['마가복음 16일', '마가복음', '마가복음', 1], ['요한복음 21일', '요한복음', '요한복음', 1], ['잠언 31일', '잠언', '잠언', 1], ['시편 50일', '시편', '시편', 3], ['신약 87일', '마태복음', '요한계시록', 3], ['성경 전체 298일', '창세기', '요한계시록', 4]];
const MARKS = [['here', '출석'], ['late', '지각'], ['away', '결석']];
const dayName = (d) => { const [, m, day] = d.split('-').map(Number); return `${m}월 ${day}일 (${'일월화수목금토'[new Date(d).getUTCDay()]})`; };

export function careScreens({ api, app, state, show, button }) {
  let data = null, person = null, tab = 'attend', edits = {};
  const send = (action, extra = {}) => api(action, { groupId: data?.id || state.group.id, ...extra });
  const dirty = () => state.screen === 'care' && Object.keys(edits).length > 0;
  const canLeave = () => !dirty() || confirm('저장하지 않은 출석이 있습니다. 저장하지 않고 넘어갈까요?');
  const page = (html) => {
    const y = state.screen === 'care' ? scrollY : 0, open = Boolean(app.querySelector('.read-all[open]')) && state.screen === 'care';
    show('care', html);
    if (open) app.querySelector('.read-all')?.setAttribute('open', '');
    scrollTo(0, y);
  };
  const historyHtml = (rows = []) => rows.length ? `<section class="account-panel"><h2>지난 읽기표</h2><ul class="care-list">${rows.map(r=>`<li><b>${esc(r.title)}</b><small>${esc(r.start)} · ${r.done == null ? r.total+'일 과정' : r.done+' / '+r.total+'일 읽음'}</small></li>`).join('')}</ul></section>` : '';
  const head = (title) => `<div class="page-intro"><span class="overline">${esc(data.name)}</span><h1>${title}</h1></div>`;
  const planKey = (plan) => ({ title: plan.title, start: plan.start, revision: plan.revision });
  const readAttrs = (i, on) => `data-do="careMark" data-index="${i}" data-on="${on ? 1 : ''}"`;

  function draw(next) {
    data = next; person = null; edits = {};
    if (!data.teacher) {
      page(`${head('성경읽기')}<section class="account-panel">${readingHtml(data.plan, data.mine?.done || [], readAttrs)}</section>
        ${data.mine ? `<section class="account-panel"><h2>내 출석</h2>${recentMarks(data.mine.attendance)}</section>`+historyHtml(data.mine.history) : ''}<div class="group-actions">${button('공동체로 돌아가기', 'backToGroup')}</div>`);
      return;
    }
    const tabs = [['attend', '출석'], ['read', '성경읽기'], ['people', '명단']].map(([key, label]) => `<button type="button" data-do="careTab" data-tab="${key}" aria-pressed="${key === tab}">${label}</button>`).join('');
    page(`${head('출석과 성경읽기')}<div class="care-tabs" role="group" aria-label="보기 선택">${tabs}</div>${{ attend, read, people }[tab]()}<div class="group-actions">${button('공동체로 돌아가기', 'backToGroup')}</div>`);
  }
  const empty = () => `<section class="account-panel center"><h2>먼저 명단을 만들어주세요</h2><p>가입하지 않은 학생도 이름만 적으면 됩니다.</p>${button('명단 만들기', 'careTab', { tab: 'people' }, 'primary-btn')}</section>`;
  function attend() {
    if (!data.people.length) return empty();
    const away = data.people.filter((p) => p.missed >= 2);
    return `${away.length ? `<p class="group-alert"><b>안부를 전해볼까요?</b> ${away.map((p) => `${esc(p.name)} (${p.missed}번 연속 결석)`).join(', ')}</p>` : ''}
      <section class="account-panel"><label class="field"><span>출석한 날</span><input class="input" type="date" id="careDate" value="${data.date}" max="${data.today}"></label>
        <div class="group-actions care-tools"><strong id="careCount"></strong>${button('남은 사람 모두 출석', 'careAll')}</div>
        <ul class="care-list">${data.people.map((p) => `<li><b>${esc(p.name)}</b><span class="mark-pick" role="group" aria-label="${esc(p.name)} 출석">${MARKS.map(([key, label]) => `<button type="button" class="mark-${key}" data-do="careSet" data-id="${esc(p.id)}" data-mark="${key}" aria-pressed="${data.marks[p.id] === key}">${label}</button>`).join('')}</span></li>`).join('')}</ul>
        <div class="group-actions care-save">${button('출석 저장', 'careSave', {}, 'primary-btn')}${Object.keys(data.marks).length ? button('이날 기록 지우기', 'careClear', {}, 'text-btn') : ''}</div></section>
      ${data.days.length ? `<section class="account-panel"><h2>지난 출석</h2><div class="care-days">${data.days.map((d) => `<button type="button" data-do="careDay" data-date="${d.date}"><span>${dayName(d.date)}</span><b>${d.here} / ${d.total}명</b></button>`).join('')}</div></section>` : ''}`;
  }
  function read() {
    const p = data.plan, total = p?.parts.length || 0;
    return `${p ? `<section class="account-panel"><div class="section-head"><div><h2>${esc(p.title)}</h2><p>${p.now < 0 ? `${dayName(p.start)}에 시작해요` : p.ended ? '읽기표의 마지막 날이 지났어요' : `오늘은 ${esc(p.parts[p.now])}`}</p></div>${button('다 함께 끝내기', 'carePlanEnd', {}, 'text-btn')}</div>
        ${data.people.length ? `<ul class="care-list">${data.people.map((x) => `<li><button type="button" class="read-person" data-do="carePerson" data-id="${esc(x.id)}"><b>${esc(x.name)}</b><span class="read-bar"><i style="width:${Math.round(x.done / total * 100)}%"></i></span><small>${x.done} / ${total}일${x.now && !p.ended ? ' · 오늘 읽음' : ''}</small></button></li>`).join('')}</ul><p class="helper-note">이름을 누르면 대신 표시하거나, 학생에게 줄 개인 링크를 만들 수 있어요.</p>` : `<p>아직 명단이 없어요.</p>${button('명단 만들기', 'careTab', { tab: 'people' }, 'primary-btn')}`}</section>
        <section class="account-panel"><h2>나의 성경읽기</h2>${readingHtml(p, data.mine?.done || [], readAttrs)}</section>` : ''}
      <details class="account-panel"${p ? '' : ' open'}><summary><b>${p ? '새 읽기표로 바꾸기' : '함께 읽을 성경 정하기'}</b></summary>
        <div class="choice-row" role="group" aria-label="추천 읽기표">${PLANS.map((x, i) => button(x[0], 'carePreset', { index: i })).join('')}</div>
        <form data-form="carePlan"><label class="field"><span>읽기표 이름</span><input class="input" name="title" minlength="2" maxlength="40" required value="${PLANS[0][0]}"></label>
        <div class="group-columns">${[['from', '처음 책'], ['to', '마지막 책']].map(([name, label]) => `<label class="field"><span>${label}</span><select class="input" name="${name}">${data.books.map((b) => `<option${b === '마가복음' ? ' selected' : ''}>${b}</option>`).join('')}</select></label>`).join('')}
        <label class="field"><span>하루 분량</span><select class="input" name="perDay">${Array.from({ length: 10 }, (_, i) => `<option value="${i + 1}">${i + 1}장</option>`).join('')}</select></label><label class="field"><span>시작하는 날</span><input class="input" type="date" name="start" value="${data.today}" required></label></div>
        <button class="primary-btn" type="submit">이 읽기표로 시작</button></form></details>${historyHtml(data.archivedPlans)}`;
  }
  function people() {
    return `<section class="account-panel"><h2>명단에 넣기</h2><form data-form="careAdd"><label class="field"><span>이름이나 별명 (한 줄에 한 명)</span><textarea class="input" name="names" rows="4" required placeholder="하늘&#10;별이"></textarea></label><label class="field"><span><input type="checkbox" name="confirmed" required> 본인 또는 필요한 보호자 동의를 확인했습니다.</span></label><div class="group-actions"><button class="primary-btn" type="submit">명단에 넣기</button>${button('가입한 멤버 불러오기', 'careImport')}</div></form>
      <p class="helper-note">만 14세 미만 학생은 보호자에게 알리고 동의를 받은 뒤 넣어주세요. 연락처나 생년월일은 적지 마세요.</p></section>
      ${data.people.length ? `<section class="account-panel"><h2>${data.people.length}명</h2><ul class="care-list">${data.people.map((p) => `<li><span><b>${esc(p.name)}</b> <small>출석 ${p.here + p.late} · 결석 ${p.away}${p.linked ? ' · 가입 멤버' : ''}</small></span><span class="group-actions">${[['pen', '이름 고치기', 'careRename'], ['remove', '명단에서 빼기', 'careRemove']].map(([icon, label, act]) => `<button type="button" class="text-btn ib" title="${label}" data-do="${act}" data-id="${esc(p.id)}" data-name="${esc(p.name)}">${iconLabel(icon, label)}</button>`).join('')}</span></li>`).join('')}</ul></section>` : ''}`;
  }
  function drawPerson(p) {
    person = p;
    page(`${head(`${esc(p.name)}님`)}<section class="account-panel"><h2>성경읽기</h2>${readingHtml(p.plan, p.done, readAttrs)}</section><section class="account-panel"><h2>출석</h2>${recentMarks(p.attendance)}</section>
      <section class="account-panel"><h2>개인 링크</h2><p>가입하지 않아도 이 링크로 자기 읽기표를 열고 직접 표시할 수 있어요. 새 링크는 90일간 유효하며 다른 사람에게 보내지 마세요.</p>${p.hasLink ? `<p class="helper-note">만료: ${new Date(p.linkExpiresAt).toLocaleDateString('ko-KR')}</p>` : ''}<div class="group-actions">${button(p.hasLink?'링크 다시 발급':'개인 링크 만들기', 'careLink', { id: p.id }, 'primary-btn')}${p.hasLink?button('링크 사용 중지','careRevokeLink',{id:p.id},'outline-btn'):''}</div></section>${historyHtml(p.history)}
      <div class="group-actions">${button('목록으로', 'care')}</div>`);
  }
  const marks = () => ({ ...data.marks, ...edits });
  function paint() {
    const now = marks();
    app.querySelectorAll('[data-do=careSet]').forEach((b) => b.setAttribute('aria-pressed', String(now[b.dataset.id] === b.dataset.mark)));
    count();
  }
  function count() {
    const box = document.getElementById('careCount'), all = Object.values(marks()).filter(Boolean);
    if (box) box.textContent = `${data.people.length}명 중 ${all.filter((m) => m !== 'away').length}명 왔어요${dirty() ? ' · 저장 전' : ''}`;
  }
  const refresh = (next) => { draw(next); count(); };
  const openDay = async (date) => {
    if (!canLeave()) { const input = document.getElementById('careDate'); if (input) input.value = data.date; return; }
    refresh(await send('careView', { date }));
  };
  app.addEventListener('change', (event) => { if (event.target.id === 'careDate' && event.target.value) openDay(event.target.value).catch((e) => { toast(e.message); event.target.value = data.date; }); });
  addEventListener('beforeunload', (event) => { if (dirty()) event.preventDefault(); });

  const actions = {
    care: async () => { if (data?.id !== state.group.id) { data = null; tab = 'attend'; } refresh(await send('careView')); scrollTo(0, 0); },
    careTab: (d) => { if (!canLeave()) return; tab = d.tab; refresh(data); },
    careSet: (d) => { const next = marks()[d.id] === d.mark ? null : d.mark; if ((data.marks[d.id] || null) === next) delete edits[d.id]; else edits[d.id] = next; paint(); },
    careAll: () => { const now = marks(); data.people.forEach((p) => { if (!now[p.id]) edits[p.id] = 'here'; }); paint(); },
    careSave: async () => {
      if (!dirty()) { toast('바뀐 출석이 없습니다.'); return; }
      refresh(await send('careAttend', { date: data.date, marks: edits })); toast('출석을 저장했습니다.');
    },
    careClear: async () => { if (confirm(`${dayName(data.date)} 출석 기록을 모두 지울까요?`)) { refresh(await send('careClearDay', { date: data.date })); toast('기록을 지웠습니다.'); } },
    careDay: (d) => openDay(d.date),
    careImport: async () => {
      const matches = {}, used = new Set();
      for (const m of data.unlinkedMembers || []) {
        const same = data.people.filter(p => !p.linked && p.name === m.name && !used.has(p.id));
        const unique = (data.unlinkedMembers || []).filter(x => x.name === m.name).length === 1;
        if (same.length === 1 && unique && confirm(m.name + ' 회원이 기존 명단의 같은 분인지 확인해주세요. 확인하면 기존 출석 기록을 이 회원과 연결합니다. 취소하면 별도 명단을 만듭니다.')) {
          matches[m.uid] = same[0].id; used.add(same[0].id);
        }
      }
      refresh(await send('careImport',{matches})); toast('가입한 멤버를 명단에 넣었습니다.');
    },
    careRename: async (d) => { const name = prompt('새 이름이나 별명을 적어주세요.', d.name); if (name) refresh(await send('careRename', { person: d.id, name })); },
    careRemove: async (d) => { if (confirm(`${d.name}님을 명단에서 뺄까요? 출석과 성경읽기 기록도 지워집니다.`)) refresh(await send('careRemove', { person: d.id })); },
    carePreset: (d) => { const f = app.querySelector('[data-form=carePlan]'), [title, from, to, perDay] = PLANS[Number(d.index)]; Object.entries({ title, from, to, perDay }).forEach(([k, v]) => { f.elements[k].value = v; }); },
    carePlanEnd: async () => { if (confirm('이 읽기표를 끝낼까요? 완료된 읽기표는 지난 기록에 보관됩니다.')) refresh(await send('carePlanEnd')); },
    carePerson: async (d) => { drawPerson(await send('carePerson', { person: d.id })); scrollTo(0, 0); },
    careMark: async (d) => {
      const plan = person ? person.plan : data.plan, body = { index: Number(d.index), on: d.on === '1', ...planKey(plan) };
      if (person) drawPerson(await send('careRead', { person: person.id, ...body })); else refresh(await send('careRead', body));
    },
    careRevokeLink: async (d) => { if(confirm('이 개인 링크를 사용 중지할까요?')) { drawPerson(await send('careRevokeLink',{person:d.id})); toast('링크를 사용 중지했습니다.'); } },
    careLink: async (d) => {
      const link = await send('careLink', { person: d.id });
      show('care', `<section class="account-panel center"><h1>${esc(link.name)}님의 읽기표</h1><p>본인 폰 카메라로 찍거나, 링크를 복사해 본인에게만 보내주세요. 링크는 90일 동안 사용할 수 있습니다.</p><img class="host-qr" src="${esc(link.image)}" alt="개인 읽기표 QR코드"><div class="group-actions">${button('링크 복사', 'copy', { text: link.url }, 'primary-btn')}${button('돌아가기', 'carePerson', { id: d.id })}</div></section>`);
    }
  };
  const forms = {
    careAdd: async ({ names, confirmed }) => { refresh(await send('careAdd', { names, confirmed: confirmed === 'on' })); toast('명단에 넣었습니다.'); },
    carePlan: async (v) => { if (data.plan && !confirm('새 읽기표로 바꾸면 지금까지의 읽기 기록은 지난 읽기표에 보관됩니다. 바꿀까요?')) return; refresh(await send('carePlan', v)); toast('함께 읽기를 시작해요!'); }
  };
  return { actions, forms, canLeave };
}
