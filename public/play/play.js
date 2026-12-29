// 멤버 참여 화면. 로그인·분석 도구를 쓰지 않으려고 Firebase SDK 없이 서버 함수만 호출합니다.
import { esc, toast, helpBox, noteCards, boardRows, optionLetter } from '/group/ui.js';
import { teamPicker, missionScreen, bingoResult } from '/group/bingo.js';
import { GAMES, gameResult, syncClock, drawKey } from '/group/games.js';

const ENDPOINT = 'https://asia-northeast3-church-399cb.cloudfunctions.net/youthGroup';
const STORE = 'youthPlay';
const app = document.getElementById('app');
const state = { token: '', view: null, drawn: '', timer: null, busy: false, help: false, cell: null, code: '', find: '', order: [], peek: false };
// 보물찾기 QR처럼 새 창에서 열어도 이어지도록 이 기기에 참가 정보를 둡니다. 모임이 끝나면 지웁니다.
const KEEP = 16 * 24 * 60 * 60 * 1000;
const rooms = () => { try { const all = JSON.parse(localStorage.getItem(STORE)) || {}; return Object.fromEntries(Object.entries(all).filter(([, r]) => r?.token && Date.now() - r.at < KEEP)); } catch { return {}; } };
const load = () => rooms()[state.code] || {};
function save(value) {
  const all = rooms();
  if (value) all[state.code] = { ...value, at: Date.now() }; else delete all[state.code];
  try { localStorage.setItem(STORE, JSON.stringify(all)); } catch {}
}
async function api(action, data = {}) {
  let response, body;
  try {
    response = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { action, ...data } }) });
    body = await response.json();
  } catch { throw Object.assign(new Error('인터넷 연결을 확인해주세요.'), { offline: true }); }
  if (body.error) throw Object.assign(new Error(body.error.message || '잠시 후 다시 시도해주세요.'), { status: body.error.status });
  return body.result;
}

