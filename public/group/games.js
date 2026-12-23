// 모임 놀이: 준비 양식, 진행 화면, 학생 화면. 놀이마다 form · host · play 세 조각을 둡니다.
import { esc, icon, iconLabel } from '/group/ui.js';

const field = (label, name, value, attrs = '') => `<label class="field"><span>${label}</span><input class="input" name="${name}" value="${esc(value)}" required ${attrs}></label>`;
const select = (label, name, options, chosen) => `<label class="field"><span>${label}</span><select class="input" name="${name}">${options.map(([v, t]) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
const range = (from, to, unit) => Array.from({ length: to - from + 1 }, (_, i) => [from + i, `${from + i}${unit}`]);
const teams = (n = 4) => select('조 수', 'teams', range(2, 10, '개 조'), n);
const talk = (title, passage, question) => ({
  head: field('모임 제목', 'title', title, 'minlength="2" maxlength="40"'),
  tail: `${field('놀이 뒤에 나눌 말씀', 'passage', passage, 'minlength="2" maxlength="60"')}<label class="field"><span>나눔 질문</span><textarea class="input" name="question" rows="2" minlength="5" maxlength="200" required>${esc(question)}</textarea></label>`
});
const act = (label, data, kind = 'primary-btn') => `<button type="button" class="${kind}" data-act="${data.act}" ${Object.entries(data).filter(([k]) => k !== 'act').map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ')}>${label}</button>`;
const clock = '<strong class="game-clock" data-left role="timer"></strong>';
const card = (html, extra = '') => `<section class="account-panel center game-card ${extra}">${html}</section>`;
export const gameBoard = (rows, mine = 0) => [...rows].sort((a, b) => a.rank - b.rank || a.no - b.no).map((r) => `<div class="board-row${r.no === mine ? ' mine' : ''}"><b>${r.rank}</b><span>${r.no}조${r.no === mine ? ' (우리 조)' : ''}</span><strong>${esc(r.text)}</strong></div>`).join('');
const boardPanel = (rows, mine) => `<section class="account-panel"><h2>조별 현황</h2><div class="board">${gameBoard(rows, mine)}</div></section>`;

const VERSES = [
  ['누가복음 2:11', '오늘날 다윗의 동네에 너희를 위하여 구주가 나셨으니 곧 그리스도 주시니라', '예수님이 나를 위해 오셨다는 말이 오늘 나에게 어떤 의미인가요?'],
  ['시편 119:105', '주의 말씀은 내 발에 등이요 내 길에 빛이니이다', '앞이 잘 보이지 않을 때 말씀이 힘이 된 적이 있나요?'],
  ['요한복음 3:16', '하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라', '하나님이 나를 사랑하신다는 것을 언제 느끼나요?']
];

export const GAMES = {
  charades: {
    name: '몸으로 말해요', note: '몸짓만 보고 맞혀요',
    form() {
      const t = talk('몸으로 말해요', '요한일서 3:18', '말이 아니라 행동으로 사랑을 보여준 사람이 있나요? 나는 누구에게 그렇게 해볼까요?');
      return `${t.head}<fieldset class="check-row"><legend>낱말 묶음</legend>${[['인물', '성경 인물'], ['사건', '성경 사건'], ['성탄', '성탄절']].map(([v, label]) => `<label><input type="checkbox" name="packs" value="${v}" checked><span>${label}</span></label>`).join('')}</fieldset>
        <label class="field"><span>직접 넣을 낱말 (선택, 쉼표로 구분)</span><textarea class="input" name="words" rows="2" maxlength="900" placeholder="예: 우리 목사님, 여름 수련회"></textarea></label>
        <div class="group-columns">${teams()}${select('한 차례 시간', 'seconds', [[60, '60초'], [90, '90초'], [120, '120초']], 60)}</div>${select('조마다 몇 번씩', 'rounds', range(1, 5, '번'), 2)}${t.tail}`;
    },
    data: (f) => ({ teams: f.get('teams'), seconds: f.get('seconds'), rounds: f.get('rounds'), packs: f.getAll('packs'), words: f.get('words') }),
    guide: '차례마다 한 사람이 폰에 뜬 낱말을 말없이 몸으로 설명합니다. 다른 조는 정답을 말하지 않고 응원해주세요.',
    host(g) {
      const t = g.turn;
      if (!t) return '';
      const next = act(t.no >= t.total ? '결과 보기' : '다음 차례', { act: 'next', no: t.no });
      const reset = act('이번 차례 다시', { act: 'reset', no: t.no }, 'text-btn');
      const body = t.phase === 'over' ? '<h1>모든 차례가 끝났어요!</h1><p>아래에서 말씀 나눔으로 이어가세요.</p>'
        : `<span class="overline">${t.no} / ${t.total}번째 차례</span><h1>${t.team}조</h1>${t.phase === 'ready' ? `<p>${t.actor ? `${esc(t.actor)}님이 설명합니다. 준비되면 폰에서 시작을 눌러주세요.` : '설명할 사람은 폰에서 "내가 설명할게요"를 눌러주세요.'}</p>`
          : t.phase === 'act' ? `${clock}<p>${esc(t.actor)}님이 설명하고 있어요</p><strong class="game-big">${t.got}개</strong>` : `<p>시간 끝! ${esc(t.actor)}님, 수고했어요.</p><strong class="game-big">${t.got}개</strong>`}
          <div class="group-actions">${next}${reset}</div>`;
      return `<div class="host-grid">${card(body)}${boardPanel(g.board)}</div>`;
    },
    play(v) {
      const t = v.game.turn;
      if (!t) return '';
      if (t.phase === 'over') return card('<h1>모든 차례가 끝났어요!</h1><p>선생님을 바라봐주세요.</p>') + boardPanel(v.game.board, v.team);
      if (t.me && t.phase === 'act') return card(`${clock}<p>말하지 말고 몸으로만!</p><h1 class="game-word">${esc(t.word)}</h1><div class="game-buttons">${act('넘기기', { act: 'pass', cursor: t.cursor }, 'outline-btn')}${act('맞혔어요', { act: 'hit', cursor: t.cursor })}</div><p>${t.got}개 맞힘</p>`, 'game-live');
      if (t.me && t.phase === 'ready') return card(`<h1>설명할 준비가 됐나요?</h1><p>시작하면 이 폰에만 낱말이 보여요. 화면을 조원에게 보이지 마세요.</p>${act('시작', { act: 'begin' })}`);
      const text = t.phase === 'end' ? `<h1>시간 끝!</h1><p>${t.team}조가 ${t.got}개 맞혔어요.</p>`
        : t.phase === 'act' ? `${clock}<h1>${t.mine ? '몸짓을 보고 외쳐주세요!' : `${t.team}조를 응원해주세요`}</h1><p>${esc(t.actor)}님이 설명하고 있어요 · ${t.got}개</p>`
          : t.mine ? (t.actor ? `<h1>우리 조 차례!</h1><p>${esc(t.actor)}님이 설명해요.</p>` : `<h1>우리 조 차례!</h1><p>누가 설명할까요?</p>${act('내가 설명할게요', { act: 'claim' })}`)
            : `<h1>${t.team}조 차례예요</h1><p>정답을 알아도 쉿! 응원해주세요.</p>`;
      return card(text) + boardPanel(v.game.board, v.team);
    }
  },
  treasure: {
    name: '말씀 보물찾기', note: '숨긴 QR에서 말씀 조각을 찾아요',
    form() {
      const [ref, verse, question] = VERSES[0], t = talk('말씀 보물찾기', ref, question);
      return `<div class="choice-row" role="group" aria-label="추천 말씀">${VERSES.map((v, i) => `<button type="button" class="outline-btn" data-do="fillVerse" data-index="${i}">${v[0]}</button>`).join('')}</div>${t.head}
        <label class="field"><span>조각낼 말씀 본문 (개역한글, 고칠 수 있어요)</span><textarea class="input" name="verse" rows="3" minlength="10" maxlength="200" required>${esc(verse)}</textarea></label>
        <div class="group-columns">${select('조각 수', 'count', range(3, 10, '개'), 6)}${teams()}</div>${t.tail}`;
    },
    fill(form, i) { [form.elements.passage.value, form.elements.verse.value, form.elements.question.value] = VERSES[i]; },
    data: (f) => ({ teams: f.get('teams'), count: f.get('count'), verse: f.get('verse') }),
    guide: '모임을 열면 QR을 인쇄해 숨길 수 있습니다. 3일 동안 열려 있으니 미리 준비해두세요. 학생은 QR을 찍기 전에 먼저 모임에 들어와야 합니다.',
    lobby: () => `<button type="button" class="outline-btn" data-do="gameSheet">숨길 QR 인쇄하기</button>`,
    host: (g) => `<div class="host-grid">${card(`<h1>말씀 조각 ${g.total}개를 찾아라!</h1><p>QR을 찍어 조각을 모으고, 다 모으면 순서를 맞춰주세요.</p><div class="group-actions"><button type="button" class="outline-btn" data-do="gameSheet">QR 다시 인쇄하기</button></div><details><summary>정답 보기 (선생님만)</summary><p>${esc(g.verse)}</p></details>`)}${boardPanel(g.board)}</div>`,
    play(v, ui) {
      const g = v.game, left = g.total - g.found.length;
      const row = (f, i) => `<li><span>${esc(f.text)}</span><small>${esc(f.name)}</small></li>`;
      if (g.solved) return card(`<span class="overline">우리 조가 완성했어요!</span><h1 class="game-verse">${esc(g.verse)}</h1><p>조원들과 큰 소리로 함께 읽어보세요.</p>`) + boardPanel(g.board, v.team);
      if (!left) {
        const order = ui.order.filter((c) => g.found.some((f) => f.code === c));
        return card(`<h1>순서를 맞춰보세요</h1><p>말씀의 처음부터 차례로 눌러주세요. 다시 누르면 빠져요.</p><div class="piece-list">${g.found.map((f) => { const n = order.indexOf(f.code); return `<button type="button" data-order="${esc(f.code)}" aria-pressed="${n >= 0}"><b>${n >= 0 ? n + 1 : ''}</b><span>${esc(f.text)}</span></button>`; }).join('')}</div>
          <button type="button" class="primary-btn" data-act="order" ${order.length === g.total ? '' : 'disabled'}>이 순서가 맞아요</button>`);
      }
      return card(`<strong class="game-big">${g.found.length} / ${g.total}</strong><p>숨어 있는 QR을 휴대폰 카메라로 찍어주세요.</p><form id="findForm" class="find-form"><label class="sr-only" for="findCode">QR 아래 코드</label><input class="input code-input" id="findCode" name="code" maxlength="5" autocomplete="off" autocapitalize="characters" placeholder="QR 아래 코드" required><button class="primary-btn" type="submit">찾았어요</button></form>`)
        + (g.found.length ? `<section class="account-panel"><h2>우리 조가 찾은 조각</h2><ul class="found-list">${g.found.map(row).join('')}</ul></section>` : '') + boardPanel(g.board, v.team);
    }
  }
};
export const gameForm = (type) => GAMES[type].form();
export function sheetHtml(sheet) {
  return `<div class="page-intro no-print"><h1>숨길 QR</h1><p>인쇄해서 오려 숨겨주세요. 순서 번호는 선생님 확인용이라 QR에는 적지 않았습니다.</p><div class="group-actions"><button type="button" class="primary-btn" data-do="print">인쇄하기</button><button type="button" class="outline-btn" data-do="backToMeeting">모임으로 돌아가기</button></div></div>
    <div class="qr-sheet">${sheet.items.map((i) => `<figure><strong>말씀 보물찾기</strong><img src="${esc(i.image)}" alt="${i.no}번째 조각 QR"><figcaption>${esc(i.code)}</figcaption></figure>`).join('')}</div>`;
}
export const gameResult = (v) => (v.game.board ? `<section class="account-panel center"><span class="overline">${GAMES[v.type].name} 결과</span>${v.game.verse ? `<h2>${esc(v.game.verse)}</h2>` : ''}<div class="board">${gameBoard(v.game.board, v.team)}</div></section>` : '');

// 남은 시간은 서버가 준 값에서 출발해 화면에서만 줄입니다.
let deadline = 0;
export function syncClock(game) { deadline = game?.left ? Date.now() + game.left : 0; tick(); }
function tick() { document.querySelectorAll('[data-left]').forEach((el) => { el.textContent = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); }); }
setInterval(tick, 250);
export const drawKey = (value) => JSON.stringify(value, (k, v) => (k === 'left' ? undefined : v));
