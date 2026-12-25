// 미션 빙고: 미션 묶음과 멤버·진행 화면 조각
import { esc, icon, iconLabel } from '/group/ui.js';

export const PACKS = [
  { name: '성탄절', title: '성탄절 미션 빙고', passage: '누가복음 2:10-11', question: '예수님이 오신 기쁜 소식을 누구에게 가장 먼저 전하고 싶나요?',
    missions: ['다른 조 세 명과 성탄 인사 나누기', '캐럴 한 곡 다 같이 부르기', '동방박사의 선물 세 가지 맞히기', '몸으로 성탄 트리 만들기', '누가복음 2장 11절 함께 읽기', '빨간색 물건 세 개 모으기', '올해 감사한 일 한 가지씩 말하기', '가족에게 성탄 축하 메시지 보내기', '조원 모두의 이름 외워 말하기'] },
  { name: '친해지기', title: '친해지기 미션 빙고', passage: '로마서 15:7', question: '처음 온 친구가 편하게 느끼도록 내가 할 수 있는 일은 무엇일까요?',
    missions: ['생일이 같은 달인 친구 찾기', '조 구호 만들어 외치기', '좋아하는 음식이 같은 친구 찾기', '말없이 생일 순서로 줄 서기', '로마서 15장 7절 함께 읽기', '서로 칭찬 한 가지씩 하기', '좋아하는 찬양 한 소절 부르기', '다 같이 재미있는 표정 짓기', '조원 모두의 이름 외워 말하기'] },
  { name: '수련회', title: '수련회 미션 빙고', passage: '시편 133:1', question: '이번 수련회에서 함께여서 좋았던 순간은 언제인가요?',
    missions: ['식사를 준비한 분께 감사 인사하기', '떨어진 쓰레기 다섯 개 줍기', '찬양 한 곡에 맞춰 율동하기', '주변에서 십자가 모양 찾기', '시편 133편 1절 외우기', '신발을 모아 하트 만들기', '성경 속 인물 열 명 말하기', '옆 사람의 기도제목 듣고 기도하기', '다른 조와 함께 구호 외치기'] },
  { name: '구역·소그룹', title: '우리 구역 미션 빙고', passage: '히브리서 10:24-25', question: '우리 모임이 서로에게 힘이 되었던 때는 언제였나요?',
    missions: ['이번 주 감사 한 가지씩 말하기', '서로의 기도제목 하나씩 듣기', '좋아하는 찬송 한 절 부르기', '히브리서 10장 24절 함께 읽기', '모두 웃는 얼굴로 악수하기', '서로의 장점 한 가지씩 말하기', '처음 교회 온 날 이야기하기', '못 온 분께 안부 메시지 보내기', '손잡고 함께 기도하기'] },
  { name: '가족', title: '우리 가족 미션 빙고', passage: '여호수아 24:15', question: '우리 가족이 함께 지키고 싶은 믿음의 약속은 무엇인가요?',
    missions: ['서로 꼭 안아주기', '가족의 좋은 점 한 가지씩 말하기', '여호수아 24장 15절 함께 읽기', '어릴 때 이야기 하나 들려주기', '함께 찬양 한 곡 부르기', '같은 표정 짓고 웃기', '서로 어깨 주물러주기', '이번 주 도울 집안일 정하기', '서로를 위해 한마디씩 기도하기'] }
];
export const bingoForm = () => {
  const p = PACKS[0], input = (label, name, attrs, value) => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(value)}" required ${attrs}></label>`;
  return `<div class="choice-row" role="group" aria-label="미션 묶음">${PACKS.map((x, i) => `<button type="button" class="outline-btn" data-do="pack" data-index="${i}">${esc(x.name)}</button>`).join('')}</div>
    ${input('모임 제목', 'title', 'minlength="2" maxlength="40"', p.title)}
    <fieldset class="mission-fields"><legend>미션 9개 (자유롭게 고칠 수 있어요)</legend>${p.missions.map((m, i) => `<label><span>${i + 1}</span><input class="input" name="mission${i}" value="${esc(m)}" aria-label="${i + 1}번 미션" minlength="2" maxlength="30" required></label>`).join('')}</fieldset>
    <label class="field"><span>조 수</span><select class="input" name="teams">${[2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `<option value="${n}"${n === 4 ? ' selected' : ''}>${n}개 조</option>`).join('')}</select></label>
    ${input('빙고 뒤에 나눌 말씀', 'passage', 'minlength="2" maxlength="60"', p.passage)}
    <label class="field"><span>나눔 질문</span><textarea class="input" name="question" rows="3" minlength="5" maxlength="200" required>${esc(p.question)}</textarea></label>`;
};
export function fillPack(form, index) {
  const p = PACKS[index];
  for (const key of ['title', 'passage', 'question']) form.elements[key].value = p[key];
  p.missions.forEach((m, i) => { form.elements['mission' + i].value = m; });
}
const stateText = { done: '완료', pending: '확인 중', '': '아직' };
const record = (t) => `${t.lines}줄 · ${t.done}칸`;
const ranked = (teams) => [...teams].sort((a, b) => a.rank - b.rank || a.no - b.no);
export const teamBoard = (teams, mine = 0) => ranked(teams).map((t) => `<div class="board-row${t.no === mine ? ' mine' : ''}"><b>${t.done ? t.rank : '-'}</b><span>${t.no}조${t.no === mine ? ' (우리 조)' : ''}</span><strong>${record(t)}</strong></div>`).join('');

