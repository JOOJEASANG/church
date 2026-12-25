'use strict';
/* 가룟 유다를 찾아라 (마피아 방식): 밤에 몰래 고르고, 낮에 얼굴을 보며 이야기하고, 투표합니다. 역할은 각자의 폰에만 보입니다. */
const { fail, invalid, entries, players, shuffle, pick } = require('./shared.js');

// 이야기는 이름만 바꾸고 규칙은 같습니다. 문구는 화면(games.js)에 있습니다.
const STORIES = ['supper', 'achan', 'wall'];
const alive = (s) => players(s).filter((p) => p.role && !p.out);
const judas = (list) => list.filter((p) => p.role === 'judas');
const spiesFor = (n) => Math.min(4, Math.max(1, Math.floor(n / 4)));
const nameOf = (s, id) => s.players[id]?.name || '';
/** 가장 많이 뽑힌 사람들 */
function top(votes) {
  const count = {};
  Object.values(votes || {}).forEach((id) => { count[id] = (count[id] || 0) + 1; });
  const most = Math.max(0, ...Object.values(count));
  return Object.keys(count).filter((id) => count[id] === most);
}
function winner(s) {
  const list = alive(s), bad = judas(list).length;
  if (!bad) return 'disciples';
  return bad >= list.length - bad ? 'judas' : null;
}
const settle = (s, phase) => { const win = winner(s); return win ? { ...s, phase: 'over', win } : { ...s, phase }; };
const leave = (s, id) => ({ ...s, players: { ...s.players, [id]: { ...s.players[id], out: true } } });
function deal(s) {
  const ids = shuffle(Object.keys(s.players)), n = spiesFor(ids.length), roles = {};
  ids.forEach((id, i) => { roles[id] = i < n ? 'judas' : i === n ? 'nathan' : i === n + 1 ? 'samaritan' : 'disciple'; });
  return { phase: 'role', day: 0, story: s.story || STORIES[0], players: Object.fromEntries(entries(s.players).map(([id, p]) => [id, { name: p.name, role: roles[id] }])) };
}
function endNight(s) {
  const acts = s.acts || {}, targets = {};
  judas(alive(s)).forEach((p) => { if (acts[p.id]) targets[p.id] = acts[p.id]; });
  const chosen = top(targets), target = chosen.length ? pick(chosen) : null;
  const saved = alive(s).some((p) => p.role === 'samaritan' && acts[p.id] === target);
  const { acts: _a, votes: _v, ...rest } = s;
  if (!target || saved) return { ...rest, phase: 'day', news: { kind: target ? 'saved' : 'quiet' } };
  return settle({ ...leave(rest, target), news: { kind: 'left', name: nameOf(s, target) } }, 'day');
}
function endVote(s) {
  const chosen = top(s.votes), { votes: _v, ...rest } = s;
  if (chosen.length !== 1) return { ...rest, phase: 'result', news: { kind: 'tie' } };
  const id = chosen[0];
  return settle({ ...leave(rest, id), news: { kind: 'voted', name: nameOf(s, id), judas: s.players[id].role === 'judas' } }, 'result');
}
const NEXT = {
  role: (s) => ({ ...s, phase: 'night', day: s.day + 1, news: null, checks: null }),
  night: endNight,
  day: (s) => ({ ...s, phase: 'vote', votes: null }),
  vote: endVote,
  result: (s) => ({ ...s, phase: 'night', day: s.day + 1, news: null, checks: null })
};
const common = (s) => {
  const list = alive(s), acted = Object.keys((s.phase === 'vote' ? s.votes : s.acts) || {}).length;
  return { story: s.story || STORIES[0], phase: s.phase || 'role', day: Number(s.day) || 0, news: s.news || null, win: s.win || null, alive: list.map((p) => p.name), out: players(s).filter((p) => p.out).map((p) => p.name), acted, need: list.length,
    ...(s.phase === 'over' ? { roles: players(s).filter((p) => p.role).map((p) => ({ name: p.name, role: p.role })) } : {}) };
};
module.exports = {
  min: 5,
  max: 30,
  create: (d) => ({ phase: 'role', day: 0, story: STORIES.includes(d.story) ? d.story : STORIES[0] }),
  start: deal,
  host: common,
  play(s, me) {
    const p = s.players[me] || {}, view = common(s), chosen = (s.phase === 'vote' ? s.votes : s.acts)?.[me];
    const mine = { role: p.role || '', out: Boolean(p.out), chosen: chosen || '' };
    // 역할이 드러나지 않게 밤에는 모두에게 자기 이름까지 같은 목록을 보냅니다. 번호는 이름과 연결되는 임시 참가 번호입니다.
    if (p.role && !p.out && ['night', 'vote'].includes(s.phase)) mine.choices = alive(s).filter((x) => x.id !== me || s.phase === 'night').map((x) => ({ id: x.id, name: x.name }));
    if (p.role === 'judas') mine.friends = players(s).filter((x) => x.role === 'judas' && x.id !== me).map((x) => x.name);
    if (p.role === 'nathan' && s.checks) mine.check = s.checks;
    return { ...view, me: mine };
  },
  hostAct(s, d) {
    if (d.act === 'again') return s.phase === 'over' ? deal(s) : s;
    if (d.act !== 'next') return invalid('지원하지 않는 진행입니다.');
    // 두 번 눌러도 한 단계만 넘어갑니다.
    if (d.phase !== s.phase || Number(d.day) !== s.day || !NEXT[s.phase]) return s;
    return NEXT[s.phase](s);
  },
  playAct(s, me, d) {
    if (d.act !== 'choose') invalid('지원하지 않는 요청입니다.');
    const p = s.players[me];
    if (!p.role) fail('이번 판이 끝나면 함께할 수 있어요.');
    if (p.out) fail('이번 판에서는 지켜봐주세요.');
    if (d.phase !== s.phase || !['night', 'vote'].includes(s.phase)) fail('지금은 고를 수 없습니다.');
    const id = String(d.id ?? ''), target = Object.hasOwn(s.players, id) ? s.players[id] : null;
    if (!target?.role || target.out || (id === me && (s.phase === 'vote' || ['judas', 'nathan'].includes(p.role)))) invalid('다른 사람을 골라주세요.');
    if (s.phase === 'vote') return { ...s, votes: { ...s.votes, [me]: id } };
    if (p.role === 'nathan') {
      if (s.acts?.[me]) fail('하룻밤에 한 명만 알아볼 수 있습니다.');
      return { ...s, acts: { ...s.acts, [me]: id }, checks: { name: target.name, judas: target.role === 'judas' } };
    }
    return { ...s, acts: { ...s.acts, [me]: id } };
  }
};