const linkCode = () => (new URL(location.href).searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
function joinScreen(message = '') {
  clearTimeout(state.timer);
  Object.assign(state, { token: '', view: null, drawn: '', help: false, cell: null, order: [] });
  const code = linkCode(), kept = Object.entries(rooms());
  document.body.classList.add('play-page');
  app.innerHTML = `<div><img class="play-logo" src="/icons/mark.svg" alt="크리스천 커뮤니티"><form class="account-panel play-card" id="joinForm">
    <h1>모임 참여하기</h1>
    ${message ? `<p class="group-alert" role="alert">${esc(message)}</p>` : ''}
    <label class="field"><span>모임 코드</span><input class="input code-input" name="code" value="${esc(code)}" maxlength="6" autocomplete="off" autocapitalize="characters" required></label>
    <label class="field"><span>별명</span><input class="input" name="name" maxlength="12" autocomplete="off" placeholder="예: 별이" required></label>
    <p class="helper-note">가입하지 않아도 됩니다. 실명이나 연락처 대신 별명을 적어주세요.</p>
    <button class="primary-btn" type="submit">참여하기</button>
    ${kept.length ? `<div class="room-list"><span>이어서 참여하기</span>${kept.map(([c, r]) => `<button type="button" data-room="${esc(c)}"><b>${esc(r.title || '모임')}</b><small>${esc(r.name || '')} · ${esc(c)}</small></button>`).join('')}</div>` : ''}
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
      : `<p class="helper-note center">${v.me.answered ? '답을 보냈어요. 리더가 정답을 열 때까지 기다려주세요.' : '빨리 맞힐수록 점수가 높아요.'}</p>`}`;
}
function shareScreen(v) {
  return `${v.game ? gameResult(v) : v.bingo ? bingoResult(v) : `<section class="account-panel center"><span class="overline">퀴즈 결과</span><h1>${v.me.rank}등 · ${v.me.score}점</h1><div class="board">${boardRows(v.quiz.board)}</div></section>`}
    <section class="account-panel word-card"><span class="overline">오늘의 말씀</span><h2>${esc(v.passage)}</h2><p>${esc(v.question)}</p></section>
    <div id="helpArea">${state.help ? helpBox() : ''}</div>
    ${v.notesLeft ? `<form class="account-panel" id="noteForm">
      <div class="choice-row" role="radiogroup" aria-label="종류"><label><input type="radio" name="kind" value="reflection" checked><span>나눔</span></label><label><input type="radio" name="kind" value="prayer"><span>기도제목</span></label></div>
      <label class="field"><span class="sr-only">내용</span><textarea class="input" name="body" maxlength="300" minlength="2" rows="3" required placeholder="한 줄이어도 괜찮아요."></textarea></label>
      <label class="field"><span>누구에게 보일까요?</span><select class="input" name="visibility"><option value="group">함께한 친구들과 리더</option>${v.teacherNotes ? '<option value="teachers">리더들에게만</option>' : ''}</select></label>
      <button class="primary-btn" type="submit">남기기 (${v.notesLeft}개 남음)</button></form>` : '<p class="helper-note center">소중한 나눔 고마워요.</p>'}
    <section><h2 class="group-heading">친구들의 나눔</h2><div id="noteList">${noteCards(v.notes)}</div></section>`;
}
function draw(v) {
  document.body.classList.remove('play-page');
  state.view = v;
  const head = `<header class="play-head"><span>${esc(v.groupName || '')}</span><strong>${esc(v.title)}</strong></header>`;
  // 나눔을 쓰는 동안에는 폼을 다시 그리지 않고 목록만 바꿉니다.
  const key = drawKey(v.status === 'share' ? [v.status, v.notesLeft, v.teacherNotes, state.help] : [v, state.cell, state.order, state.peek]);
  if (key !== state.drawn) {
    state.drawn = key;
    if (v.bingo && v.status === 'lobby') app.innerHTML = head + teamPicker(v);
    else if (v.status === 'lobby' && v.teams?.length) app.innerHTML = head + teamPicker({ name: v.name, bingo: { team: v.team, teams: v.teams } });
    else if (v.status === 'game') {
      // 조원이 조각을 찾아 화면이 바뀌어도 적던 코드는 남깁니다.
      const old = document.getElementById('findCode'), typed = old?.value, focused = old && document.activeElement === old, order = document.activeElement?.dataset.order;
      app.innerHTML = head + GAMES[v.type].play(v, state);
      const input = document.getElementById('findCode');
      if (input && typed) input.value = typed;
      if (input && focused) input.focus({ preventScroll: true });
      if (order) app.querySelector(`[data-order="${CSS.escape(order)}"]`)?.focus({ preventScroll: true });
    } else if (v.status === 'bingo') {
      const open = app.querySelector('details')?.open, focus = document.activeElement?.dataset.cell;
      app.innerHTML = head + missionScreen(v, state.cell);
      if (open) app.querySelector('details').open = true;
      if (focus) app.querySelector(`[data-cell="${focus}"]`)?.focus({ preventScroll: true });
    } else if (v.status === 'lobby') app.innerHTML = head + `<section class="account-panel center"><h1>${esc(v.name)}님, 반가워요!</h1><p>리더가 시작할 때까지 기다려주세요.</p><strong class="big-count">${v.players}명</strong><p>함께하고 있어요</p></section>`;
    else if (v.status === 'quiz' && v.quiz.question) app.innerHTML = head + questionScreen(v);
    else if (v.status === 'share') app.innerHTML = head + shareScreen(v);
    else if (v.status === 'closed') { save(null); app.innerHTML = head + '<section class="account-panel center"><h1>오늘도 함께해서 좋았어요</h1><p>모임이 끝났습니다. 다음에 또 만나요!</p><a class="primary-btn" href="/">처음으로</a></section>'; }
  } else if (v.status === 'share') {
    document.getElementById('noteList').innerHTML = noteCards(v.notes);
  }
  syncClock(v.game);
}
let pollBusy=false,pollDelay=0;
async function poll() {
  clearTimeout(state.timer);
  const token=state.token;
  if(!token||document.hidden||pollBusy)return;
  pollBusy=true;
  try {
    if(!state.busy){
      const {view}=await api('playGet',{token});
      if(token!==state.token)return;
      if(!state.busy)draw(view);
      pollDelay=0;
      if(view.status==='closed'){state.token='';return;}
    }
  } catch(error){
    if(token!==state.token)return;
    if(error.status==='UNAUTHENTICATED'){
      save(null);if(state.view)draw({...state.view,status:'closed'});else joinScreen(error.message);
      state.token='';return;
    }
    pollDelay=Math.min(30000,Math.max(5000,pollDelay*2));
  } finally{
    pollBusy=false;
    if(state.token&&!document.hidden)state.timer=setTimeout(poll,pollDelay||(['lobby','share'].includes(state.view?.status)?5000:2500));
  }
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
    const code = form.elements.code.value.trim().toUpperCase();
    const result = await api('playJoin', { code, name: form.elements.name.value });
    Object.assign(state, { code, token: result.token });
    save({ token: result.token, title: result.view.title, name: result.view.name, chosen: {} });
    history.replaceState(null, '', '/play/?code=' + code);
    draw(result.view); await useFind();
  });
  if (form.id === 'findForm') act(button, async () => { const code = form.elements.code.value; await game({ act: 'find', code }); const input = document.getElementById('findCode'); if (input) input.value = ''; toast('조각을 찾았어요!'); });
  if (form.id === 'noteForm') act(button, async () => {
    const result = await api('playNote', { token: state.token, kind: form.elements.kind.value, body: form.elements.body.value, visibility: form.elements.visibility.value });
    state.help = state.help || result.help; state.drawn = ''; draw(result.view);
    if (!result.help) toast('남겼어요.');
    else document.getElementById('helpArea').scrollIntoView({ block: 'center' });
  });
});
const game = async (data) => draw((await api('playGame', { token: state.token, ...data })).view);
/** QR로 들어온 조각을 한 번만 보냅니다. */
async function useFind() {
  const code = state.find;
  if (!code) return;
  state.find = '';
  history.replaceState(null, '', '/play/?code=' + state.code);
  await game({ act: 'find', code });
  toast('조각을 찾았어요!');
}
app.addEventListener('click', (event) => {
  const room = event.target.closest('[data-room]'), piece = event.target.closest('[data-order]'), move = event.target.closest('[data-act]');
  if (event.target.closest('[data-peek]')) { state.peek = !state.peek; draw(state.view); return; }
  if (room) { resume(room.dataset.room); return; }
  if (piece) { const c = piece.dataset.order; state.order = state.order.includes(c) ? state.order.filter((x) => x !== c) : [...state.order, c]; draw(state.view); return; }
  if (move) { act(move, () => game({ ...move.dataset, ...(move.dataset.act === 'order' ? { codes: state.order } : {}) })); return; }
  const cell = event.target.closest('[data-cell]'), team = event.target.closest('[data-team]'), mission = event.target.closest('[data-mission]');
  if (cell) { state.cell = Number(cell.dataset.cell); draw(state.view); return; }
  if (team) act(team, async () => draw((await api('playTeam', { token: state.token, team: Number(team.dataset.team) })).view));
  if (mission) act(mission, async () => {
    draw((await api('playMission', { token: state.token, cell: Number(mission.dataset.mission) })).view);
    toast('리더에게 확인을 요청했어요.');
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
document.addEventListener('visibilitychange', () => { if(document.hidden)clearTimeout(state.timer);else if(state.token)poll(); });

async function resume(code) {
  state.code = code; state.token = load().token;
  history.replaceState(null, '', '/play/?code=' + code);
  await poll();
  if (!state.view && state.token) app.innerHTML = '<p class="empty-state">다시 연결하고 있습니다.</p>';
  if (state.view && state.token) save({ ...load(), title: state.view.title, name: state.view.name });
  if (state.view && state.token && state.find) act(null, useFind);
}
// 리더가 보여준 "다시 연결" QR
const moved = /^#resume=(guest-[0-9a-f]{18}\.[0-9a-f]{48})$/.exec(location.hash);
if (moved && linkCode()) { state.code = linkCode(); save({ token: moved[1], title: '', name: '' }); }
const query = new URL(location.href).searchParams, kept = Object.keys(rooms());
state.find = (query.get('find') || '').slice(0, 8);
if (rooms()[linkCode()]) resume(linkCode());
else if (!query.has('code') && kept.length === 1) resume(kept[0]);
else joinScreen(query.get('code') === '' ? '모임 코드를 입력해주세요.' : state.find ? '먼저 모임에 들어오면 찾은 조각이 바로 저장돼요.' : '');
