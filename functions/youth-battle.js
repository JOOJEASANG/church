'use strict';
/* 공동체 대항전: 여러 공동체의 모임이 같은 문제를 함께 풉니다.
 * 다른 공동체에는 공동체 이름과 점수만 보이고, 멤버 별명은 각 공동체의 모임에만 남습니다.
 * 답은 참가자마다 따로 저장해 많은 사람이 한꺼번에 눌러도 서로 막지 않습니다. */
const { getDatabase } = require('firebase-admin/database');
const { fail, invalid, entries, whole, withRank } = require('./games/shared.js');
const quiz = require('./bible-quiz-v2.js')._room;

const MAX_GROUPS = 6, MISSIONS = 3, MISSION_POINTS = 50;
const ref = (path) => getDatabase().ref(path);
const read = async (path) => (await ref(path).get()).val();
const sizeOf = (b, mid) => Object.values(b.players || {}).filter((v) => v === mid).length;
const same = (a, b) => a.phase === b.phase && Number(a.idx) === Number(b.idx);

async function battleById(bid) {
  const battle = bid && await read(`youthBattles/${bid}`);
  if (!battle) fail('대항전을 찾을 수 없습니다.', 'not-found');
  return battle;
}
/** 새 대항전을 준비합니다. 저장은 open에서 합니다. */
async function prepare(uid, d, text) {
  const missions = Array.isArray(d.missions) ? d.missions : [];
  if (missions.length !== MISSIONS) invalid(`현장 미션 ${MISSIONS}개를 적어주세요.`);
  return { missions: missions.map((m, i) => text(m, 2, 40, `${i + 1}번 미션`)), questions: await quiz.selectQuestions(uid, { pack: d.pack, count: whole(d.count, 5, 15, '문제 수를 확인해주세요.'), difficulty: d.difficulty, audience: d.audience === '일반' ? '일반' : '청소년' }) };
}
async function find(code, gid) {
  const value = String(code).trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(value)) invalid('대항전 코드 6자리를 확인해주세요.');
  const entry = await read(`youthBattleCodes/${value}`);
  const battle = entry && entry.expiresAt > Date.now() ? await read(`youthBattles/${entry.id}`) : null;
  if (!battle) fail('열려 있는 대항전을 찾지 못했습니다. 코드를 확인해주세요.', 'not-found');
  if (battle.step.phase !== 'wait') fail('이미 시작한 대항전입니다.');
  if (Object.values(battle.groups).some((g) => g.gid === gid && !g.left)) fail('우리 공동체가 이미 참가하고 있습니다.', 'already-exists');
  return entry.id;
}
async function open(bid, code, mid, group, state) {
  await ref(`youthBattles/${bid}`).set({ ...state, code, hostMid: mid, step: { phase: 'wait', idx: 0 }, groups: { [mid]: group }, createdAt: Date.now() });
}
async function enter(bid, mid, group) {
  let full = false;
  const result = await ref(`youthBattles/${bid}/groups`).transaction((now) => {
    if (!now) return now;
    full = Object.values(now).filter((g) => !g.left).length >= MAX_GROUPS;
    return full ? undefined : { ...now, [mid]: group };
  }, undefined, false);
  if (full) fail(`한 대항전에는 ${MAX_GROUPS}개 공동체까지 참가할 수 있습니다.`, 'resource-exhausted');
  if (!result.snapshot.exists()) fail('이미 끝난 대항전입니다.');
}
const addPlayer = (bid, guestId, mid) => ref(`youthBattles/${bid}/players/${guestId}`).set(mid);

