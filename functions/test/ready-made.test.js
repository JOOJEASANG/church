const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DAILY, SPECIAL, dailyFor } = require('../daily-share');
const rooms = require('../escape-ready');
const read = (file) => fs.readFileSync(path.join(__dirname, '../../public', file), 'utf8');

test('오늘의 나눔: 말씀이 검증된 개역한글 본문과 같습니다', () => {
  const verses = read('bible-daily-qt.js') + read('group/games.js');
  for (const [ref, text, question] of [...DAILY, ...Object.values(SPECIAL)]) {
    assert.ok(verses.includes(ref) && verses.includes(text), ref);
    assert.ok(question.endsWith('?') || question.endsWith('.'), ref);
  }
  assert.equal(new Set(DAILY.map(([ref]) => ref)).size, DAILY.length);
  assert.equal(dailyFor('2026-12-25').ref, '누가복음 2:11');
  assert.notEqual(dailyFor('2026-03-01').ref, dailyFor('2026-03-02').ref);
});
test('제공 방탈출: 조각을 모으면 마지막 답이 됩니다', () => {
  const last = Object.values(rooms).map((r) => r.steps.map((s) => s.fragment).join(''));
  assert.deepEqual(last, ['임마누엘', '여호와닛시', '여호와는나의목자시니']);
  for (const r of Object.values(rooms)) for (const s of r.steps) assert.ok(s.hints.length >= 2 && s.answer, s.title);
});
