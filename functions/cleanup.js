/* 기한이 지난 방탈출·퀴즈·모임 데이터를 정리합니다.
 * 예약 실행 대신 커뮤니티 요청에 얹어 돌립니다. 배포 권한이나 서비스를 새로 켜지 않아도 되고,
 * DB의 nextAt 하나로 전체 서버에서 몇 시간에 한 번, 정해진 개수만 처리합니다.
 */
'use strict';
const { getDatabase } = require('firebase-admin/database');

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;
const INTERVAL = 6 * 60 * MINUTE;  // 평소 간격
const CATCH_UP = 10 * MINUTE;      // 한 번에 다 못 지웠을 때
const WAIT = 5000;                 // 요청한 사람을 기다리게 하는 최대 시간
const KEEP = 7 * DAY;              // 기한이 끝난 뒤 더 두는 기간
const BATCH = 50;
const USERS = 10;
const ref = (path) => getDatabase().ref(path);

/** expiresAt이 cutoff 이전인 항목. 값이 없는 항목은 지우면 안 되므로 1부터 찾습니다. */
async function expired(root, cutoff) {
  const rows = [];
  (await ref(root).orderByChild('expiresAt').startAt(1).endAt(cutoff).limitToFirst(BATCH).get())
    .forEach((child) => { rows.push([child.key, child.val()]); });
  return rows;
}
async function drop(root, cutoff) {
  const rows = await expired(root, cutoff);
  if (rows.length) await ref(root).update(Object.fromEntries(rows.map(([key]) => [key, null])));
  return rows.length === BATCH;
}
/** 완주 기록은 순위에 쓰이므로 남기고, 문제 사본과 풀이 과정만 지웁니다. */
async function escapeRuns(cutoff) {
  const rows = await expired('escapeRuns', cutoff), updates = {};
  for (const [key, run] of rows) {
    if (!run.finishedAt) { updates[key] = null; continue; }
    for (const field of ['gameSnapshot', 'solved', 'hints', 'attempts', 'joinCode', 'expiresAt']) updates[`${key}/${field}`] = null;
  }
  if (rows.length) await ref('escapeRuns').update(updates);
  return rows.length === BATCH;
}
/** 리더가 마치지 않은 모임도 기한이 지나면 리더가 마친 것과 똑같이 닫습니다. 나눔은 남습니다. */
async function meetings(now) {
  const { closeMeeting } = require('./youth-group');
  const rows = await expired('youthMeetingCodes', now);
  for (const [code, entry] of rows) {
    const meeting = (await ref(`youthMeetings/${entry.meetingId}`).get()).val();
    if (meeting && meeting.status !== 'closed' && meeting.expiresAt <= now) await closeMeeting(entry.meetingId, meeting);
    await ref(`youthMeetingCodes/${code}`).remove();
  }
  return rows.length === BATCH;
}
async function battles(cutoff) {
  const rows = await expired('youthBattleCodes', cutoff), updates = {};
  for (const [code, entry] of rows) { updates[`youthBattleCodes/${code}`] = null; updates[`youthBattles/${entry.id}`] = null; }
  if (rows.length) await ref('/').update(updates);
  return rows.length === BATCH;
}
/** 회원별로 모여 있는 혼자 풀기 기록은 회원 몇 명씩 차례로 살펴봅니다. */
async function practice(root, now) {
  const cursorRef = ref(`maintenance/cleanup/cursor/${root}`);
  const cursor = (await cursorRef.get()).val();
  const query = ref(root).orderByKey();
  const page = await (cursor ? query.startAfter(cursor) : query).limitToFirst(USERS).get();
  const updates = {};
  let last = null;
  page.forEach((user) => {
    last = user.key;
    user.forEach((session) => { if ((Number(session.child('expiresAt').val()) || Infinity) < now) updates[`${user.key}/${session.key}`] = null; });
  });
  if (Object.keys(updates).length) await ref(root).update(updates);
  const more = page.numChildren() === USERS;
  await cursorRef.set(more ? last : null);
  return more;
}

/** 한 번 정리합니다. 더 지울 것이 남았으면 true. 하나가 실패해도 나머지는 계속합니다. */
async function sweep(now = Date.now()) {
  const old = now - KEEP;
  const results = await Promise.allSettled([
    escapeRuns(old), drop('escapeJoinCodes', now),
    drop('quizV2CompetitionRooms', old), drop('quizV2CompetitionCodes', now), practice('quizV2PracticeSessions', now),
    drop('quizCompetitionRooms', old), drop('quizCompetitionCodes', now), practice('quizPracticeSessions', now),
    meetings(now), drop('youthGuests', now - DAY), battles(old)
  ]);
  for (const r of results) if (r.status === 'rejected') console.error('[cleanup]', r.reason);
  return results.some((r) => r.status === 'fulfilled' && r.value);
}

let checkAt = 0;
async function cleanupIfDue(now = Date.now()) {
  if (now < checkAt) return false;
  checkAt = now + CATCH_UP;
  const nextAt = ref('maintenance/cleanup/nextAt');
  const claim = await nextAt.transaction((v) => (Number(v) > now ? undefined : now + INTERVAL), undefined, false);
  if (!claim.committed) return false;
  if (await sweep(now)) await nextAt.set(now + CATCH_UP);
  return true;
}
/** 요청을 처리하면서 때가 됐으면 정리도 합니다. 정리가 실패하거나 늦어도 요청 결과는 그대로입니다. */
async function withCleanup(run) {
  let timer;
  const cleaning = Promise.race([
    cleanupIfDue().catch((e) => console.error('[cleanup]', e)),
    new Promise((resolve) => { timer = setTimeout(resolve, WAIT); })
  ]).finally(() => clearTimeout(timer));
  try { return await run(); } finally { await cleaning; }
}

module.exports = { withCleanup, _testing: { sweep, cleanupIfDue, reset: () => { checkAt = 0; } } };
