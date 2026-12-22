const test = require('node:test');
const assert = require('node:assert/strict');
const { shuffleOptions } = require('../bible-quiz-v2.js')._testing;
const bank = [...require('../bible-quiz-data'), ...require('../bible-quiz-expanded-data')];

test('보기를 섞어도 정답 내용은 같고 정답 위치가 한쪽에 몰리지 않는다', () => {
  const counts = [0, 0, 0, 0];
  for (let round = 0; round < 20; round += 1) for (const q of bank) {
    const mixed = shuffleOptions(q);
    assert.equal(mixed.options[mixed.answer], q.options[q.answer]);
    assert.deepEqual([...mixed.options].sort(), [...q.options].sort());
    counts[mixed.answer] += 1;
  }
  const total = bank.length * 20;
  for (const n of counts) assert.ok(n / total > 0.2 && n / total < 0.3, counts.join('/'));
});
