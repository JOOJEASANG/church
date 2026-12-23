'use strict';
/* 모임 놀이 목록. 각 놀이는 상태를 받아 새 상태를 돌려주는 함수로만 되어 있고,
 * 저장·권한·참가자 관리는 youth-group.js가 맡습니다. */
const GAMES = {
  charades: require('./charades.js'),
  treasure: require('./treasure.js'),
  mafia: require('./mafia.js'),
  angel: require('./angel.js')
};
const gameOf = (type) => (typeof type === 'string' && Object.hasOwn(GAMES, type) ? GAMES[type] : null);
module.exports = { gameOf };
