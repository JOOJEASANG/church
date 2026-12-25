'use strict';
/* 몸으로 말해요: 한 사람의 폰에만 낱말이 보이고, 조원이 몸짓을 보고 맞힙니다. */
const { fail, invalid, players, whole, shuffle, withRank, teamNumbers, teamCount } = require('./shared.js');

const WORDS = {
  인물: '노아,아브라함,모세,다윗,골리앗,삼손,요나,다니엘,솔로몬,에스더,기드온,여호수아,엘리야,야곱,요셉,삭개오,베드로,바울,마리아,세례 요한,사무엘,룻,아담,하와,이삭,나아만,도마,나사로,막달라 마리아,선한 사마리아인'.split(','),
  사건: '방주 만들기,홍해 건너기,만나 줍기,돌판 받기,여리고 성 돌기,물맷돌 던지기,사자 굴에 갇히기,큰 물고기 배 속,바벨탑 쌓기,포도주가 된 물,물 위를 걷기,오병이어,중풍병자 친구들,잃은 양 찾기,돌아온 아들,발 씻겨 주기,그물 던지기,나귀 타고 입성,닭이 세 번 울기 전,빈 무덤,야곱의 사다리,불타는 떨기나무,뽕나무에 올라가기,풍랑 잠재우기'.split(','),
  성탄: '동방박사,목자,천사 가브리엘,마구간,구유에 누운 아기,나귀 타고 베들레헴 가기,별 따라가기,황금 선물,양 떼 지키기,여관 문 두드리기,크리스마스트리,캐럴 부르기,선물 포장하기,눈사람 만들기,성탄 종 치기,촛불 켜기,케이크 자르기,새벽송 돌기,성탄 연극,산타 모자 쓰기,썰매 타기,성탄 카드 쓰기'.split(','),
  비유: '씨 뿌리기,잃은 동전 찾기,살진 송아지 잔치,겨자씨가 나무로 자라기,반석 위에 집 짓기,등불 들고 기다리기,땅에 돈 묻기,보물 발견하기,그물로 물고기 잡기,포도 따기,돌아온 아들 안아주기,상처 싸매주기,양을 어깨에 메기,밤중에 문 두드리기,좁은 문으로 들어가기,누룩 넣어 반죽하기'.split(','),
  교회: '성가대 지휘,헌금하기,새벽기도 가기,주보 나눠주기,설교 듣다 졸기,세례받기,성찬식,찬양 인도하기,피아노 반주,식당 봉사,주차 안내,수련회 캠프파이어,성경 읽기,두 손 모아 기도하기,간증하기,새가족 환영하기,종이접기 공과,결혼식,교회 청소,마이크 고장'.split(',')
};
const GRACE = 1500; // 버튼을 누른 뒤 서버에 닿는 시간
const phaseOf = (turn, now) => (turn.phase === 'act' && now > turn.endsAt ? 'end' : turn.phase);
const filled = (s) => teamNumbers(s).filter((no) => players(s).some((p) => p.team === no));
const board = (s) => withRank(teamNumbers(s).map((no) => ({ no, points: Number(s.scores?.['t' + no]) || 0 })), (a, b) => b.points - a.points)
  .map((r) => ({ no: r.no, rank: r.rank, text: `${r.points}개` }));
function nextTurn(s, after) {
  const list = filled(s), no = Number(after?.no || 0) + 1;
  if (no > list.length * s.rounds) return { ...s, turn: { ...after, phase: 'over', actor: null } };
  const team = after ? list.find((t) => t > after.team) || list[0] : list[0];
  return { ...s, turn: { no, team, phase: 'ready', got: 0 } };
}
const common = (s, now) => {
  const t = s.turn;
  if (!t) return { board: board(s) };
  const phase = phaseOf(t, now);
  return { board: board(s), turn: { no: t.no, total: Math.max(t.no, filled(s).length * s.rounds), team: t.team, phase, got: Number(t.got) || 0,
    actor: t.actor ? s.players[t.actor]?.name || '' : '', seconds: s.seconds }, left: phase === 'act' ? Math.max(0, t.endsAt - now) : 0 };
};
module.exports = {
  teams: true,
  create(d, text) {
    const teams = teamCount(d.teams), rounds = whole(d.rounds, 1, 5, '바퀴 수를 확인해주세요.'), seconds = whole(d.seconds, 30, 180, '시간을 확인해주세요.');
    const packs = Array.isArray(d.packs) ? d.packs.filter((p) => Object.hasOwn(WORDS, p)) : [];
    const own = String(d.words ?? '').split(/[\n,]/).map((w) => w.trim()).filter(Boolean);
    if (own.length > 60) invalid('직접 넣는 낱말은 60개까지입니다.');
    const words = [...new Set([...own.map((w) => text(w, 1, 20, '낱말')), ...packs.flatMap((p) => WORDS[p])])];
    if (words.length < 10) invalid('낱말 묶음을 고르거나 낱말을 10개 이상 적어주세요.');
    return { teams, rounds, seconds, words: shuffle(words), cursor: 0 };
  },
  start: (s) => nextTurn(s, null),
  host: common,
  play(s, me, now) {
    const view = common(s, now), t = s.turn;
    if (!t) return view;
    const actor = t.actor === me;
    return { ...view, turn: { ...view.turn, mine: s.players[me]?.team === t.team, me: actor, ...(actor && view.turn.phase === 'act' ? { word: s.words[s.cursor % s.words.length], cursor: s.cursor } : {}) } };
  },
  hostAct(s, d) {
    const t = s.turn;
    if (!t) return s;
    if (Number(d.no) !== t.no || t.phase === 'over') return s; // 두 번 눌러도 한 번만 넘어갑니다.
    if (d.act === 'next') return nextTurn(s, t);
    if (d.act === 'reset') return { ...s, turn: { no: t.no, team: t.team, phase: 'ready', got: 0 }, scores: { ...s.scores, ['t' + t.team]: Math.max(0, (Number(s.scores?.['t' + t.team]) || 0) - (Number(t.got) || 0)) } };
    return invalid('지원하지 않는 진행입니다.');
  },
  playAct(s, me, d, now) {
    const t = s.turn, mine = s.players[me]?.team === t?.team;
    if (!t) fail('잠시 후 다시 눌러주세요.');
    if (d.act === 'claim') {
      if (!mine || t.phase !== 'ready') fail('지금은 설명할 차례가 아닙니다.');
      if (t.actor && t.actor !== me) fail('다른 친구가 먼저 골랐어요.');
      return { ...s, turn: { ...t, actor: me } };
    }
    if (t.actor !== me) fail('설명하는 사람만 누를 수 있습니다.', 'permission-denied');
    if (d.act === 'begin') return t.phase === 'ready' ? { ...s, turn: { ...t, phase: 'act', endsAt: now + s.seconds * 1000 } } : s;
    if (!['hit', 'pass'].includes(d.act)) invalid('지원하지 않는 요청입니다.');
    if (t.phase !== 'act' || now > t.endsAt + GRACE) fail('시간이 끝났어요.');
    if (Number(d.cursor) !== s.cursor) return s;
    const hit = d.act === 'hit' ? 1 : 0, key = 't' + t.team;
    return { ...s, cursor: s.cursor + 1, turn: { ...t, got: (Number(t.got) || 0) + hit }, scores: { ...s.scores, [key]: (Number(s.scores?.[key]) || 0) + hit } };
  }
};
