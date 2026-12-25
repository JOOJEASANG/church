// 모임 놀이: 준비 양식, 진행 화면, 멤버 화면. 놀이마다 form · host · play 세 조각을 둡니다.
import { quizPack } from '/group/quiz-pack.js';
import { esc, optionLetter } from '/group/ui.js';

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

/** 추천 묶음 버튼. 누르면 준비 양식의 값을 바꿉니다. */
const sets = (label, type, list) => `<div class="choice-row" role="group" aria-label="${label}">${list.map((x, i) => `<button type="button" class="outline-btn" data-set="${i}" data-type="${type}" aria-pressed="${i === 0}">${esc(x.label)}</button>`).join('')}</div>`;
document.addEventListener('click', (event) => {
  const b = event.target.closest('[data-set]'), form = b?.closest('form');
  if (!form) return;
  for (const [name, value] of Object.entries(SETS[b.dataset.type][Number(b.dataset.set)].values)) form.elements[name].value = value;
  b.parentElement.querySelectorAll('[data-set]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
});
const STORIES = {
  supper: { label: '가룟 유다', town: '제자', bad: '가룟 유다', short: '유다', seer: '요한', guard: '베드로', intro: '마지막 만찬 자리, 제자들 가운데 예수님을 넘겨줄 사람이 숨어 있어요.',
    values: { title: '가룟 유다를 찾아라', passage: '요한복음 13:34-35', question: '솔직하게 말하기 어려웠던 적이 있나요? 서로 믿을 수 있는 우리가 되려면 무엇이 필요할까요?' } },
  achan: { label: '여리고의 아간', town: '이스라엘 백성', bad: '아간', short: '아간', seer: '여호수아', guard: '갈렙', intro: '여리고 성에서 누군가 하나님께 바친 물건을 몰래 숨겼어요.',
    values: { title: '여리고의 아간을 찾아라', passage: '여호수아 7:19-21', question: '숨기고 싶은 잘못이 있을 때 우리는 하나님과 서로에게 어떻게 다가갈 수 있을까요?' } },
  wall: { label: '느헤미야의 성벽', town: '성벽 일꾼', bad: '산발랏의 첩자', short: '첩자', seer: '느헤미야', guard: '파수꾼', intro: '무너진 성벽을 다시 쌓는 일꾼들 사이에 공사를 방해하는 첩자가 숨어 있어요.',
    values: { title: '성벽의 첩자를 찾아라', passage: '느헤미야 4:6', question: '함께 세워가던 일이 방해받은 적이 있나요? 그때 무엇이 우리를 다시 일으켰나요?' } }
};
for (const [id, x] of Object.entries(STORIES)) x.values.story = id;
const storyOf = (g) => STORIES[g.story] || STORIES.supper;
/** 받침에 맞는 조사 */
const josa = (word, a, b) => word + ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? a : b);
const SETS = {
  mafia: Object.values(STORIES),
  battle: [
    { label: '현장에서 만날 때', values: { battle0: '공동체 구호를 만들어 다 같이 외치기', battle1: '요한복음 13장 34절 함께 외우기', battle2: '상대 공동체를 위해 함께 기도하기' } },
    { label: '떨어져 있을 때', values: { battle0: '다 같이 하트를 만들어 사진 찍기', battle1: '상대 공동체에 응원 메시지 보내기', battle2: '빌립보서 4장 13절 한목소리로 읽기' } },
    { label: '찬양과 말씀', values: { battle0: '모두 아는 찬양 한 절 율동하며 부르기', battle1: '성경 66권 이름 이어 말하기', battle2: '시편 133편 1절 함께 외우기' } }
  ],
  angel: [
    { label: '친구 챙기기', values: { pack: 'friend', title: '비밀 천사', passage: '갈라디아서 6:9-10', question: '몰래 챙김을 받으니 어땠나요? 앞으로도 이어가고 싶은 작은 친절은 무엇인가요?' } },
    { label: '가족·구역', values: { pack: 'family', title: '우리 집 비밀 천사', passage: '골로새서 3:14', question: '가까운 사람이라 오히려 표현하지 못한 고마움이 있나요?' } },
    { label: '기도 천사', values: { pack: 'prayer', title: '비밀 기도 천사', passage: '야고보서 5:16', question: '누군가 나를 위해 기도하고 있었다는 것을 알았을 때 어떤 마음이 들었나요?' } }
  ]
};
const VERSES = [
  ['누가복음 2:11', '오늘날 다윗의 동네에 너희를 위하여 구주가 나셨으니 곧 그리스도 주시니라', '예수님이 나를 위해 오셨다는 말이 오늘 나에게 어떤 의미인가요?'],
  ['시편 119:105', '주의 말씀은 내 발에 등이요 내 길에 빛이니이다', '앞이 잘 보이지 않을 때 말씀이 힘이 된 적이 있나요?'],
  ['요한복음 3:16', '하나님이 세상을 이처럼 사랑하사 독생자를 주셨으니 이는 저를 믿는 자마다 멸망치 않고 영생을 얻게 하려 하심이니라', '하나님이 나를 사랑하신다는 것을 언제 느끼나요?'],
  ['시편 23:1', '여호와는 나의 목자시니 내가 부족함이 없으리로다', '하나님이 나의 목자이심을 느낀 순간은 언제인가요?'],
  ['데살로니가전서 5:16-18', '항상 기뻐하라 쉬지 말고 기도하라 범사에 감사하라 이는 그리스도 예수 안에서 너희를 향하신 하나님의 뜻이니라', '기쁨, 기도, 감사 가운데 이번 주에 가장 연습하고 싶은 것은 무엇인가요?']
];

