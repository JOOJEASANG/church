'use strict';
/* 비밀 천사: 서로 모르게 한 사람을 챙기고 매일 작은 미션을 합니다. 마지막 날 함께 공개합니다. */
const { fail, invalid, players, whole, shuffle } = require('./shared.js');

const DAY = 24 * 60 * 60 * 1000;
const PACKS = { friend: ['친구의 이름을 넣어 하루에 세 번 기도하기', '친구에게 먼저 웃으며 인사하기', '친구의 좋은 점 세 가지를 찾아 적어두기', '친구에게 어울리는 말씀 한 구절 골라두기',
  '친구가 요즘 좋아하는 것 알아내기', '들키지 않게 친구를 칭찬하기', '친구에게 간식이나 작은 도움 건네기', '친구의 고민이 풀리도록 기도하기', '모두에게 친절해서 정체 숨기기',
  '친구에게 고마웠던 일 떠올려 적기', '친구를 위해 자리나 순서 양보하기', '친구가 좋아할 찬양 한 곡 골라두기', '친구에게 줄 짧은 손편지 쓰기', '마지막 날 전할 축복의 말 준비하기'],
  family: ['이름을 부르며 하루에 세 번 기도하기', '먼저 따뜻하게 안부 묻기', '좋아하는 음식 알아내기', '들키지 않게 집안일이나 짐 하나 덜어주기', '고마웠던 일 한 가지 말로 전하기', '이야기를 끝까지 들어주기', '좋아하는 간식 슬쩍 놓아두기',
    '건강을 위해 기도하기', '어울리는 말씀 한 구절 골라두기', '모두에게 친절해서 정체 숨기기', '요즘 힘든 일은 없는지 살피기', '함께 찍은 사진 찾아보기', '짧은 손편지 쓰기', '마지막 날 전할 축복의 말 준비하기'],
  prayer: ['감사한 점 세 가지를 떠올리며 기도하기', '시편 23편을 읽고 친구를 위해 기도하기', '오늘 하루의 평안을 위해 기도하기', '친구의 가족을 위해 기도하기', '친구가 하는 일이나 공부를 위해 기도하기', '건강을 위해 기도하기', '민수기 6장 24-26절로 축복하기',
    '걱정을 하나님께 맡기도록 기도하기', '좋은 만남을 위해 기도하기', '친구가 말씀과 가까워지도록 기도하기', '마음의 기쁨을 위해 기도하기', '미래와 꿈을 위해 기도하기', '친구를 위한 기도문 한 줄 쓰기', '그동안의 기도를 모아 축복의 말 준비하기']
};
const missionsOf = (s) => PACKS[s.pack] || PACKS.friend;
// 한국 시간 자정에 새 미션으로 바뀝니다.
const dayOf = (s, now) => {
  const date = (t) => Math.floor((t + 9 * 60 * 60 * 1000) / DAY);
  return Math.min(s.days, date(now) - date(s.startedAt) + 1);
};
const doneCount = (p) => Object.keys(p.done || {}).length;
const common = (s, now) => (s.startedAt ? { days: s.days, day: dayOf(s, now), revealed: Boolean(s.revealed), done: players(s).reduce((n, p) => n + doneCount(p), 0) } : { days: s.days });
module.exports = {
  min: 3,
  max: 60,
  closed: true, // 짝을 정한 뒤에는 새로 들어올 수 없습니다.
  aside: true, // 여러 날 이어지므로 다른 모임을 열어도 닫지 않습니다.
  daysOf: (s) => s.days + 2,
  create: (d) => ({ pack: Object.hasOwn(PACKS, String(d.pack || '')) ? d.pack : 'friend', days: whole(d.days, 2, 14, '기간은 2~14일로 정해주세요.') }),
  start(s, now) {
    const ids = shuffle(Object.keys(s.players)); // 한 줄로 이어 자기 자신이 나오지 않게 합니다.
    return { ...s, startedAt: now, players: Object.fromEntries(ids.map((id, i) => [id, { ...s.players[id], to: ids[(i + 1) % ids.length] }])) };
  },
  host: (s, now) => ({ ...common(s, now), list: players(s).map((p) => ({ id: p.id, name: p.name, to: s.players[p.to]?.name || '', done: doneCount(p) })) }),
  play(s, me, now) {
    const view = common(s, now), p = s.players[me] || {};
    if (!s.startedAt) return view;
    return { ...view, to: s.players[p.to]?.name || '', mission: missionsOf(s)[(view.day - 1) % missionsOf(s).length], today: Boolean(p.done?.['d' + view.day]), count: doneCount(p),
      ...(s.revealed ? { from: players(s).find((x) => x.to === me)?.name || '' } : {}) };
  },
  hostAct(s, d) {
    if (d.act === 'reveal') return { ...s, revealed: true };
    if (d.act !== 'drop') return invalid('지원하지 않는 진행입니다.');
    const id = String(d.id ?? ''), gone = Object.hasOwn(s.players, id) ? s.players[id] : null;
    if (!gone) return s;
    if (Object.keys(s.players).length <= 3) fail('세 명보다 적으면 이어갈 수 없습니다.');
    // 빠진 사람이 챙기던 친구를 그 사람의 천사가 이어받습니다.
    const { [id]: _gone, ...rest } = s.players;
    return { ...s, players: Object.fromEntries(Object.entries(rest).map(([key, p]) => [key, p.to === id ? { ...p, to: gone.to } : p])) };
  },
  playAct(s, me, d, now) {
    if (d.act !== 'done') invalid('지원하지 않는 요청입니다.');
    const day = dayOf(s, now), p = s.players[me];
    if (s.revealed) fail('비밀 천사가 모두 공개됐어요.');
    if (Number(d.day) !== day) fail('날짜가 바뀌었어요. 새 미션을 확인해주세요.');
    return { ...s, players: { ...s.players, [me]: { ...p, done: { ...p.done, ['d' + day]: true } } } };
  }
};
