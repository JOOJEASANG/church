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