/* ---------- 멤버 ---------- */
const teamButtons = (v) => `<div class="team-pick" role="group" aria-label="조 선택">${v.bingo.teams.map((t) => `<button type="button" data-team="${t.no}" aria-pressed="${t.no === v.bingo.team}"><b>${t.no}조</b><small>${t.size}명</small></button>`).join('')}</div>`;
export function teamPicker(v) {
  return `<section class="account-panel center"><h1>${esc(v.name)}님은 ${v.bingo.team}조예요</h1><p>다른 조라면 눌러서 바꿔주세요.</p>
    ${teamButtons(v)}
    <p class="helper-note">리더가 시작하면 미션이 나타납니다.</p></section>`;
}
export function missionScreen(v, selected) {
  const mine = v.bingo.teams.find((t) => t.no === v.bingo.team), state = mine.cells[selected];
  const panel = selected == null ? '<p>미션을 누르고 조원들과 함께 해보세요.</p>'
    : `<h2>${esc(v.bingo.missions[selected])}</h2>${state === 'done' ? '<p>리더가 확인했어요!</p>' : state === 'pending' ? '<p>리더에게 확인을 요청했어요. 리더에게 보여주세요.</p>' : `<button type="button" class="primary-btn" data-mission="${selected}">우리 조가 해냈어요</button>`}`;
  return `<div class="play-top"><span>${mine.no}조 · ${mine.names.map(esc).join(', ')}</span><strong>${record(mine)}</strong></div>
    ${mine.lines ? `<p class="bingo-shout" role="status">${mine.done === 9 ? '모든 미션을 해냈어요!' : `빙고 ${mine.lines}줄!`}</p>` : ''}
    <div class="bingo-board">${v.bingo.missions.map((m, i) => `<button type="button" class="bingo-cell ${mine.cells[i]}" data-cell="${i}" aria-pressed="${selected === i}"><span>${esc(m)}</span>${mine.cells[i] ? `<small>${mine.cells[i] === 'done' ? icon('check') : ''}${stateText[mine.cells[i]]}</small>` : ''}</button>`).join('')}</div>
    <section class="account-panel center bingo-panel" aria-live="polite">${panel}</section>
    <details class="account-panel"><summary>조별 현황 · 조 바꾸기</summary><div class="board">${teamBoard(v.bingo.teams, mine.no)}</div>${teamButtons(v)}</details>
    <p class="helper-note center">사진은 사이트에 올리지 않아요. 찍었다면 화면을 리더에게 보여주세요.</p>`;
}
export const bingoResult = (v) => {
  const mine = v.bingo.teams.find((t) => t.no === v.bingo.team);
  return `<section class="account-panel center"><span class="overline">미션 빙고 결과</span><h1>${mine.no}조 · 빙고 ${mine.lines}줄</h1><div class="board">${teamBoard(v.bingo.teams, mine.no)}</div></section>`;
};

/* ---------- 진행하는 리더 ---------- */
export const teamNames = (teams) => `<div class="team-names">${teams.map((t) => `<div><b>${t.no}조</b><span>${t.names.map(esc).join(', ') || '아직 없음'}</span></div>`).join('')}</div>`;
export function hostBingo(b, actions) {
  const mark = (label, r, done, kind) => `<button type="button" class="${kind}" data-do="bingoMark" data-team="${r.team}" data-cell="${r.cell}" data-done="${done ? 1 : ''}">${label}</button>`;
  return `<div class="host-grid"><section>
      <section class="account-panel"><h2>확인을 기다리는 미션 ${b.requests.length}개</h2>${b.requests.map((r) => `<div class="request-row"><span><b>${r.team}조</b> ${esc(b.missions[r.cell])}<small>${esc(r.name)}</small></span><span class="group-actions">${mark(iconLabel('check', '확인'), r, true, 'primary-btn ib').replace('<button ', '<button title="확인" ')}${mark('다시', r, false, 'outline-btn')}</span></div>`).join('') || '<p class="helper-note">멤버가 "해냈어요"를 누르면 여기에 나타납니다.</p>'}</section>
      <ol class="mission-list">${b.missions.map((m) => `<li>${esc(m)}</li>`).join('')}</ol></section>
    <section><div class="team-boards">${b.teams.map((t) => `<article class="account-panel"><div class="play-top"><b>${t.no}조</b><strong>${record(t)}</strong></div><div class="mini-board">${t.cells.map((s, i) => `<button type="button" class="${s}" data-do="bingoMark" data-team="${t.no}" data-cell="${i}" data-done="${s === 'done' ? '' : 1}" data-ask="1" title="${esc(b.missions[i])}" aria-label="${t.no}조 ${i + 1}번 ${stateText[s]}">${s === 'done' ? icon('check') : i + 1}</button>`).join('')}</div></article>`).join('')}</div>
      <p class="helper-note">칸을 눌러 직접 채우거나 되돌릴 수 있습니다.</p></section></div>
    <div class="group-actions host-actions">${actions}</div>`;
}