const rolesOf = (g) => {
  const x = storyOf(g);
  return {
    disciple: [x.town, `밤에는 한 사람을 위해 기도하고, 낮에는 이야기를 나누며 ${josa(x.short, '을', '를')} 찾아주세요.`],
    judas: [x.bad, `정체를 숨기세요. 밤마다 ${x.short}끼리 한 사람을 골라 내보냅니다.`],
    nathan: [x.seer, `밤마다 한 사람이 ${x.short}인지 알아볼 수 있어요.`],
    samaritan: [x.guard, '밤마다 한 사람을 골라 지켜줍니다. 나를 지켜도 돼요.']
  };
};
const NEWS = {
  quiet: () => '밤사이 아무 일도 없었어요.', saved: (n, x) => `누군가 위험했지만, ${josa(x.guard, '이', '가')} 지켜주었어요!`,
  left: (n) => `${esc(n.name)}님이 밤사이 자리를 떠났어요.`, tie: () => '표가 갈려서 아무도 떠나지 않았어요.',
  voted: (n, x) => `${esc(n.name)}님이 떠났어요. ${n.judas ? `${josa(x.short, '이었', '였')}습니다!` : `${josa(x.short, '이', '가')} 아니었어요.`}`
};
const news = (g) => (g.news ? `<p class="game-news">${NEWS[g.news.kind](g.news, storyOf(g))}</p>` : '');
const PHASE = { role: '역할을 확인하세요', night: '밤이 되었습니다', day: '아침이 밝았습니다', vote: '투표해주세요', result: '투표 결과' };
const endCard = (g) => `<h1>${g.win === 'judas' ? `${storyOf(g).short} 편이 이겼어요!` : `${storyOf(g).town}들이 이겼어요!`.replace('백성들', '백성')}</h1>${news(g)}<div class="name-cloud center-cloud">${g.roles.map((r) => `<span class="${r.role === 'judas' ? 'is-judas' : ''}">${esc(r.name)} · ${rolesOf(g)[r.role][0]}</span>`).join('')}</div>`;

const battleRows = (rows) => rows.map((r) => `<div class="board-row${r.mine ? ' mine' : ''}"><b>${r.rank}</b><span>${esc(r.name)}${r.mine ? ' (우리)' : ''}</span><strong>${r.score}점</strong></div>`).join('');
const battlePanel = (g) => `<section class="account-panel"><h2>공동체 점수</h2><div class="board">${battleRows(g.rows)}</div></section>`;
const battleQuestion = (g, live) => `<div class="play-top"><span>${g.idx + 1} / ${g.total}</span><strong>우리 공동체 ${g.answered} / ${g.size}명 답변</strong></div><h1 class="play-question">${esc(g.question.question)}</h1>
  <div class="quiz-options">${g.question.options.map((o, i) => `<${live ? `button type="button" data-act="answer" data-idx="${g.idx}" data-selected="${i}" ${g.selected !== null || g.solution ? 'disabled' : ''}` : 'div'} class="quiz-option${g.solution?.answer === i ? ' correct' : ''}${g.selected === i ? ' chosen' : ''}"><b>${optionLetter(i)}</b><span>${esc(o)}</span></${live ? 'button' : 'div'}>`).join('')}</div>
  ${g.solution ? `<div class="account-panel solution">${live ? `<strong>${g.selected === g.solution.answer ? '맞혔어요!' : `정답은 ${optionLetter(g.solution.answer)}`}</strong>` : ''}<p>${esc(g.solution.explanation)}</p><small>${esc(g.solution.reference)}</small></div>` : ''}`;
