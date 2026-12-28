const test = require('node:test');
const assert = require('node:assert/strict');
const { CHAPTERS, portions } = require('../bible-chapters');

test('성경 장 수와 읽기표 나누기', () => {
  const sum = (list) => list.reduce((n, [, c]) => n + c, 0);
  assert.equal(CHAPTERS.length, 66);
  assert.deepEqual([sum(CHAPTERS.slice(0, 39)), sum(CHAPTERS.slice(39))], [929, 260]);
  assert.deepEqual(Object.fromEntries(CHAPTERS.filter(([b]) => ['시편', '이사야', '마가복음', '요한계시록', '오바댜'].includes(b))), { 시편: 150, 이사야: 66, 오바댜: 1, 마가복음: 16, 요한계시록: 22 });
  assert.equal(portions('마태복음', '요한계시록', 3).length, 87);
  assert.equal(portions('창세기', '요한계시록', 4).length, 298);
  assert.equal(portions('시편', '시편', 3)[49], '시편 148~150편');
  assert.deepEqual(portions('룻기', '사무엘상', 3).slice(0, 2), ['룻기 1~3장', '룻기 4장, 사무엘상 1~2장']);
});
