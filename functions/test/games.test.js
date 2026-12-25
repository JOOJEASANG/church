'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { gameOf } = require('../games/index.js');
const text = (v, min, max) => { const s = String(v ?? '').trim(); if (s.length < min || s.length > max) throw Object.assign(new Error('길이'), { code: 'invalid-argument' }); return s; };
const code = (expected, run) => assert.throws(run, (e) => { assert.equal(e.code, expected, e.message); return true; });
const people = (...teams) => Object.fromEntries(teams.map((team, i) => ['p' + (i + 1), { name: '참가' + (i + 1), ...(team ? { team } : {}) }]));

test('놀이 이름은 등록된 것만 인정한다', () => {
  for (const type of ['constructor', '__proto__', '', undefined, 'quiz']) assert.equal(gameOf(type), null);
});

test('몸으로 말해요: 차례, 설명하는 사람만 낱말, 시간, 점수', () => {
  const g = gameOf('charades');
  code('invalid-argument', () => g.create({ teams: 2, rounds: 1, seconds: 60, packs: [] }, text));
  code('invalid-argument', () => g.create({ teams: 1, rounds: 1, seconds: 60, packs: ['인물'] }, text));
  let s = { ...g.create({ teams: 3, rounds: 1, seconds: 60, packs: ['인물', '없는 묶음'], words: '우리 목사님, 노아' }, text), players: people(1, 1, 3) };
  assert.equal(s.words.length, 31, '겹치는 낱말은 한 번만');
  s = g.start(s);
  assert.equal(g.host(s, 0).turn.total, 2, '사람이 없는 2조는 건너뜁니다');
  code('failed-precondition', () => g.playAct(s, 'p3', { act: 'claim' }, 0));
  s = g.playAct(s, 'p1', { act: 'claim' }, 0);
  code('failed-precondition', () => g.playAct(s, 'p2', { act: 'claim' }, 0));
  code('permission-denied', () => g.playAct(s, 'p2', { act: 'begin' }, 0));
  s = g.playAct(s, 'p1', { act: 'begin' }, 1000);
  assert.ok(g.play(s, 'p1', 1000).turn.word);
  for (const view of [g.play(s, 'p2', 1000), g.play(s, 'p3', 1000), g.host(s, 1000)]) assert.equal(view.turn.word, undefined);
  s = g.playAct(s, 'p1', { act: 'hit', cursor: 0 }, 2000);
  assert.equal(g.playAct(s, 'p1', { act: 'hit', cursor: 0 }, 2001), s, '두 번 눌러도 한 번만');
  s = g.playAct(s, 'p1', { act: 'pass', cursor: 1 }, 3000);
  assert.equal(g.host(s, 3000).board[0].text, '1개');
  assert.equal(g.host(s, 61001).turn.phase, 'end');
  code('failed-precondition', () => g.playAct(s, 'p1', { act: 'hit', cursor: 2 }, 70000));
  assert.equal(g.host(g.hostAct(s, { act: 'reset', no: 1 }), 3000).board[0].text, '0개', '다시 하면 이번 점수를 뺍니다');
  s = g.hostAct(s, { act: 'next', no: 1 });
  assert.equal(s.turn.team, 3);
  assert.equal(g.hostAct(s, { act: 'next', no: 1 }), s);
  s = g.hostAct(s, { act: 'next', no: 2 });
  assert.equal(s.turn.phase, 'over');
});

test('보물찾기: 나누기, 조각 찾기, 순서 맞추기', () => {
  const g = gameOf('treasure'), verse = '주의 말씀은 내 발에 등이요 내 길에 빛이니이다';
  for (let n = 1; n <= 8; n += 1) { const p = g._split(verse, n); assert.equal(p.length, n); assert.equal(p.join(' '), verse); assert.ok(p.every(Boolean)); }
  code('invalid-argument', () => g.create({ teams: 2, count: 10, verse }, text));
  let s = { ...g.create({ teams: 2, count: 4, verse }, text), players: people(1, 2) };
  const codes = s.pieces.map((p) => p.code);
  code('not-found', () => g.playAct(s, 'p1', { act: 'find', code: 'ZZZZZ' }, 1));
  code('invalid-argument', () => g.playAct(s, 'p1', { act: 'order', codes }, 1));
  codes.forEach((c, i) => { s = g.playAct(s, 'p1', { act: 'find', code: c.toLowerCase() }, i + 1); });
  assert.equal(g.playAct(s, 'p1', { act: 'find', code: codes[0] }, 9), s);
  assert.equal(g.play(s, 'p2', 9, 'game').found.length, 0);
  assert.equal(g.play(s, 'p1', 9, 'game').verse, undefined);
  code('failed-precondition', () => g.playAct(s, 'p1', { act: 'order', codes: [...codes].reverse() }, 10));
  code('invalid-argument', () => g.playAct(s, 'p1', { act: 'order', codes: [codes[0], codes[0], codes[1], codes[2]] }, 10));
  s = g.playAct(s, 'p1', { act: 'order', codes }, 11);
  assert.equal(g.play(s, 'p1', 12, 'game').verse, verse);
  assert.deepEqual(g.host(s).board.map((b) => [b.rank, b.done]), [[1, true], [2, false]]);
});

