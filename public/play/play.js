// 학생 참여 화면. 로그인·분석 도구를 쓰지 않으려고 Firebase SDK 없이 서버 함수만 호출합니다.
import { esc, toast, helpBox, noteCards, boardRows, optionLetter } from '/group/ui.js';
import { teamPicker, missionScreen, bingoResult } from '/group/bingo.js';

const ENDPOINT = 'https://asia-northeast3-church-399cb.cloudfunctions.net/youthGroup';
const STORE = 'youthPlay';
const app = document.getElementById('app');
const state = { token: '', view: null, drawn: '', timer: null, busy: false, help: false, cell: null };
const load = () => { try { return JSON.parse(sessionStorage.getItem(STORE)) || {}; } catch { return {}; } };
const save = (value) => { try { value ? sessionStorage.setItem(STORE, JSON.stringify(value)) : sessionStorage.removeItem(STORE); } catch {} };

async function api(action, data = {}) {
  let response, body;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { action, ...data } }) });
    body = await response.json();
  } catch { throw Object.assign(new Error('인터넷 연결을 확인해주세요.'), { offline: true }); }
  if (body.error) throw Object.assign(new Error(body.error.message || '잠시 후 다시 시도해주세요.'), { status: body.error.status });
  return body.result;
}

function joinScreen(message = '') {
  clearTimeout(state.timer);
  Object.assign(state, { token: '', view: null, drawn: '', help: false, cell: null });
  const code = (new URL(location.href).searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  document.body.classList.add('play-page');
  app.innerHTML = `<div><img class="play-logo" src="/icons/mark.svg" alt="크리스천 커뮤니티"><form class="account-panel play-card" id="joinForm">
    <h1>모임 참여하기</h1>
    ${message ? `<p class="group-alert" role="alert">${esc(message)}</p>` : ''}
    <label class="field"><span>모임 코드</span><input class="input code-input" name="code" value="${esc(code)}" maxlength="6" autocomplete="off" autocapitalize="characters" required></label>
    <label class="field"><span>별명</span><input class="input" name="name" maxlength="12" autocomplete="off" placeholder="예: 별이" required></label>
    <p class="helper-note">가입하지 않아도 됩니다. 실명이나 연락처 대신 별명을 적어주세요.</p>
    <button class="primary-btn" type="submit">참여하기</button>
    <a class="text-btn" href="/community-policy.html">개인정보 안내</a></form></div>`;
  app.querySelector(code ? '[name=name]' : '[name=code]').focus();
}

function questionScreen(v) {
  const q = v.quiz.question, s = v.quiz.solution;
  const chosen = load().chosen?.[v.quiz.index];
  return `<div class="play-top"><span>${v.quiz.index + 1} / ${v.quiz.total}</span><strong>${v.me.score}점</strong></div>
    <h1 class="play-question">${esc(q.question)}</h1>
    <div class="quiz-options">${q.options.map((o, i) => `<button type="button" class="quiz-option${s?.answer === i ? ' correct' : ''}${chosen === i ? ' chosen' : ''}" data-answer="${i}" ${v.me.answered || s ? 'disabled' : ''}><b>${optionLetter(i)}</b><span>${esc(o)}</span></button>`).join('')}</div>
    ${s ? `<div class="account-panel solution"><strong>${chosen === s.answer ? '맞혔어요!' : `정답은 ${optionLetter(s.answer)}`}</strong><p>${esc(s.explanation)}</p><small>${esc(s.reference)}</small></div>`
      : `<p class="helper-note center">${v.me.answered ? '답을 보냈어요. 선생님이 정답을 열 때까지 기다려주세요.' : '빨리 맞힐수록 점수가 높아요.'}</p>`}`;
}
function shareScreen(v) {
  return `${v.bingo ? bingoResult(v) : `<section class="account-panel center"><span class="overline">퀴즈 결과</span><h1>${v.me.rank}등 · ${v.me.score}점</h1><div class="board">${boardRows(v.quiz.board)}</div></section>`}
    <section class="account-panel word-card"><span class="overline">오늘의 말씀</span><h2>${esc(v.passage)}</h2><p>${esc(v.question)}</p></section>
    <div id="helpArea">${state.help ? helpBox() : ''}</div>
    ${v.notesLeft ? `<form class="account-panel" id="noteForm">
      <div class="choice-row" role="radiogroup" aria-label="종류"><label><input type="radio" name="kind" value="reflection" checked><span>나눔</span></label><label><input type="radio" name="kind" value="prayer"><span>기도제목</span></label></div>
      <label class="field"><span class="sr-only">내용</span><textarea class="input" name="body" maxlength="300" minlength="2" rows="3" required placeholder="한 줄이어도 괜찮아요."></textarea></label>
      <label class="field"><span>누구에게 보일까요?</span><select class="input" name="visibility"><option value="group">함께한 친구들과 선생님</option>${v.teacherNotes ? '<option value="teachers">선생님들께만</option>' : ''}</select></label>
      <button class="primary-btn" type="submit">남기기 (${v.notesLeft}개 남음)</button></form>` : '<p class="helper-note center">소중한 나눔 고마워요.</p>'}
    <section><h2 class="group-heading">친구들의 나눔</h2><div id="noteList">${noteCards(v.notes)}</div></section>`;
}
function draw(v) {
  document.body.classList.remove('play-page');
  state.view = v;
  const head = `<header class="play-head"><span>${esc(v.groupName || '')}</span><strong>${esc(v.title)}</strong></header>`;
  // 나눔을 쓰는 동안에는 폼을 다시 그리지 않고 목록만 바꿉니다.
  const key = JSON.stringify(v.status === 'share' ? [v.status, v.notesLeft, v.teacherNotes, state.help] : [v, state.cell]);
  if (key !== state.drawn) {
    state.drawn = key;
    if (v.bingo && v.status === 'lobby') app.innerHTML = head + teamPicker(v);
    else if (v.status === 'bingo') {
      const open = app.querySelector('details')?.open, focus = document.activeElement?.dataset.cell;
      app.innerHTML = head + missionScreen(v, state.cell);
      if (open) app.querySelector('details').open = true;
      if (focus) app.querySelector(`[data-cell="${focus}"]`)?.focus({ preventScroll: true });
    } else if (v.status === 'lobby') app.innerHTML = head + `<section class="account-panel center"><h1>${esc(v.name)}님, 반가워요!</h1><p>선생님이 시작하면 문제가 나타납니다.</p><strong class="big-count">${v.players}명</strong><p>함께하고 있어요</p></section>`;
    else if (v.status === 'quiz' && v.quiz.question) app.innerHTML = head + questionScreen(v);
    else if (v.status === 'share') app.innerHTML = head + shareScreen(v);
    else if (v.status === 'closed') { save(null); app.innerHTML = head + '<section class="account-panel center"><h1>오늘도 함께해서 좋았어요</h1><p>모임이 끝났습니다. 다음에 또 만나요!</p><a class="primary-btn" href="/">처음으로</a></section>'; }
  } else if (v.status === 'share') {
    document.getElementById('noteList').innerHTML = noteCards(v.notes);
  }
}
async function poll() {
  clearTimeout(state.timer);
  const token = state.token;
  if (!token) return;
  if (!state.busy && !document.hidden) {
    try {
      const { view } = await api('playGet', { token });
      if (token !== state.token) return;
      if (!state.busy) draw(view);
      if (view.status === 'closed') return;
    } catch (error) {
      if (token !== state.token) return;
      if (error.status === 'UNAUTHENTICATED') {
        save(null);
        // 참여하던 중에 모임이 끝나면 참가 정보도 지워지므로 마침 화면을 보여줍니다.
        if (state.view) draw({ ...state.view, status: 'closed' }); else joinScreen(error.message);
        state.token = '';
        return;
      }
    }
  }
  clearTimeout(state.timer);
  state.timer = setTimeout(poll, state.view?.status === 'share' ? 5000 : 2500);
}
async function act(button, run) {
  if (state.busy) return;
  state.busy = true;
  if (button) button.disabled = true;
  try { await run(); }
  catch (error) { toast(error.message); state.drawn = state.view?.status === 'share' ? state.drawn : ''; if (button) button.disabled = false; }
  finally { state.busy = false; if (state.token) poll(); }
}

app.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target, button = form.querySelector('[type=submit]');
  if (form.id === 'joinForm') act(button, async () => {
    const result = await api('playJoin', { code: form.elements.code.value, name: form.elements.name.value });
    state.token = result.token; save({ token: result.token, chosen: {} }); draw(result.view);
  });
  if (form.id === 'noteForm') act(button, async () => {
    const result = await api('playNote', { token: state.token, kind: form.elements.kind.value, body: form.elements.body.value, visibility: form.elements.visibility.value });
    state.help = state.help || result.help; state.drawn = ''; draw(result.view);
    if (!result.help) toast('남겼어요.');
    else document.getElementById('helpArea').scrollIntoView({ block: 'center' });
  });
});
app.addEventListener('click', (event) => {
  const cell = event.target.closest('[data-cell]'), team = event.target.closest('[data-team]'), mission = event.target.closest('[data-mission]');
  if (cell) { state.cell = Number(cell.dataset.cell); draw(state.view); return; }
  if (team) act(team, async () => draw((await api('playTeam', { token: state.token, team: Number(team.dataset.team) })).view));
  if (mission) act(mission, async () => {
    draw((await api('playMission', { token: state.token, cell: Number(mission.dataset.mission) })).view);
    toast('선생님께 확인을 요청했어요.');
  });
  const button = event.target.closest('[data-answer]');
  if (!button) return;
  const index = state.view.quiz.index, selected = Number(button.dataset.answer);
  act(null, async () => {
    app.querySelectorAll('[data-answer]').forEach((b) => { b.disabled = true; });
    const stored = load();
    const result = await api('playAnswer', { token: state.token, index, selected });
    save({ ...stored, chosen: { ...stored.chosen, [index]: selected } });
    draw(result.view);
  });
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.token) poll(); });

state.token = load().token || '';
const linked = new URL(location.href).searchParams.get('code');
if (state.token) poll().then(() => { if (!state.view && state.token) app.innerHTML = '<p class="empty-state">다시 연결하고 있습니다.</p>'; });
else joinScreen(linked === '' ? '모임 코드를 입력해주세요.' : '');
