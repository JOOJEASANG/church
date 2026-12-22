'use strict';
/* 미션 빙고 계산. 저장과 권한 확인은 youth-group.js가 맡습니다. */
const SIZE = 9;
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const cellOf = (bingo, team, i) => bingo.cells?.[team]?.[i] || null;
const players = (bingo) => Object.entries(bingo.players || {}).map(([id, p]) => ({ id, name: p.name, team: Number(p.team) }));

/** 조별 현황. 줄 수 → 칸 수 → 먼저 이룬 순서로 순위를 매기고, 같은 기록이면 같은 순위입니다. */
function teams(bingo) {
  const people = players(bingo);
  const list = Array.from({ length: Number(bingo.teams) }, (_, n) => {
    const no = n + 1, cells = Array.from({ length: SIZE }, (_x, i) => cellOf(bingo, no, i)?.state || '');
    const done = cells.map((s) => s === 'done');
    return {
      no, cells, done: done.filter(Boolean).length, lines: LINES.filter((line) => line.every((i) => done[i])).length,
      last: Math.max(0, ...done.map((ok, i) => (ok ? Number(cellOf(bingo, no, i).at) || 0 : 0))),
      names: people.filter((p) => p.team === no).map((p) => p.name)
    };
  });
  const order = (a, b) => b.lines - a.lines || b.done - a.done || a.last - b.last;
  return list.map(({ last, ...team }, _i) => ({ ...team, rank: 1 + list.filter((x) => order(x, { ...team, last }) < 0).length }));
}
function requests(bingo) {
  const out = [];
  for (let team = 1; team <= Number(bingo.teams); team += 1) for (let i = 0; i < SIZE; i += 1) {
    const cell = cellOf(bingo, team, i);
    if (cell?.state === 'pending') out.push({ team, cell: i, name: cell.name || '', at: Number(cell.at) || 0 });
  }
  return out.sort((a, b) => a.at - b.at);
}
/** 사람이 가장 적은 조. 같으면 앞 조부터 채웁니다. */
function smallestTeam(current, count) {
  const size = Array(count).fill(0);
  Object.values(current || {}).forEach((p) => { size[Number(p.team) - 1] += 1; });
  return size.indexOf(Math.min(...size)) + 1;
}
module.exports = { SIZE, teams, requests, smallestTeam, players };
