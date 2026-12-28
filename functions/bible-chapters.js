'use strict';
/** 성경 66권의 장 수 (구약 929장, 신약 260장) */
const { BOOKS } = require('./bible-quiz-taxonomy');
const COUNTS = [50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31, 12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
  28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5, 5, 3, 5, 1, 1, 1, 22];
const CHAPTERS = BOOKS.map((book, i) => [book, COUNTS[i]]);
/** 처음 책부터 끝 책까지를 하루 분량으로 나눈 이름들. 예: "마태복음 1~3장", "룻기 4장, 사무엘상 1장" */
function portions(from, to, perDay) {
  const list = CHAPTERS.slice(BOOKS.indexOf(from), BOOKS.indexOf(to) + 1).flatMap(([book, n]) => Array.from({ length: n }, (_, i) => [book, i + 1]));
  const days = [];
  for (let i = 0; i < list.length; i += perDay) {
    const parts = [];
    for (const [book, chapter] of list.slice(i, i + perDay)) {
      const last = parts.at(-1);
      if (last?.book === book) last.to = chapter; else parts.push({ book, from: chapter, to: chapter });
    }
    days.push(parts.map((p) => `${p.book} ${p.from}${p.to > p.from ? `~${p.to}` : ''}${p.book === '시편' ? '편' : '장'}`).join(', '));
  }
  return days;
}
module.exports = { BOOKS, CHAPTERS, portions };
