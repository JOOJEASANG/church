'use strict';
/* 말씀 보물찾기: 숨긴 QR에서 말씀 조각을 모으고, 순서를 맞춰 한 구절을 완성합니다. */
const crypto = require('node:crypto');
const { fail, invalid, entries, whole, withRank, teamNumbers, teamCount } = require('./shared.js');

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 5 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');
/** 낱말을 자르지 않고 글자 수가 비슷하게 나눕니다. */
function split(verse, count) {
  const words = verse.split(/\s+/).filter(Boolean);
  if (words.length < count) invalid(`말씀이 짧습니다. 조각을 ${words.length}개 이하로 줄여주세요.`);
  const out = [];
  let rest = words;
  for (let left = count; left > 0; left -= 1) {
    const goal = rest.join('').length / left;
    let n = 1;
    while (n < rest.length - (left - 1) && rest.slice(0, n).join('').length + rest[n].length / 2 <= goal) n += 1;
    out.push(rest.slice(0, left === 1 ? rest.length : n).join(' '));
    rest = rest.slice(n);
  }
  return out;
}
const foundBy = (s, no) => entries(s.found?.['t' + no]).map(([code, f]) => ({ code, ...f })).sort((a, b) => a.at - b.at);
const board = (s) => withRank(teamNumbers(s).map((no) => {
  const list = foundBy(s, no);
  return { no, count: list.length, solved: Number(s.solved?.['t' + no]) || 0, last: list.at(-1)?.at || 0 };
}), (a, b) => Boolean(b.solved) - Boolean(a.solved) || a.solved - b.solved || b.count - a.count || a.last - b.last)
  .map((r) => ({ no: r.no, rank: r.rank, done: Boolean(r.solved), text: r.solved ? '완성!' : `${r.count} / ${s.pieces.length}조각` }));
module.exports = {
  teams: true,
  days: 3, // 미리 QR을 인쇄해 숨길 수 있게 합니다.
  create(d, text) {
    const teams = teamCount(d.teams), count = whole(d.count, 3, 10, '조각은 3~10개까지 만들 수 있습니다.');
    const codes = new Set();
    while (codes.size < count) codes.add(newCode());
    return { teams, pieces: split(text(d.verse, 10, 200, '말씀 본문'), count).map((value, i) => ({ code: [...codes][i], text: value })) };
  },
  start: (s) => s,
  host: (s) => ({ board: board(s), total: s.pieces.length, verse: s.pieces.map((p) => p.text).join(' ') }),
  play(s, me, _now, status) {
    const team = s.players[me]?.team, solved = Boolean(s.solved?.['t' + team]);
    return { board: board(s), total: s.pieces.length, solved,
      ...(solved || status === 'share' ? { verse: s.pieces.map((p) => p.text).join(' ') } : {}),
      found: foundBy(s, team).map((f) => ({ code: f.code, name: f.name, text: s.pieces.find((p) => p.code === f.code)?.text || '' })) };
  },
  hostAct: () => invalid('지원하지 않는 진행입니다.'),
  playAct(s, me, d, now) {
    const { team, name } = s.players[me], key = 't' + team;
    if (d.act === 'find') {
      const code = String(d.code ?? '').trim().toUpperCase();
      if (!s.pieces.some((p) => p.code === code)) fail('이 보물찾기의 조각이 아니에요. 코드를 확인해주세요.', 'not-found');
      if (s.found?.[key]?.[code]) return s;
      return { ...s, found: { ...s.found, [key]: { ...s.found?.[key], [code]: { name, at: now } } } };
    }
    if (d.act !== 'order') invalid('지원하지 않는 요청입니다.');
    if (s.solved?.[key]) return s;
    const codes = Array.isArray(d.codes) ? d.codes.map(String) : [];
    if (codes.length !== s.pieces.length || new Set(codes).size !== codes.length || codes.some((c) => !s.found?.[key]?.[c])) invalid('찾은 조각을 모두 한 번씩 놓아주세요.');
    const value = (c) => s.pieces.find((p) => p.code === c).text;
    if (codes.some((c, i) => value(c) !== s.pieces[i].text)) fail('순서가 조금 달라요. 다시 맞춰보세요!');
    return { ...s, solved: { ...s.solved, [key]: now } };
  },
  sheet: (s) => s.pieces.map((p, i) => ({ no: i + 1, code: p.code })),
  _split: split
};
