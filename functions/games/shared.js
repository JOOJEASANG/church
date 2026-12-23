'use strict';
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');

const fail = (message, code = 'failed-precondition') => { throw new HttpsError(code, message); };
const invalid = (message) => fail(message, 'invalid-argument');
const entries = (v) => Object.entries(v && typeof v === 'object' ? v : {});
const players = (s) => entries(s.players).map(([id, p]) => ({ id, ...p }));
function whole(v, min, max, message) {
  const n = Number(v);
  if (v === null || v === '' || typeof v === 'boolean' || !Number.isInteger(n) || n < min || n > max) invalid(message);
  return n;
}
function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) { const j = crypto.randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
const pick = (list) => list[crypto.randomInt(list.length)];
/** compare(a, b)가 음수면 a가 앞섭니다. 기록이 같으면 같은 순위입니다. */
const withRank = (rows, compare) => rows.map((row) => ({ ...row, rank: 1 + rows.filter((x) => compare(x, row) < 0).length }));
const teamNumbers = (s) => Array.from({ length: Number(s.teams) }, (_, i) => i + 1);
const teamCount = (v) => whole(v, 2, 10, '조는 2~10개까지 만들 수 있습니다.');
module.exports = { fail, invalid, entries, players, whole, shuffle, pick, withRank, teamNumbers, teamCount };