function board(b, mid) {
  const rows = entries(b.groups).map(([id, g]) => ({ id, name: g.name,
    score: Object.values(b.points?.[id] || {}).reduce((n, v) => n + Number(v), 0) + Object.keys(b.done?.[id] || {}).length * MISSION_POINTS }));
  return withRank(rows, (x, y) => y.score - x.score).sort((x, y) => x.rank - y.rank).map((r) => ({ name: r.name, score: r.score, rank: r.rank, mine: r.id === mid }));
}
/** guestId가 있으면 멤버 화면, 없으면 리더 화면입니다. */
async function view(bid, mid, guestId) {
  const b = await battleById(bid), { phase, idx } = b.step, q = ['quiz', 'answer'].includes(phase) ? b.questions[idx] : null;
  const answers = b.answers?.['q' + idx] || {}, ours = Object.keys(answers).filter((id) => b.players?.[id] === mid).length;
  const mine = guestId ? answers[guestId] : undefined;
  return {
    phase, idx: Number(idx), total: b.questions.length, rows: board(b, mid), size: sizeOf(b, mid), answered: ours,
    question: q ? quiz.publicQuestion(q) : null,
    solution: phase === 'answer' ? { answer: Number(q.answer), reference: q.reference || '', explanation: q.explanation || '' } : null,
    missions: ['mission', 'over'].includes(phase) ? b.missions.map((text, i) => ({ text, done: Boolean(b.done?.[mid]?.['m' + i]) })) : [],
    ...(guestId ? { selected: mine === undefined ? null : Number(mine) } : { code: b.code, host: b.hostMid === mid,
      groups: entries(b.groups).filter(([, g]) => !g.left).map(([id, g]) => ({ name: g.name, size: sizeOf(b, id), mine: id === mid })) })
  };
}
async function moveTo(bid, from, to) {
  const result = await ref(`youthBattles/${bid}/step`).transaction((now) => (now && !same(now, from) ? undefined : now ? to : now), undefined, false);
  return result.committed && result.snapshot.exists();
}
async function start(bid, mid) {
  const b = await battleById(bid);
  if (b.hostMid !== mid) fail('대항전을 연 공동체의 리더가 시작합니다.', 'permission-denied');
  if (b.step.phase !== 'wait') return;
  const ready = entries(b.groups).filter(([id, g]) => !g.left && sizeOf(b, id));
  if (ready.length < 2) fail('두 공동체 이상에 참가자가 들어온 뒤 시작해주세요.');
  if (!await moveTo(bid, b.step, { phase: 'quiz', idx: 0 })) return;
  const updates = {};
  for (const [id, g] of entries((await battleById(bid)).groups)) if (!g.left) updates[`youthMeetings/${id}/status`] = 'game';
  await ref('/').update(updates);
}
async function next(bid, mid, d) {
  const b = await battleById(bid), from = b.step;
  if (b.hostMid !== mid) fail('대항전을 연 공동체의 리더가 진행합니다.', 'permission-denied');
  if (d.phase !== from.phase || Number(d.idx) !== Number(from.idx)) return; // 두 번 눌러도 한 단계만 넘어갑니다.
  if (from.phase === 'quiz') {
    if (!await moveTo(bid, from, { phase: 'answer', idx: from.idx })) return;
    // 답을 닫은 뒤 다시 읽어 점수를 냅니다. 인원이 달라도 공평하도록 맞힌 비율로 계산합니다.
    const now = await battleById(bid), key = 'q' + from.idx, answers = now.answers?.[key] || {}, right = Number(now.questions[from.idx].answer), updates = {};
    for (const id of Object.keys(now.groups)) {
      const correct = Object.entries(answers).filter(([who, v]) => now.players?.[who] === id && Number(v) === right).length;
      updates[`${id}/${key}`] = Math.round(100 * correct / Math.max(1, sizeOf(now, id)));
    }
    await ref(`youthBattles/${bid}/points`).update(updates);
  } else if (from.phase === 'answer') {
    const last = Number(from.idx) + 1 >= b.questions.length;
    await moveTo(bid, from, last ? { phase: 'mission', idx: from.idx } : { phase: 'quiz', idx: Number(from.idx) + 1 });
  } else if (from.phase === 'mission') await moveTo(bid, from, { phase: 'over', idx: from.idx });
}
async function mission(bid, mid, d) {
  const b = await battleById(bid), i = whole(d.index, 0, MISSIONS - 1, '미션을 다시 선택해주세요.');
  if (b.step.phase !== 'mission') fail('현장 미션 시간에만 확인할 수 있습니다.');
  await ref(`youthBattles/${bid}/done/${mid}/m${i}`).set(d.done === '1' || d.done === true ? true : null);
}
async function answer(bid, guestId, d) {
  const b = await battleById(bid), selected = whole(d.selected, 0, 3, '답을 선택해주세요.');
  if (b.step.phase !== 'quiz' || Number(d.idx) !== Number(b.step.idx)) fail('이 문제의 답 제출이 끝났습니다.');
  const result = await ref(`youthBattles/${bid}/answers/q${b.step.idx}/${guestId}`).transaction((now) => (now === null ? selected : undefined), undefined, false);
  if (!result.committed) fail('이미 답한 문제입니다.', 'already-exists');
}
/** 연 공동체가 나눔으로 넘어가거나 마치면 다른 공동체도 결과 화면으로 갑니다. */
async function finish(bid, mid) {
  const b = await read(`youthBattles/${bid}`);
  if (b?.hostMid === mid) await ref(`youthBattles/${bid}/step/phase`).set('over');
}
/** 모임을 닫을 때: 마지막 공동체면 대항전을 지우고, 아니면 나간 것으로 표시합니다. */
async function collectLeave(updates, bid, mid) {
  const b = await read(`youthBattles/${bid}`);
  if (!b) return;
  if (entries(b.groups).every(([id, g]) => id === mid || g.left)) {
    updates[`youthBattles/${bid}`] = null;
    if (b.code) updates[`youthBattleCodes/${b.code}`] = null;
    return;
  }
  updates[`youthBattles/${bid}/groups/${mid}/left`] = true;
  if (b.hostMid === mid) updates[`youthBattles/${bid}/step/phase`] = 'over';
}
module.exports = { prepare, find, open, enter, addPlayer, view, start, next, mission, answer, finish, collectLeave };
