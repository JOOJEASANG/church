import { app as firebaseApp, auth } from '/firebase-init.js';
import { onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';
import { esc, iconLabel, toast, day, helpBox, noteCards, boardRows, optionLetter } from '/group/ui.js';
import { PACKS, bingoForm, fillPack, teamNames, hostBingo, teamBoard } from '/group/bingo.js';
import { careScreens } from '/group/care.js';
import { quizPack } from '/group/quiz-pack.js';
import { GAMES, gameBoard, sheetHtml, syncClock, drawKey } from '/group/games.js';

const call = httpsCallable(getFunctions(firebaseApp, 'asia-northeast3'), 'youthGroup', { timeout: 45000 });
const app = document.getElementById('app');
const back = document.getElementById('backBtn');
const state = { screen: '', group: null, meeting: null, qr: null, timer: null, busy: false, drawn: '', nickname: '', wanted: '' };
const api = async (action, data = {}) => (await call({ action, ...data })).data;
const PRESETS = [
  { title: '걱정 대신 기도', passage: '빌립보서 4:6-7', question: '요즘 가장 크게 걱정하는 일은 무엇인가요? 그 일을 어떻게 기도로 바꿔볼까요?' },
  { title: '다시 시작하는 용기', passage: '요한복음 21:15-17', question: '베드로처럼 실수한 뒤 다시 시작했던 적이 있나요? 그때 어떤 말이 힘이 되었나요?' },
  { title: '서로의 짐 나누기', passage: '갈라디아서 6:2', question: '이번 주에 내가 덜어줄 수 있는 친구의 짐은 무엇일까요?' },
  { title: '함께라서 좋은 이유', passage: '전도서 4:9-12', question: '누군가와 함께여서 이겨낸 일이 있나요?' }
];
const DEPTS = ['구역·소그룹', '장년부', '청년부', '고등부', '중등부', '가정', '친구 모임', '연합'];
const button = (label, action, data = {}, kind = 'outline-btn') => `<button type="button" class="${kind}" data-do="${action}" ${Object.entries(data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
// 휴대폰에서는 아이콘만 보이는 버튼
const iconButton = (name, label, action, data = {}, kind = 'outline-btn', extra = '') => button(iconLabel(name, label) + extra, action, { ...data }, kind + ' ib').replace('<button ', `<button title="${esc(label)}" `);
const field = (label, name, attrs = '', value = '') => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(value)}" required ${attrs}></label>`;
function show(screen, html) {
  clearTimeout(state.timer);
  state.screen = screen; state.drawn = '';
  back.hidden = ['home', 'login'].includes(screen);
  document.body.classList.toggle('hosting', screen === 'meeting');
  app.innerHTML = html;
  scrollTo(0, 0);
}

// 즐기기 목록에서 고른 놀이는 로그인하고 돌아와도 이어서 준비합니다.
const keepWanted = (kind) => { try { if (kind) sessionStorage.setItem('newGame', kind); else sessionStorage.removeItem('newGame'); } catch {} };
function readWanted() {
  let kind = new URL(location.href).searchParams.get('new');
  if (!kind) { try { kind = sessionStorage.getItem('newGame'); } catch {} }
  keepWanted('');
  return KINDS.some(([k]) => k === kind) ? kind : '';
}
const wantedName = () => KINDS.find(([k]) => k === state.wanted)?.[1] || '';
function loginScreen() {
  state.wanted = new URL(location.href).searchParams.get('new') ? readWanted() : ''; keepWanted(state.wanted);
  show('login', `<section class="account-panel center"><h1>우리 공동체 공간</h1><p>${state.wanted ? `${wantedName()} 모임을 열려면 로그인해주세요. 로그인하면 바로 준비 화면으로 갑니다.` : '공동체를 만들거나 공동체 기도에 참여하려면 로그인해주세요.'}</p>
    <div class="group-actions"><a class="primary-btn" href="/?login=1">로그인 · 가입</a><a class="outline-btn" href="/play/">코드로 모임만 참여하기</a></div>
    <p class="helper-note">회원가입은 만 14세 이상만 할 수 있습니다. 모임 참여에는 가입이 필요 없습니다.</p></section>`);
}
async function home() {
  history.replaceState(null, '', '/group/');
  Object.assign(state, { group: null, meeting: null });
  const { groups, nickname } = await api('myGroups');
  state.nickname = nickname;
  const mine = groups.filter((g) => g.status === 'active' && g.role === 'teacher');
  if (state.wanted && mine.length === 1) { await openGroup(mine[0].id); return; }
  show('home', `<div class="page-intro"><h1>우리 공동체</h1><p>퀴즈로 웃고, 말씀으로 나누고, 서로를 위해 기도하는 공간입니다.</p></div>
    ${state.wanted ? `<p class="group-alert">${mine.length ? `<b>${wantedName()}</b>, 어느 공동체에서 할까요? 아래에서 골라주세요.` : `<b>${wantedName()}</b> 모임을 열려면 먼저 공동체를 만들어주세요. 만들면 바로 준비 화면으로 갑니다.`}</p>` : ''}
    <div class="group-list">${groups.map((g) => `<button type="button" class="play-list-card" data-do="open" data-id="${esc(g.id)}" ${g.status === 'active' ? '' : 'disabled'}><div><small>${esc(g.dept)}</small><h2>${esc(g.name)}</h2><p>${g.status === 'active' ? `${g.role === 'teacher' ? '리더' : '멤버'} · ${g.members}명` : '리더의 승인을 기다리고 있어요'}</p></div></button>`).join('') || '<p class="empty-state">아직 참여한 공동체가 없습니다.</p>'}</div>
    <div class="group-columns">
      <form class="account-panel" data-form="joinGroup"><h2>초대 코드로 들어가기</h2>${field('초대 코드 8자리', 'code', 'maxlength="8" autocomplete="off" autocapitalize="characters"')}${field('공동체에서 쓸 이름', 'displayName', 'maxlength="20"', nickname)}<button class="primary-btn" type="submit">가입 요청</button></form>
      <form class="account-panel" data-form="createGroup"><h2>공동체 만들기</h2>${field('공동체 이름', 'name', 'minlength="2" maxlength="30" placeholder="예: 새빛교회 3구역"')}<label class="field"><span>대상</span><select class="input" name="dept">${DEPTS.map((d) => `<option>${d}</option>`).join('')}</select></label>${field('공동체에서 쓸 이름', 'displayName', 'maxlength="20"', nickname)}<button class="primary-btn" type="submit">공동체 만들기</button></form>
    </div>`);
}

function prayerCard(p, g) {
  return `<article class="note${p.answeredAt ? ' answered' : ''}"><p>${esc(p.body)}</p>${p.answeredAt ? `<p class="answer"><b>응답됐어요</b> ${esc(p.answer)}</p>` : ''}
    <small>${esc(p.name)} · ${day(p.createdAt)}${p.visibility === 'teachers' ? ' · 리더에게만' : ''}</small>
    <div class="group-actions">${iconButton('pray', p.prayed ? '함께 기도했어요' : '기도할게요', 'pray', { id: p.id }, p.prayed ? 'outline-btn is-on' : 'outline-btn', `<b>${p.count}</b>`)}
    ${p.mine && !p.answeredAt ? iconButton('star', '응답됐어요', 'answerPrayer', { id: p.id }) : ''}${p.mine || g.role === 'teacher' ? iconButton('trash', '삭제', 'deletePrayer', { id: p.id }, 'text-btn') : ''}</div></article>`;
}
function memberRow(m, g) {
  const teacher = g.role === 'teacher', actions = [];
  if (teacher && !m.owner) {
    if (m.status !== 'active') actions.push(iconButton('check', '승인', 'setMember', { uid: m.uid, change: 'approve' }, 'primary-btn'));
    else if (g.owner) actions.push(m.role === 'teacher' ? button('멤버로', 'setMember', { uid: m.uid, change: 'student' }) : button('리더로', 'setMember', { uid: m.uid, change: 'teacher' }));
    if (!m.me && (m.role !== 'teacher' || g.owner)) actions.push(iconButton('remove', m.status === 'active' ? '내보내기' : '거절', 'setMember', { uid: m.uid, change: 'remove', name: m.name }, 'text-btn'));
  }
  return `<li><span><b>${esc(m.name)}</b> <small>${m.status !== 'active' ? '승인 대기' : m.role === 'teacher' ? '리더' : '멤버'}</small></span><span class="group-actions">${actions.join('')}</span></li>`;
}
function drawGroup(g, help = false) {
  state.group = g; state.meeting = null;
  history.replaceState(null, '', '/group/?id=' + encodeURIComponent(g.id));
  const teacher = g.role === 'teacher', live = g.meetings.filter((m) => m.status !== 'closed');
  const members = [...g.members].sort((a, b) => (a.status === 'active') - (b.status === 'active') || (b.role === 'teacher') - (a.role === 'teacher'));
  show('group', `<div class="page-intro"><span class="overline">${esc(g.dept)}</span><h1>${esc(g.name)}</h1><p>우리가 함께 기도한 횟수 <strong>${g.prayedTotal}번</strong></p></div>
    ${help ? helpBox() : ''}
    ${live.map((live) => `<section class="account-panel live-card"><div><span class="overline">지금 열린 모임</span><h2>${esc(live.title)}</h2><p>참여 코드 <strong>${esc(live.code)}</strong></p></div><div class="group-actions">${teacher ? button('진행 화면 열기', 'openMeeting', { id: live.id }, 'primary-btn') : ''}<a class="outline-btn" href="/play/?code=${esc(live.code)}">참여하기</a></div></section>`).join('')}
    ${teacher ? `<section class="account-panel"><div class="section-head"><div><h2>모임 열기</h2><p>퀴즈, 빙고, 보물찾기 같은 놀이로 함께 웃고, 말씀을 나눕니다.</p></div>${button('모임 준비하기', 'newMeeting', {}, 'primary-btn')}</div>
      <p>멤버 계정 초대 코드 <strong class="invite">${esc(g.inviteCode)}</strong> ${iconButton('copy', '초대 코드 복사', 'copy', { text: g.inviteCode }, 'text-btn')}</p>
      ${g.teacherNotes ? '' : '<p class="group-alert">리더가 두 명 이상이면 멤버가 "리더들에게만" 글을 보낼 수 있습니다. 함께 섬기는 리더를 초대해주세요.</p>'}</section>` : ''}
    <section class="account-panel"><div class="section-head"><div><h2>${teacher ? '출석과 성경읽기' : '성경읽기'}</h2><p>${teacher ? '명단을 만들어 출석을 체크하고, 함께 읽을 성경을 정해 살펴봅니다.' : '우리 공동체가 함께 읽는 성경과 내 출석을 볼 수 있어요.'}</p></div>${button('열기', 'care', {}, 'primary-btn')}</div></section>
    <div class="group-columns wide"><section><h2 class="group-heading">기도</h2>
      <form class="account-panel" data-form="addPrayer"><label class="field"><span class="sr-only">기도제목</span><textarea class="input" name="body" rows="2" minlength="2" maxlength="500" required placeholder="함께 기도할 제목을 적어주세요."></textarea></label>
        <div class="group-actions"><select class="input" name="visibility" aria-label="공개 범위"><option value="group">공동체 모두에게</option>${g.teacherNotes ? '<option value="teachers">리더들에게만</option>' : ''}</select><button class="primary-btn" type="submit">나누기</button></div></form>
      ${g.prayers.map((p) => prayerCard(p, g)).join('') || '<p class="empty-state">첫 기도제목을 나눠보세요.</p>'}</section>
    <section><h2 class="group-heading">지난 모임</h2>${g.meetings.filter((m) => m.status === 'closed').map((m) => `<details class="account-panel"><summary><b>${esc(m.title)}</b> <small>${day(m.createdAt)} · ${esc(m.passage)}</small></summary><p>${esc(m.question)}</p>${noteCards(m.notes, teacher ? m.id : '')}</details>`).join('') || '<p class="empty-state">아직 마친 모임이 없습니다.</p>'}
      <h2 class="group-heading">함께하는 사람 ${g.members.filter((m) => m.status === 'active').length}명</h2><ul class="account-panel member-list">${members.map((m) => memberRow(m, g)).join('')}</ul>
      ${g.owner ? button('공동체 삭제', 'deleteGroup', {}, 'danger-btn') : button('공동체 나가기', 'leaveGroup', {}, 'danger-btn')}</section></div>`);
}
const KINDS = [['quiz', '성경퀴즈', '문제를 풀며 겨뤄요'], ['bingo', '미션 빙고', '조별로 움직이며 채워요'], ...Object.entries(GAMES).map(([type, g]) => [type, g.name, g.note])];
const kindTabs = (now) => `<div class="kind-tabs" role="group" aria-label="놀이 선택">${KINDS.map(([kind, name, note]) => `<button type="button" data-do="newMeeting" data-kind="${kind}" aria-pressed="${kind === now}"><b>${name}</b><small>${note}</small></button>`).join('')}</div>`;
function newGame(type) {
  show('new', `<form class="account-panel" data-form="createGame"><h1>모임 준비하기</h1>${kindTabs(type)}<input type="hidden" name="type" value="${type}"><p class="group-alert">${GAMES[type].guide}</p>${GAMES[type].form()}
    <div class="group-actions"><button class="primary-btn" type="submit">모임 열기</button>${button('취소', 'backToGroup')}</div>
    <p class="helper-note">이미 열린 모임이 있으면 마치고 새로 엽니다.</p></form>`);
}
function newBingo() {
  show('new', `<form class="account-panel" data-form="createBingo"><h1>모임 준비하기</h1>${kindTabs('bingo')}${bingoForm()}
    <div class="group-actions"><button class="primary-btn" type="submit">모임 열기</button>${button('취소', 'backToGroup')}</div>
    <p class="helper-note">멤버는 코드로 들어와 조를 고릅니다. 미션을 하면 리더가 직접 보고 확인해주세요. 이미 열린 모임이 있으면 마치고 새로 엽니다.</p></form>`);
}
function newMeeting() {
  const p = PRESETS[0];
  show('new', `<form class="account-panel" data-form="createMeeting"><h1>모임 준비하기</h1>${kindTabs('quiz')}
    <div class="choice-row" role="group" aria-label="추천 주제">${PRESETS.map((x, i) => button(esc(x.title), 'preset', { index: i })).join('')}</div>
    ${field('모임 제목', 'title', 'minlength="2" maxlength="40"', p.title)}${field('말씀', 'passage', 'minlength="2" maxlength="60"', p.passage)}
    <label class="field"><span>나눔 질문</span><textarea class="input" name="question" rows="3" minlength="5" maxlength="200" required>${esc(p.question)}</textarea></label>
    ${quizPack()}<div class="group-columns"><label class="field"><span>퀴즈 문제 수</span><select class="input" name="count"><option>5</option><option selected>10</option><option>15</option></select></label>
    <label class="field"><span>난이도</span><select class="input" name="difficulty"><option value="쉬움">쉬움</option><option value="전체" selected>골고루</option><option value="보통">보통</option></select></label></div>
    <div class="group-actions"><button class="primary-btn" type="submit">모임 열기</button>${button('취소', 'backToGroup')}</div>
    <p class="helper-note">이미 열린 모임이 있으면 마치고 새로 엽니다. 모임은 하루 동안 열어둘 수 있습니다.</p></form>`);
}
function meetingHtml(m) {
  const q = m.quiz, b = m.bingo, g = m.game, step = (label, name, kind = 'primary-btn') => button(label, 'advance', { step: name }, kind);
  const close = step('모임 마치기', 'close', 'outline-btn');
  if (m.status === 'lobby') return `<div class="host-grid"><section class="account-panel center"><h2>휴대폰 카메라로 찍어주세요</h2>${state.qr ? `<img class="host-qr" src="${esc(state.qr.image)}" alt="모임 참여 QR코드">` : '<p class="host-qr"></p>'}<p>church-korea.web.app/play</p><strong class="host-code">${esc(m.code)}</strong></section>
    <section class="account-panel"><h2>${g ? g.people.length : b ? b.teams.reduce((n, t) => n + t.names.length, 0) : q.board.length}명이 들어왔어요</h2>${b || g?.teams.length ? teamNames((b || g).teams) : g ? `<div class="name-cloud">${g.people.map((n) => `<span>${esc(n)}</span>`).join('')}</div>` : `<div class="name-cloud">${q.board.map((p) => `<span>${esc(p.name)}</span>`).join('')}</div>`}<div class="group-actions">${GAMES[m.type]?.canStart?.(m) === false ? '' : step(g ? '시작하기' : b ? '빙고 시작' : '퀴즈 시작', 'start')}${close}</div>${GAMES[m.type]?.lobby?.(m) || ''}</section></div>`;
  if (m.status === 'game') return `${GAMES[m.type].host(g)}<div class="group-actions host-actions">${step('결과와 말씀 나눔으로', 'share')}${close}</div>`;
  if (m.status === 'bingo') return hostBingo(b, step('결과와 말씀 나눔으로', 'share') + close);
  if (m.status === 'quiz') return `<div class="host-grid quiz"><section><div class="play-top"><span>${q.index + 1} / ${q.total}</span><strong>${q.answered} / ${q.board.length}명 답변</strong></div><h1 class="play-question">${esc(q.question.question)}</h1>
    <div class="quiz-options">${q.question.options.map((o, i) => `<div class="quiz-option${q.solution?.answer === i ? ' correct' : ''}"><b>${optionLetter(i)}</b><span>${esc(o)}</span></div>`).join('')}</div>
    ${q.solution ? `<div class="account-panel solution"><p>${esc(q.solution.explanation)}</p><small>${esc(q.solution.reference)}</small></div>` : ''}
    <div class="group-actions">${q.revealed ? step(q.index + 1 >= q.total ? '결과와 말씀 나눔으로' : '다음 문제', 'next') : step('정답 보기', 'reveal')}${step('나눔으로 건너뛰기', 'share', 'text-btn')}</div></section>
    <section class="account-panel"><h2>순위</h2><div class="board">${boardRows(q.board.slice(0, 8))}</div></section></div>`;
  const shared = m.notes.filter((n) => n.visibility === 'group'), hidden = m.notes.length - shared.length;
  return `<section class="account-panel word-card center"><span class="overline">오늘의 말씀</span><h1>${esc(m.passage)}</h1><p>${esc(m.question)}</p></section>
    <div class="host-grid"><section><h2 class="group-heading">우리의 나눔</h2>${noteCards(shared, m.id)}${hidden ? `<p class="group-alert">리더에게만 보낸 글이 ${hidden}개 있습니다. 화면을 함께 보는 중일 수 있어 여기에는 표시하지 않습니다. 모임을 마친 뒤 공동체 화면의 지난 모임에서 확인해주세요.</p>` : ''}</section>
    ${q ? `<section class="account-panel"><h2>퀴즈 결과</h2><div class="board">${boardRows(q.board.slice(0, 8))}</div></section>` : b ? `<section class="account-panel"><h2>미션 빙고 결과</h2><div class="board">${teamBoard(b.teams)}</div></section>` : g?.board ? `<section class="account-panel"><h2>${GAMES[m.type].name} 결과</h2>${g.verse ? `<p>${esc(g.verse)}</p>` : ''}<div class="board">${gameBoard(g.board)}</div></section>` : ''}</div>
    <div class="group-actions">${m.status === 'closed' ? button('공동체로 돌아가기', 'backToGroup', {}, 'primary-btn') : close}</div>`;
}
function drawMeeting(m) {
  state.meeting = m;
  if (state.screen !== 'meeting') show('meeting', '<div id="host"></div>');
  const html = `<div class="page-intro"><span class="overline">${esc(m.groupName)}</span><h1>${esc(m.title)}</h1></div>${meetingHtml(m)}`;
  if (html !== state.drawn) { state.drawn = html; document.getElementById('host').innerHTML = html; }
  syncClock(m.game);
}
let meetingPollBusy=false, meetingPollDelay=0;
async function pollMeeting() {
  clearTimeout(state.timer);
  const id = state.meeting?.id;
  if (!id || state.screen !== 'meeting' || state.meeting.status === 'closed' || document.hidden || meetingPollBusy) return;
  meetingPollBusy=true;
  try {
    if(!state.busy){
      const m=await api('meeting',{meetingId:id});
      if(state.screen!=='meeting'||state.meeting?.id!==id)return;
      if(!state.busy)drawMeeting(m);
      meetingPollDelay=0;
    }
  } catch(error){meetingPollDelay=Math.min(30000,Math.max(5000,meetingPollDelay*2));console.warn('[group]',error.code);}
  finally {
    meetingPollBusy=false;
    if(state.screen==='meeting'&&state.meeting?.id&&state.meeting.status!=='closed'&&!document.hidden) state.timer=setTimeout(pollMeeting,meetingPollDelay||(['lobby','share'].includes(state.meeting.status)?5000:2500));
  }
}
async function openMeeting(m) {
  state.qr = null;
  drawMeeting(m);
  if (m.status === 'lobby') { state.qr = await api('meetingQr', { meetingId: m.id }); if (state.meeting?.id === m.id) drawMeeting(state.meeting); }
  pollMeeting();
}
const openGroup = async (id, help) => {
  const g = await api('group', { groupId: id });
  drawGroup(g, help);
  if (state.wanted && g.role === 'teacher') { const kind = state.wanted; state.wanted = ''; actions.newMeeting({ kind }); }
};

async function run(control, work) {
  if (state.busy) return;
  state.busy = true;
  if (control) control.disabled = true;
  try { await work(); }
  catch (error) { toast(String(error.message || '다시 시도해주세요.')); }
  finally { state.busy = false; if (control?.isConnected) control.disabled = false; if (state.screen === 'meeting') pollMeeting(); }
}
const actions = {
  open: (d) => openGroup(d.id),
  backToGroup: () => care.canLeave() && openGroup(state.group?.id || state.meeting?.groupId),
  newMeeting: (d) => (d.kind === 'bingo' ? newBingo() : GAMES[d.kind] ? newGame(d.kind) : newMeeting()),
  fillVerse: (d) => GAMES.treasure.fill(app.querySelector('form'), Number(d.index)),
  gameSheet: async () => { const { id } = state.meeting, sheet = await api('gameSheet', { meetingId: id }); show('sheet', sheetHtml(sheet)); },
  gameRejoin: async (d) => {
    const { id } = state.meeting, link = await api('gameRejoin', { meetingId: id, id: d.id });
    show('sheet', `<section class="account-panel center"><h1>${esc(link.name)}님 다시 연결</h1><p>본인 폰의 카메라로 찍어주세요. 이전 폰에서는 더 이상 열리지 않습니다.</p><img class="host-qr" src="${esc(link.image)}" alt="다시 연결 QR"><div class="group-actions">${button('모임으로 돌아가기', 'backToMeeting', {}, 'primary-btn')}</div></section>`);
  },
  print: () => window.print(),
  backToMeeting: async () => openMeeting(await api('meeting', { meetingId: state.meeting.id })),
  pack: (d) => fillPack(app.querySelector('form'), Number(d.index)),
  bingoMark: async (d) => {
    const team = Number(d.team), cell = Number(d.cell), done = d.done === '1';
    if (d.ask && !confirm(`${team}조 "${state.meeting.bingo.missions[cell]}" 칸을 ${done ? '채울까요?' : '비울까요?'}`)) return;
    drawMeeting(await api('bingoMark', { meetingId: state.meeting.id, team, cell, done }));
  },
  preset: (d) => { const form = app.querySelector('form'), p = PRESETS[Number(d.index)]; for (const key of ['title', 'passage', 'question']) form.elements[key].value = p[key]; },
  openMeeting: async (d) => openMeeting(await api('meeting', { meetingId: d.id })),
  advance: async (d) => {
    if (d.step === 'close' && !confirm('모임을 마칠까요? 참가자의 별명과 놀이 기록은 지워지고 나눔만 남습니다.')) return;
    if (d.step === 'share' && !confirm(state.meeting.game ? '놀이를 끝내고 말씀 나눔으로 갈까요?' : state.meeting.type === 'bingo' ? '빙고를 끝내고 말씀 나눔으로 갈까요? 확인을 기다리는 미션은 더 채울 수 없습니다.' : '남은 퀴즈를 건너뛰고 말씀 나눔으로 갈까요?')) return;
    drawMeeting(await api('advance', { meetingId: state.meeting.id, step: d.step, index: state.meeting.quiz?.index }));
  },
  deleteNote: async (d) => {
    if (!confirm('이 나눔을 삭제할까요?')) return;
    await api('deleteNote', { meetingId: d.meeting, noteId: d.note });
    if (state.screen === 'meeting') drawMeeting(await api('meeting', { meetingId: d.meeting })); else await openGroup(state.group.id);
  },
  setMember: async (d) => {
    if (d.change === 'remove' && !confirm(`${d.name}님을 내보낼까요? 남긴 기도제목과 출석·성경읽기 기록도 지워집니다.`)) return;
    drawGroup(await api('setMember', { groupId: state.group.id, uid: d.uid, change: d.change }));
  },
  pray: async (d) => drawGroup(await api('pray', { groupId: state.group.id, prayerId: d.id })),
  answerPrayer: async (d) => { const body = prompt('어떻게 응답되었나요?'); if (body) drawGroup(await api('answerPrayer', { groupId: state.group.id, prayerId: d.id, body })); },
  deletePrayer: async (d) => { if (confirm('이 기도제목을 삭제할까요?')) drawGroup(await api('deletePrayer', { groupId: state.group.id, prayerId: d.id })); },
  leaveGroup: async () => { if (confirm('공동체에서 나갈까요? 내가 남긴 기도제목과 출석·성경읽기 기록도 지워집니다.')) { await api('leaveGroup', { groupId: state.group.id }); await home(); } },
  deleteGroup: async () => {
    const typed = prompt(`공동체의 모든 기도, 나눔, 출석과 성경읽기 기록이 영구 삭제됩니다. 계속하려면 공동체 이름 "${state.group.name}"을 입력해주세요.`);
    if (typed) { await api('deleteGroup', { groupId: state.group.id, confirm: typed }); await home(); toast('공동체를 삭제했습니다.'); }
  },
  copy: async (d) => { await navigator.clipboard.writeText(d.text); toast('복사했습니다.'); }
};
const forms = {
  createGame: async ({ type, title, passage, question }) => openMeeting(await api('createMeeting', { groupId: state.group.id, type, title, passage, question, audience: ['중등부', '고등부'].includes(state.group.dept) ? '청소년' : '일반', ...GAMES[type].data(new FormData(app.querySelector('form'))) })),
  createBingo: async ({ title, passage, question, teams, ...v }) => openMeeting(await api('createMeeting', { groupId: state.group.id, type: 'bingo', title, passage, question,
    teams: Number(teams), missions: PACKS[0].missions.map((_, i) => v['mission' + i]) })),
  joinGroup: async (v) => { await api('joinGroup', v); await home(); toast('가입을 요청했습니다. 리더가 승인하면 들어갈 수 있어요.'); },
  createGroup: async (v) => openGroup((await api('createGroup', v)).id),
  addPrayer: async (v) => { const r = await api('addPrayer', { groupId: state.group.id, ...v }); drawGroup(r.group, r.help); },
  createMeeting: async ({ count, difficulty, pack, ...v }) => openMeeting(await api('createMeeting', { groupId: state.group.id, ...v,
    quiz: { pack, count: Number(count), difficulty, audience: ['중등부', '고등부'].includes(state.group.dept) ? '청소년' : '일반' } }))
};
const care = careScreens({ api, app, state, show, button });
Object.assign(actions, care.actions);
Object.assign(forms, care.forms);
app.addEventListener('click', (event) => {
  const move = event.target.closest('[data-act]');
  if (move) {
    const { ask, ...data } = move.dataset;
    if (!ask || confirm(ask)) run(move, async () => drawMeeting(await api('gameHost', { meetingId: state.meeting.id, ...data })));
    return;
  }
  const control = event.target.closest('[data-do]');
  if (control) run(control, () => actions[control.dataset.do](control.dataset));
});
app.addEventListener('submit', (event) => {
  event.preventDefault();
  const form = event.target;
  run(form.querySelector('[type=submit]'), () => forms[form.dataset.form](Object.fromEntries(new FormData(form))));
});
back.addEventListener('click', () => { if (!care.canLeave()) return; state.wanted = ''; run(null, home); });
document.addEventListener('visibilitychange', () => { if(document.hidden)clearTimeout(state.timer);else if(state.screen==='meeting')pollMeeting(); });
onAuthStateChanged(auth, async (user) => {
  if (!user) { loginScreen(); return; }
  state.wanted = readWanted();
  const id = new URL(location.href).searchParams.get('id');
  try { if (id) await openGroup(id); else await home(); }
  catch (error) {
    if (id) { try { await home(); toast(error.message); return; } catch {} }
    if (error.code === 'functions/failed-precondition') loginScreen();
    else show('error', `<section class="account-panel center"><h1>불러오지 못했습니다</h1><p>${esc(error.message)}</p><a class="primary-btn" href="/group/">다시 시도</a></section>`);
  }
});