const battleEnd = (g) => `<h1>${g.rows[0]?.mine ? '우리 공동체가 1등이에요!' : '모두 멋지게 해냈어요!'}</h1><p>함께해준 상대 공동체에게 박수를 보내주세요.</p>`;

export const GAMES = {
  charades: {
    name: '몸으로 말해요', note: '몸짓만 보고 맞혀요',
    form() {
      const t = talk('몸으로 말해요', '요한일서 3:18', '말이 아니라 행동으로 사랑을 보여준 사람이 있나요? 나는 누구에게 그렇게 해볼까요?');
      return `${t.head}<fieldset class="check-row"><legend>낱말 묶음</legend>${[['인물', '성경 인물'], ['사건', '성경 사건'], ['비유', '예수님의 비유'], ['교회', '교회 생활'], ['성탄', '성탄절']].map(([v, label]) => `<label><input type="checkbox" name="packs" value="${v}"${v !== '성탄' || new Date().getMonth() === 11 ? ' checked' : ''}><span>${label}</span></label>`).join('')}</fieldset>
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
      if (t.phase === 'over') return card('<h1>모든 차례가 끝났어요!</h1><p>리더를 바라봐주세요.</p>') + boardPanel(v.game.board, v.team);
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
    guide: '모임을 열면 QR을 인쇄해 숨길 수 있습니다. 3일 동안 열려 있으니 미리 준비해두세요. 멤버는 QR을 찍기 전에 먼저 모임에 들어와야 합니다.',
    lobby: () => `<button type="button" class="outline-btn" data-do="gameSheet">숨길 QR 인쇄하기</button>`,
    host: (g) => `<div class="host-grid">${card(`<h1>말씀 조각 ${g.total}개를 찾아라!</h1><p>QR을 찍어 조각을 모으고, 다 모으면 순서를 맞춰주세요.</p><div class="group-actions"><button type="button" class="outline-btn" data-do="gameSheet">QR 다시 인쇄하기</button></div><details><summary>정답 보기 (리더만)</summary><p>${esc(g.verse)}</p></details>`)}${boardPanel(g.board)}</div>`,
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
  },
  mafia: {
    name: '가룟 유다를 찾아라', note: '마피아처럼 숨은 사람을 찾아요',
    form() { const v = STORIES.supper.values, t = talk(v.title, v.passage, v.question); return `${sets('이야기 고르기', 'mafia', SETS.mafia)}<input type="hidden" name="story" value="supper">${t.head}${t.tail}`; },
    data: (f) => ({ story: f.get('story') }),
    guide: '마피아 게임을 성경 이야기로 바꾼 놀이입니다. 5~30명이 둘러앉아 합니다. 역할은 각자의 폰에만 보이고, 리더는 사회자가 되어 밤과 낮을 넘겨주세요. 놀이일 뿐이니 친구를 몰아세우지 않도록 도와주세요.',
    result: (v) => (v.game.win ? `<section class="account-panel center"><span class="overline">${esc(storyOf(v.game).values.title)}</span><h1>${v.game.win === 'judas' ? `${storyOf(v.game).short} 편 승리` : `${storyOf(v.game).town} 편 승리`}</h1></section>` : ''),
    host(g) {
      if (g.phase === 'over') return card(`${endCard(g)}<div class="group-actions">${act('한 판 더', { act: 'again' })}</div>`);
      const x = storyOf(g), guide = { role: `${x.intro} 모두 폰에서 역할을 확인했나요? 옆 사람에게 보이지 않게 해주세요.`, night: '모두 고개를 숙이고 폰에서 한 사람을 골라주세요.', day: `누가 ${x.short}일까요? 3분쯤 이야기를 나눠보세요.`, vote: `${josa(x.short, '이라고', '라고')} 생각하는 사람을 골라주세요.`, result: '' }[g.phase];
      const label = { role: '밤으로', night: '아침으로', day: '투표하기', vote: '투표 마치기', result: '다음 밤으로' }[g.phase], counting = ['night', 'vote'].includes(g.phase);
      return `<div class="host-grid">${card(`${g.day ? `<span class="overline">${g.day}일째</span>` : ''}<h1>${PHASE[g.phase]}</h1>${news(g)}<p>${guide}</p>${counting ? `<strong class="game-big">${g.acted} / ${g.need}명</strong>` : ''}<div class="group-actions">${act(label, { act: 'next', phase: g.phase, day: g.day })}</div>`, g.phase === 'night' ? 'is-night' : '')}
        <section class="account-panel"><h2>남은 사람 ${g.alive.length}명</h2><div class="name-cloud">${g.alive.map((n) => `<span>${esc(n)}</span>`).join('')}</div>${g.out.length ? `<h2>떠난 사람</h2><div class="name-cloud is-out">${g.out.map((n) => `<span>${esc(n)}</span>`).join('')}</div>` : ''}</section></div>`;
    },
    play(v, ui) {
      const g = v.game, me = g.me;
      if (g.phase === 'over') return card(endCard(g));
      if (!me.role) return card('<h1>이번 판은 구경해주세요</h1><p>다음 판부터 함께할 수 있어요.</p>');
      const x = storyOf(g), [role, tip] = rolesOf(g)[me.role];
      const secret = `<section class="account-panel role-card"><button type="button" class="outline-btn" data-peek aria-expanded="${ui.peek}">${ui.peek ? '역할 숨기기' : '내 역할 보기'}</button>${ui.peek ? `<div class="center"><h2>${role}</h2><p>${tip}</p>${me.friends?.length ? `<p>함께하는 ${x.short}: <b>${me.friends.map(esc).join(', ')}</b></p>` : ''}${me.check ? `<p class="game-news">${esc(me.check.name)}님은 ${me.check.judas ? `${x.short}입니다!` : `${josa(x.short, '이', '가')} 아니에요.`}</p>` : ''}</div>` : ''}</section>`;
      if (me.out) return card(`<h1>이번 판에서는 떠났어요</h1><p>아는 것을 말하지 말고 지켜봐주세요.</p>${news(g)}`) + secret;
      // 밤에는 모두 같은 모양의 화면이라 옆 사람이 봐도 역할을 알 수 없습니다.
      const pickList = me.choices ? `<div class="pick-list">${me.choices.map((c) => `<button type="button" data-act="choose" data-phase="${g.phase}" data-id="${esc(c.id)}" aria-pressed="${c.id === me.chosen}">${esc(c.name)}</button>`).join('')}</div>` : '';
      const text = { role: `<p>${x.intro}</p><p>아래에서 내 역할을 몰래 확인하세요.</p>`, night: `<p>${me.chosen ? '골랐어요. 아침까지 기다려주세요.' : '내 역할에 맞게 한 사람을 골라주세요.'}</p>`, day: '<p>폰을 내려놓고 이야기를 나눠보세요.</p>', vote: `<p>${me.chosen ? '투표했어요. 끝나기 전까지 바꿀 수 있어요.' : `${josa(x.short, '이라고', '라고')} 생각하는 사람은?`}</p>`, result: '<p>리더가 다음 밤을 시작합니다.</p>' }[g.phase];
      return card(`<h1>${PHASE[g.phase]}</h1>${news(g)}${text}${pickList}`, g.phase === 'night' ? 'is-night' : '') + secret;
    }
  },
  angel: {
    name: '비밀 천사', note: '며칠 동안 몰래 친구를 챙겨요',
    form() { const t = talk('비밀 천사', '갈라디아서 6:9-10', '몰래 챙김을 받으니 어땠나요? 앞으로도 이어가고 싶은 작은 친절은 무엇인가요?'); return `${sets('미션 묶음', 'angel', SETS.angel)}<input type="hidden" name="pack" value="friend">${t.head}${select('기간', 'days', [[3, '3일'], [5, '5일'], [7, '일주일'], [14, '2주']], 7)}${t.tail}`; },
    data: (f) => ({ days: f.get('days'), pack: f.get('pack') }),
    guide: '마니또 놀이입니다. 모두 들어온 뒤 시작하면 짝이 정해지고, 그 뒤에는 새로 들어올 수 없습니다. 진행하는 동안 퀴즈 같은 다른 모임도 따로 열 수 있습니다. 놀림이 되지 않도록 익명 쪽지 기능은 넣지 않았습니다.',
    result: (v) => (v.game.from ? `<section class="account-panel center"><span class="overline">나를 챙겨준 비밀 천사</span><h1>${esc(v.game.from)}</h1></section>` : ''),
    host: (g) => `<div class="host-grid">${card(g.revealed ? '<h1>비밀 천사가 공개됐어요!</h1><p>폰에서 나의 천사를 확인하고 고마움을 전해주세요.</p>' : `<span class="overline">${g.days}일 중 ${g.day}일째</span><h1>서로 몰래 챙기는 중</h1><strong class="game-big">${g.done}번</strong><p>지금까지 해낸 미션이에요. 마지막 날 모두 모였을 때 공개해주세요.</p><div class="group-actions">${act('천사 공개하기', { act: 'reveal', ask: '모두의 비밀 천사를 공개할까요? 되돌릴 수 없습니다.' })}</div>`)}
      <details class="account-panel"><summary>짝과 참여 현황 (리더만)</summary>${g.list.map((p) => `<div class="request-row"><span><b>${esc(p.name)}</b> → ${esc(p.to)}<small>미션 ${p.done}번</small></span><span class="group-actions"><button type="button" class="outline-btn" data-do="gameRejoin" data-id="${esc(p.id)}">다시 연결</button>${g.revealed ? '' : act('빼기', { act: 'drop', id: p.id, ask: `${p.name}님을 뺄까요? 챙기던 친구는 다른 천사가 이어받습니다.` }, 'text-btn')}</span></div>`).join('')}<p class="helper-note">폰을 바꾼 멤버는 "다시 연결"의 QR을 찍으면 이어서 할 수 있습니다.</p></details></div>`,
    play(v) {
      const g = v.game;
      if (g.revealed) return card(`<span class="overline">나를 챙겨준 비밀 천사는</span><h1>${esc(g.from)}</h1><p>고마운 마음을 직접 전해보세요. 나는 ${esc(g.to)}님을 챙겼어요.</p>`);
      return card(`<span class="overline">내가 챙길 친구</span><h1 class="game-word">${esc(g.to)}</h1><p>비밀이에요! 들키지 않게 챙겨주세요.</p>`)
        + card(`<span class="overline">${g.days}일 중 ${g.day}일째 · 해낸 미션 ${g.count}개</span><h2>${esc(g.mission)}</h2>${g.today ? '<p>오늘 미션을 해냈어요! 내일 또 만나요.</p>' : act('오늘 미션 했어요', { act: 'done', day: g.day })}`)
        + `<p class="helper-note center">이 주소를 즐겨찾기해두면 매일 바로 들어올 수 있어요. <a href="/play/?code=">다른 모임 참여하기</a></p>`;
    }
  },
  battle: {
    name: '공동체 대항전', note: '다른 공동체와 함께 겨뤄요',
    form() {
      const t = talk('공동체 대항전', '빌립보서 2:3-4', '다른 공동체와 함께해보니 어땠나요? 우리가 서로 응원할 수 있는 방법은 무엇일까요?');
      return `${t.head}<label class="field"><span>상대가 보내준 대항전 코드 (새로 열 때는 비워두세요)</span><input class="input code-input" name="battleCode" maxlength="6" autocomplete="off" autocapitalize="characters"></label>
        <fieldset class="check-row battle-new"><legend>새로 여는 공동체만 정해요</legend>${quizPack()}<div class="group-columns">${select('퀴즈 문제 수', 'count', [[5, '5문제'], [10, '10문제'], [15, '15문제']], 10)}${select('난이도', 'difficulty', [['쉬움', '쉬움'], ['전체', '골고루'], ['보통', '보통']], '전체')}</div>
        ${sets('현장 미션 묶음', 'battle', SETS.battle)}${Object.values(SETS.battle[0].values).map((m, i) => field(`현장 미션 ${i + 1}`, 'battle' + i, m, 'minlength="2" maxlength="40"')).join('')}</fieldset>${t.tail}`;
    },
    data: (f) => ({ battleCode: f.get('battleCode'), pack: f.get('pack'), count: f.get('count'), difficulty: f.get('difficulty'), missions: [0, 1, 2].map((i) => f.get('battle' + i)) }),
    guide: '한 공동체가 열고, 나온 대항전 코드를 상대 리더에게 보내주세요. 6개 공동체까지 함께할 수 있고, 인원이 달라도 공평하도록 맞힌 비율로 점수를 냅니다. 상대에게는 공동체 이름과 점수만 보입니다.',
    canStart: (m) => m.game.host,
    lobby: (m) => `<div class="battle-lobby">${m.game.host ? `<p>상대 리더에게 보낼 대항전 코드</p><strong class="host-code">${esc(m.game.code)}</strong><button type="button" class="outline-btn" data-do="copy" data-text="${esc(m.game.code)}">코드 복사</button>` : `<p>${m.game.phase === 'over' ? '상대 공동체가 대항전을 마쳤습니다.' : '대항전을 연 리더가 시작하면 함께 시작됩니다.'}</p>`}
      ${m.game.groups.map((g) => `<div class="board-row"><b></b><span>${esc(g.name)}${g.mine ? ' (우리)' : ''}</span><strong>${g.size}명</strong></div>`).join('')}</div>`,
    result: (v) => `<section class="account-panel center"><span class="overline">공동체 대항전 결과</span><div class="board">${battleRows(v.game.rows)}</div></section>`,
    host(g) {
      const next = (label) => (g.host ? act(label, { act: 'next', phase: g.phase, idx: g.idx }) : '<p class="helper-note">대항전을 연 리더가 다음으로 넘깁니다.</p>');
      if (g.phase === 'over') return `<div class="host-grid">${card(battleEnd(g))}${battlePanel(g)}</div>`;
      if (g.phase === 'mission') return `<div class="host-grid"><section class="account-panel"><h2>현장 미션</h2><p>우리 공동체가 해내면 리더가 눌러주세요. 하나에 50점입니다.</p>${g.missions.map((m, i) => `<div class="request-row"><span>${esc(m.text)}</span>${act(m.done ? '해냈어요 (취소)' : '해냈어요', { act: 'mission', index: i, done: m.done ? '' : 1 }, m.done ? 'outline-btn' : 'primary-btn')}</div>`).join('')}<div class="group-actions">${next('대항전 마치기')}</div></section>${battlePanel(g)}</div>`;
      return `<div class="host-grid quiz"><section>${battleQuestion(g, false)}<div class="group-actions">${next(g.phase === 'quiz' ? '정답 보기' : g.idx + 1 >= g.total ? '현장 미션으로' : '다음 문제')}</div></section>${battlePanel(g)}</div>`;
    },
    play(v) {
      const g = v.game;
      if (g.phase === 'over') return card(battleEnd(g)) + battlePanel(g);
      if (g.phase === 'mission') return card(`<h1>현장 미션!</h1><p>다 함께 해내고 리더에게 확인받으세요. 하나에 50점이에요.</p><ul class="found-list">${g.missions.map((m) => `<li><span>${esc(m.text)}</span><small>${m.done ? '완료' : ''}</small></li>`).join('')}</ul>`) + battlePanel(g);
      return `${battleQuestion(g, true)}${g.solution ? battlePanel(g) : `<p class="helper-note center">${g.selected === null ? '우리 공동체가 많이 맞힐수록 점수가 높아요.' : '답을 보냈어요. 정답을 기다려주세요.'}</p>`}`;
    }
  }
};
export function sheetHtml(sheet) {
  return `<div class="page-intro no-print"><h1>숨길 QR</h1><p>인쇄해서 오려 숨겨주세요. 순서 번호는 리더 확인용이라 QR에는 적지 않았습니다.</p><div class="group-actions"><button type="button" class="primary-btn" data-do="print">인쇄하기</button><button type="button" class="outline-btn" data-do="backToMeeting">모임으로 돌아가기</button></div></div>
    <div class="qr-sheet">${sheet.items.map((i) => `<figure><strong>말씀 보물찾기</strong><img src="${esc(i.image)}" alt="${i.no}번째 조각 QR"><figcaption>${esc(i.code)}</figcaption></figure>`).join('')}</div>`;
}
export const gameResult = (v) => (GAMES[v.type].result ? GAMES[v.type].result(v) : v.game.board ? `<section class="account-panel center"><span class="overline">${GAMES[v.type].name} 결과</span>${v.game.verse ? `<h2>${esc(v.game.verse)}</h2>` : ''}<div class="board">${gameBoard(v.game.board, v.team)}</div></section>` : '');

// 남은 시간은 서버가 준 값에서 출발해 화면에서만 줄입니다.
let deadline = 0;
export function syncClock(game) { deadline = game?.left ? Date.now() + game.left : 0; tick(); }
function tick() { document.querySelectorAll('[data-left]').forEach((el) => { el.textContent = Math.max(0, Math.ceil((deadline - Date.now()) / 1000)); }); }
setInterval(tick, 250);
export const drawKey = (value) => JSON.stringify(value, (k, v) => (k === 'left' ? undefined : v));
