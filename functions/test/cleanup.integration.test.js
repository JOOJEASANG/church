'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST) {
  test('오래된 데이터 정리 통합 테스트는 Firebase Database Emulator에서 실행', { skip: true }, () => {});
} else {
  // 다른 통합 테스트와 동시에 돌아도 서로의 데이터를 지우지 않도록 별도 DB를 씁니다.
  const { initializeApp, getApp, deleteApp } = require('firebase-admin/app');
  const { getDatabase } = require('firebase-admin/database');
  initializeApp({ projectId: 'church-399cb', databaseURL: 'https://cleanup-test.firebaseio.com' });
  const db = getDatabase();
  const { withCleanup, _testing: { sweep, cleanupIfDue, reset } } = require('../cleanup');
  const HOUR = 60 * 60 * 1000, DAY = 24 * HOUR, now = Date.now();
  const get = async (at) => (await db.ref(at).get()).val();
  const run = (expiresAt, finishedAt) => ({ roomId: 'game1', mode: 'team', teamName: '1조', joinCode: 'AAAA1111', leaderUid: 'u1', startedAt: 1000, finishedAt, expiresAt,
    hintCount: 2, wrongCount: 1, members: { u1: { name: '가' } }, gameSnapshot: { title: '긴 내용' }, solved: { s1: { fragment: '빛' } }, hints: { s1: { 0: true } }, attempts: { u1: { s1: { failed: 1 } } } });

  // expiresAt 색인이 빠지면 정리가 실패하므로 실제 보안 규칙을 올려 함께 확인합니다.
  test.before(async () => {
    const res = await fetch(`http://${process.env.FIREBASE_DATABASE_EMULATOR_HOST}/.settings/rules.json?ns=cleanup-test`, { method: 'PUT',
      headers: { Authorization: 'Bearer owner' }, body: fs.readFileSync(path.join(__dirname, '../../database.rules.json'), 'utf8') });
    assert.equal(res.status, 200, await res.text());
  });
  test.beforeEach(async () => { await db.ref().remove(); reset(); });
  test.after(async () => { await db.ref().remove(); await deleteApp(getApp()); });

  test('방탈출: 오래된 미완주는 지우고 완주는 순위 정보만 남긴다', async () => {
    const live = run(now + HOUR, 0), recent = run(now - DAY, 0);
    await db.ref().set({
      escapeRuns: { live, recent, quit: run(now - 8 * DAY, 0), done: run(now - 8 * DAY, 61000) },
      escapeJoinCodes: { OLD: { runId: 'quit', expiresAt: now - 1 }, NEW: { runId: 'live', expiresAt: now + HOUR } },
      escapeGames: { game1: { title: '작품' } }
    });
    assert.equal(await sweep(now), false);
    const runs = await get('escapeRuns');
    assert.deepEqual(Object.keys(runs).sort(), ['done', 'live', 'recent']);
    assert.ok(runs.live.gameSnapshot && runs.recent.gameSnapshot);
    assert.deepEqual(runs.done, { roomId: 'game1', mode: 'team', teamName: '1조', leaderUid: 'u1', startedAt: 1000, finishedAt: 61000, hintCount: 2, wrongCount: 1, members: { u1: { name: '가' } } });
    assert.deepEqual(Object.keys(await get('escapeJoinCodes')), ['NEW']);
    assert.ok(await get('escapeGames/game1'));
    await sweep(now);
    assert.ok(await get('escapeRuns/done'), '두 번째 정리에서도 완주 기록은 남는다');
  });

  test('퀴즈: 기한이 지난 방·코드·풀이만 지우고 통계와 내 문제는 남긴다', async () => {
    const users = Object.fromEntries(Array.from({ length: 23 }, (_, i) => ['u' + String(i).padStart(2, '0'), { old: { expiresAt: now - 1 }, live: { expiresAt: now + HOUR } }]));
    await db.ref().set({
      quizV2CompetitionRooms: { old: { expiresAt: now - 8 * DAY }, recent: { expiresAt: now - DAY }, live: { expiresAt: now + HOUR } },
      quizCompetitionRooms: { old: { expiresAt: now - 8 * DAY } },
      quizV2CompetitionCodes: { OLD: { expiresAt: now - 1 }, LIVE: { expiresAt: now + HOUR } },
      quizV2PracticeSessions: users,
      quizStatsServer: { u00: { plays: 3 } }, quizCustomQuestionsServer: { u00: { q: { question: '내 문제' } } }
    });
    let rounds = 1;
    while (await sweep(now)) rounds += 1;
    assert.equal(rounds, 3);
    assert.deepEqual(Object.keys(await get('quizV2CompetitionRooms')).sort(), ['live', 'recent']);
    assert.equal(await get('quizCompetitionRooms'), null);
    assert.deepEqual(Object.keys(await get('quizV2CompetitionCodes')), ['LIVE']);
    for (const sessions of Object.values(await get('quizV2PracticeSessions'))) assert.deepEqual(Object.keys(sessions), ['live']);
    assert.equal(await get('quizStatsServer/u00/plays'), 3);
    assert.ok(await get('quizCustomQuestionsServer/u00/q'));
  });

  test('모임: 기한이 지난 모임을 닫고 참가 정보를 지우되 나눔은 남긴다', async () => {
    const meeting = (expiresAt, code) => ({ groupId: 'g1', title: '모임', status: 'game', type: 'angel', code, game: { players: { a: 1 } }, createdAt: 1, expiresAt });
    await db.ref().set({
      youthMeetings: { past: meeting(now - 1, 'PAST01'), live: meeting(now + HOUR, 'LIVE01') },
      youthMeetingCodes: { PAST01: { meetingId: 'past', expiresAt: now - 1 }, LIVE01: { meetingId: 'live', expiresAt: now + HOUR }, GONE01: { meetingId: 'gone', expiresAt: now - 1 } },
      youthGuests: { a: { meetingId: 'past', expiresAt: now - 1 }, b: { meetingId: 'live', expiresAt: now + HOUR }, c: { meetingId: 'gone', expiresAt: now - 2 * DAY } },
      youthNotes: { past: { n: { body: '감사' } } },
      youthBattleCodes: { OLDBTL: { id: 'oldb', expiresAt: now - 8 * DAY }, NEWBTL: { id: 'newb', expiresAt: now - HOUR } },
      youthBattles: { oldb: { code: 'OLDBTL' }, newb: { code: 'NEWBTL' } }
    });
    await sweep(now);
    const past = await get('youthMeetings/past');
    assert.equal(past.status, 'closed');
    assert.equal(past.game, undefined);
    assert.equal(past.title, '모임');
    assert.equal(await get('youthMeetings/live/status'), 'game');
    assert.equal(await get('youthMeetings/gone'), null);
    assert.deepEqual(Object.keys(await get('youthMeetingCodes')), ['LIVE01']);
    assert.deepEqual(Object.keys(await get('youthGuests')), ['b']);
    assert.ok(await get('youthNotes/past/n'));
    assert.deepEqual(Object.keys(await get('youthBattles')), ['newb']);
  });

  test('실행: 동시에 불러도 한 번만 돌고, 많이 남았으면 곧 다시 돈다', async () => {
    const codes = Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['C' + i, { expiresAt: now - 1 }]));
    await db.ref('escapeJoinCodes').set(codes);
    const first = cleanupIfDue(now); reset();
    const both = await Promise.all([first, cleanupIfDue(now)]);
    assert.equal(both.filter(Boolean).length, 1);
    assert.equal(Object.keys(await get('escapeJoinCodes')).length, 10);
    reset(); assert.equal(await cleanupIfDue(now + 5 * 60000), false);
    reset(); assert.equal(await cleanupIfDue(now + 11 * 60000), true);
    assert.equal(await get('escapeJoinCodes'), null);
    reset(); assert.equal(await cleanupIfDue(now + 5 * HOUR), false);
  });

  test('요청 결과와 오류는 정리와 상관없이 그대로 전달한다', async () => {
    assert.equal(await withCleanup(async () => 'ok'), 'ok');
    reset();
    await assert.rejects(withCleanup(async () => { throw new Error('원래 오류'); }), /원래 오류/);
  });
}