test('가룟 유다를 찾아라: 역할, 밤, 투표, 승패', () => {
  const g = gameOf('mafia');
  const make = (n) => g.start({ players: people(...Array(n).fill(0)) });
  for (const [n, spies] of [[5, 1], [8, 2], [12, 3], [30, 4]]) {
    const roles = Object.values(make(n).players).map((p) => p.role), count = (r) => roles.filter((x) => x === r).length;
    assert.deepEqual([count('judas'), count('nathan'), count('samaritan')], [spies, 1, 1]);
  }
  let s = make(8);
  const by = (role) => Object.keys(s.players).filter((id) => s.players[id].role === role);
  const [j1, j2] = by('judas'), [n] = by('nathan'), [m] = by('samaritan'), [a, b, c, e] = by('disciple');
  const next = () => { s = g.hostAct(s, { act: 'next', phase: s.phase, day: s.day }); };
  const choose = (me, id) => { s = g.playAct(s, me, { act: 'choose', phase: s.phase, id }); };
  assert.ok(!JSON.stringify(g.host(s)).includes('judas'), '큰 화면에 역할이 나오지 않습니다');
  assert.deepEqual(g.play(s, j1).me.friends, [s.players[j2].name]);
  assert.equal(g.play(s, a).me.friends, undefined);
  code('failed-precondition', () => choose(j1, a));
  next();
  code('invalid-argument', () => choose(j1, j1));
  code('invalid-argument', () => choose(j1, 'constructor'));
  assert.ok(Object.keys(s.players).every((id) => g.play(s, id).me.choices.length === 8), '목록 길이로 역할이 드러나지 않습니다');
  choose(j1, a); choose(j2, a); choose(m, a); choose(n, j1); choose(b, c);
  assert.deepEqual(g.play(s, n).me.check, { name: s.players[j1].name, judas: true });
  assert.equal(g.play(s, b).me.check, undefined);
  assert.ok(!JSON.stringify(g.play(s, b)).includes('"judas":true'));
  code('failed-precondition', () => choose(n, j2));
  const before = s; next();
  assert.equal(s.news.kind, 'saved');
  assert.equal(g.hostAct(s, { act: 'next', phase: before.phase, day: before.day }), s, '두 번 눌러도 한 단계만');
  next();
  code('invalid-argument', () => choose(a, a));
  choose(a, j1); choose(b, j2); next();
  assert.equal(s.news.kind, 'tie');
  next(); choose(j1, a); next();
  assert.equal(s.players[a].out, true);
  next(); code('failed-precondition', () => choose(a, j1));
  choose(b, j1); choose(c, j1); choose(e, j1); choose(j1, b); next();
  assert.deepEqual([s.news.kind, s.news.judas, s.phase], ['voted', true, 'result']);
  next(); next(); next(); choose(b, j2); next();
  assert.deepEqual([s.phase, s.win], ['over', 'disciples']);
  assert.equal(g.host(s).roles.length, 8);
  s = g.hostAct(s, { act: 'again' });
  assert.ok(s.phase === 'role' && Object.values(s.players).every((p) => p.role && !p.out));
  // 유다가 절반이 되면 유다의 승리
  s = make(5); const spy = by('judas')[0];
  for (const id of Object.keys(s.players).filter((x) => x !== spy).slice(0, 3)) { while (s.phase !== 'night') next(); choose(spy, id); next(); if (s.phase === 'over') break; }
  assert.equal(s.win, 'judas');
});

test('비밀 천사: 짝, 날짜, 공개, 빠진 사람', () => {
  const g = gameOf('angel'), t0 = Date.UTC(2026, 11, 23, 14, 0); // 한국 시간 밤 11시
  code('invalid-argument', () => g.create({ days: 30 }));
  let s = g.start({ ...g.create({ days: 3 }), players: people(0, 0, 0, 0) }, t0);
  const ids = Object.keys(s.players);
  assert.equal(new Set(ids.map((id) => s.players[id].to)).size, 4);
  assert.ok(ids.every((id) => s.players[id].to !== id));
  assert.equal(g.play(s, 'p1', t0).day, 1);
  assert.equal(g.play(s, 'p1', t0 + 2 * 3600000).day, 2, '한국 시간 자정에 바뀝니다');
  assert.equal(g.play(s, 'p1', t0 + 30 * 86400000).day, 3);
  assert.equal(g.play(s, 'p1', t0).from, undefined);
  s = g.playAct(s, 'p1', { act: 'done', day: 1 }, t0);
  assert.equal(g.playAct(s, 'p1', { act: 'done', day: 1 }, t0).players.p1.done.d1, true);
  code('failed-precondition', () => g.playAct(s, 'p1', { act: 'done', day: 1 }, t0 + 2 * 3600000));
  s = g.hostAct(s, { act: 'drop', id: 'p2' });
  assert.equal(Object.keys(s.players).length, 3);
  assert.ok(Object.entries(s.players).every(([id, p]) => p.to !== id && s.players[p.to]));
  code('failed-precondition', () => g.hostAct(s, { act: 'drop', id: 'p1' }));
  s = g.hostAct(s, { act: 'reveal' });
  assert.ok(g.play(s, 'p1', t0).from);
});

test('이야기와 미션 묶음: 고른 것이 이어지고 잘못된 값은 기본으로', () => {
  const m = gameOf('mafia'), a = gameOf('angel'), people5 = people(0, 0, 0, 0, 0);
  let s = m.start({ ...m.create({ story: 'achan' }), players: people5 });
  assert.equal(m.host(s).story, 'achan');
  s = m.hostAct({ ...s, phase: 'over' }, { act: 'again' });
  assert.equal(m.host(s).story, 'achan', '한 판 더 해도 같은 이야기');
  assert.equal(m.create({ story: 'constructor' }).story, 'supper');
  const mission = (pack) => a.play(a.start({ ...a.create({ days: 3, pack }), players: people5 }, 1000), 'p1', 1000).mission;
  assert.notEqual(mission('prayer'), mission('friend'));
  assert.equal(mission('constructor'), mission('friend'));
});
