'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  test('청소년 모임 통합 테스트는 Firebase Auth + Database Emulator에서 실행', { skip: true }, () => {});
} else {
  process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'church-399cb',
    databaseURL: 'https://church-399cb-default-rtdb.firebaseio.com', storageBucket: 'church-399cb.firebasestorage.app' });
  const { deleteMyAccount } = require('../index.js');
  const { handle, helpNeeded } = require('../youth-group.js')._testing;
  const { getDatabase } = require('firebase-admin/database');
  const { getAuth } = require('firebase-admin/auth');
  const { getApp, deleteApp } = require('firebase-admin/app');
  const db = getDatabase();
  const [owner, second, student, outsider] = ['owner', 'second', 'student', 'outsider'].map((v) => `youth-${process.pid}-${v}`);
  const all = [owner, second, student, outsider];
  const as = (uid, action, d = {}) => handle({ auth: { uid }, data: { action, ...d } });
  const guest = (action, d = {}) => handle({ data: { action, ...d } });
  const fails = (code, run) => assert.rejects(run, (e) => { assert.equal(e.code, code, e.message); return true; });
  const meetingInput = { title: '걱정 대신 기도', passage: '빌립보서 4:6-7', question: '요즘 가장 큰 걱정은 무엇인가요?', quiz: { count: 5, audience: '청소년' } };
  let gid;

  test.before(async () => {
    for (const uid of all) {
      await getAuth().createUser({ uid, email: uid + '@example.test' });
      await db.ref('users/' + uid).set({ displayName: '회원', phone: '', role: '성도', status: 'pending' });
    }
  });
  test.after(async () => {
    if (gid && (await db.ref('youthGroups/' + gid).get()).exists()) await as(second, 'deleteGroup', { groupId: gid, confirm: '우리 중등부' });
    await Promise.all(all.flatMap((uid) => [db.ref('users/' + uid).remove(), db.ref('communityQuota/' + uid).remove(), getAuth().deleteUser(uid).catch(() => {})]));
    await deleteApp(getApp());
  });

  test('공동체: 초대 코드 → 승인 대기 → 승인 → 교사 지정', async () => {
    await fails('unauthenticated', () => guest('myGroups'));
    gid = (await as(owner, 'createGroup', { name: '우리 중등부', dept: '중등부', displayName: '김쌤' })).id;
    const { inviteCode } = await as(owner, 'group', { groupId: gid });
    await fails('permission-denied', () => as(outsider, 'group', { groupId: gid }));
    for (const [uid, name] of [[second, '박쌤'], [student, '하늘']]) await as(uid, 'joinGroup', { code: inviteCode, displayName: name });
    await fails('permission-denied', () => as(student, 'group', { groupId: gid }));
    await fails('permission-denied', () => as(student, 'setMember', { groupId: gid, uid: student, change: 'approve' }));
    for (const uid of [second, student]) await as(owner, 'setMember', { groupId: gid, uid, change: 'approve' });
    // 승인된 뒤 코드를 다시 넣어도 상태가 되돌아가지 않아야 합니다.
    await as(student, 'joinGroup', { code: inviteCode, displayName: '바꾼 이름' });
    const seen = await as(student, 'group', { groupId: gid });
    assert.equal(seen.inviteCode, '');
    assert.ok(!JSON.stringify(seen.members).includes(owner), '멤버에게 UID가 노출되면 안 됩니다');
    await fails('failed-precondition', () => as(student, 'addPrayer', { groupId: gid, body: '리더에게만 드려요', visibility: 'teachers' }));
    await fails('permission-denied', () => as(second, 'setMember', { groupId: gid, uid: second, change: 'teacher' }));
    await as(owner, 'setMember', { groupId: gid, uid: second, change: 'teacher' });
    await fails('permission-denied', () => as(second, 'setMember', { groupId: gid, uid: student, change: 'teacher' }));
    await fails('failed-precondition', () => as(second, 'setMember', { groupId: gid, uid: owner, change: 'remove' }));
  });

  test('모임: 가입 없이 참가 → 퀴즈 → 정답 공개 → 나눔 → 종료 정리', async () => {
    await fails('permission-denied', () => as(student, 'createMeeting', { groupId: gid, ...meetingInput }));
    let host = await as(owner, 'createMeeting', { groupId: gid, ...meetingInput });
    const meetingId = host.id;
    const go = (step, uid = owner) => as(uid, 'advance', { meetingId, step, index: host.quiz.index }).then((v) => { host = v; return v; });
    await fails('failed-precondition', () => go('start'));
    assert.ok((await as(owner, 'meetingQr', { meetingId })).url.endsWith('?code=' + host.code));
    await fails('invalid-argument', () => guest('playJoin', { code: host.code, name: '010-1234-5678' }));
    const joined = await Promise.all(['별이', '바다'].map((name) => guest('playJoin', { code: host.code, name })));
    const [a, b] = joined.map((j) => j.token);
    await fails('already-exists', () => guest('playJoin', { code: host.code, name: '별 이' }));
    await fails('unauthenticated', () => guest('playGet', { token: a.split('.')[0] + '.wrong' }));
    assert.equal((await as(owner, 'meeting', { meetingId })).quiz.board.length, 2);

    await go('start');
    const view = (await guest('playGet', { token: a })).view;
    assert.equal(view.quiz.solution, null);
    assert.ok(!JSON.stringify(view).includes('explanation'));
    const { quizRoomId } = (await db.ref('youthMeetings/' + meetingId).get()).val();
    const answer = (await db.ref(`quizV2CompetitionRooms/${quizRoomId}/questions/0/answer`).get()).val();
    const after = (await guest('playAnswer', { token: a, index: 0, selected: answer })).view;
    assert.ok(after.me.score >= 100 && after.me.answered && after.me.rank === 1);
    await fails('already-exists', () => guest('playAnswer', { token: a, index: 0, selected: answer }));
    await go('reveal', second);
    assert.equal(host.quiz.solution.answer, answer);
    await fails('failed-precondition', () => guest('playAnswer', { token: b, index: 0, selected: answer }));
    // 같은 "다음"이 두 번 들어와도 한 문제만 넘어갑니다.
    await as(owner, 'advance', { meetingId, step: 'next', index: 0 });
    host = await as(owner, 'advance', { meetingId, step: 'next', index: 0 });
    assert.equal(host.quiz.index, 1);
    await fails('failed-precondition', () => guest('playNote', { token: a, body: '아직 퀴즈 중' }));
    while (host.status === 'quiz') await go('next');
    assert.equal(host.status, 'share');

    await guest('playNote', { token: a, body: '시험이 걱정이에요' });
    const secret = await guest('playNote', { token: a, kind: 'prayer', body: '요즘 살기 싫어요', visibility: 'teachers' });
    assert.equal(secret.help, true);
    const other = (await guest('playGet', { token: b })).view;
    assert.deepEqual(other.notes.map((n) => n.body), ['시험이 걱정이에요']);
    assert.equal((await as(second, 'meeting', { meetingId })).notes.length, 2);
    assert.equal((await as(student, 'group', { groupId: gid })).meetings[0].notes.length, 1);
    await guest('playNote', { token: a, body: '세 번째 나눔' });
    await fails('resource-exhausted', () => guest('playNote', { token: a, body: '네 번째 나눔' }));

    await go('close');
    await fails('unauthenticated', () => guest('playGet', { token: a }));
    assert.equal((await db.ref('quizV2CompetitionRooms/' + quizRoomId).get()).exists(), false);
    assert.equal((await db.ref('youthGuests').orderByChild('meetingId').equalTo(meetingId).get()).exists(), false);
    assert.equal((await as(owner, 'meeting', { meetingId })).notes.length, 3);
  });

  test('미션 빙고: 조 나누기 → 확인 요청 → 확인 → 빙고 → 나눔 → 정리', async () => {
    const missions = Array.from({ length: 9 }, (_, i) => `미션 ${i + 1}`);
    const input = { groupId: gid, title: '성탄 빙고', passage: '누가복음 2:10-11', question: '누구에게 전하고 싶나요?', type: 'bingo', teams: 2, missions };
    await fails('permission-denied', () => as(student, 'createMeeting', input));
    for (const change of [{ missions: missions.slice(1) }, { missions: [...missions.slice(1), '미션 2'] }, { missions: [...missions.slice(1), '010-1234-5678'] }, { teams: 1 }, { teams: 11 }])
      await fails('invalid-argument', () => as(owner, 'createMeeting', { ...input, ...change }));
    let host = await as(owner, 'createMeeting', input);
    const meetingId = host.id, go = (step) => as(owner, 'advance', { meetingId, step });
    const mark = (uid, team, cell, done = true) => as(uid, 'bingoMark', { meetingId, team, cell, done });
    assert.equal(host.quiz, null);
    await fails('failed-precondition', () => go('start'));
    const joined = await Promise.all(['가', '나', '다', '라'].map((name) => guest('playJoin', { code: host.code, name })));
    host = await as(owner, 'meeting', { meetingId });
    assert.deepEqual(host.bingo.teams.map((t) => t.names.length), [2, 2], '동시에 들어와도 고르게 나뉩니다');
    assert.deepEqual(joined[0].view.bingo.missions, []);
    const a = joined.find((j) => j.view.bingo.team === 1).token, b = joined.find((j) => j.view.bingo.team === 2).token;
    await fails('failed-precondition', () => guest('playMission', { token: a, cell: 0 }));
    await fails('failed-precondition', () => mark(owner, 1, 0));
    await fails('invalid-argument', () => guest('playTeam', { token: a, team: 3 }));
    assert.equal((await go('start')).status, 'bingo');
    await fails('failed-precondition', () => guest('playAnswer', { token: a, index: 0, selected: 0 }));

    for (const cell of [undefined, null, '', -1, 9, 1.5]) await fails('invalid-argument', () => guest('playMission', { token: a, cell }));
    let view = (await guest('playMission', { token: a, cell: 0 })).view;
    assert.equal(view.bingo.teams[0].cells[0], 'pending');
    assert.equal(view.bingo.teams[1].names, undefined, '다른 조의 별명은 보이지 않습니다');
    await fails('permission-denied', () => mark(student, 1, 0));
    assert.deepEqual((await as(second, 'meeting', { meetingId })).bingo.requests.map((r) => [r.team, r.cell]), [[1, 0]]);
    await mark(second, 1, 0, false);
    assert.equal((await as(owner, 'meeting', { meetingId })).bingo.teams[0].cells[0], '');
    await guest('playMission', { token: a, cell: 0 });
    for (const cell of [0, 1, 2]) await mark(owner, 1, cell);
    host = await mark(owner, 2, 4);
    assert.deepEqual(host.bingo.teams.map((t) => [t.lines, t.done, t.rank]), [[1, 3, 1], [0, 1, 2]]);
    assert.equal(host.bingo.requests.length, 0);
    // 확인된 칸에 다시 요청해도 되돌아가지 않습니다.
    view = (await guest('playMission', { token: a, cell: 0 })).view;
    assert.equal(view.bingo.teams[0].cells[0], 'done');
    assert.equal((await guest('playTeam', { token: b, team: 1 })).view.bingo.team, 1);

    await go('share');
    await fails('failed-precondition', () => guest('playMission', { token: a, cell: 5 }));
    assert.equal((await guest('playNote', { token: a, body: '가족에게 전할래요' })).view.notes.length, 1);
    host = await go('close');
    assert.equal(host.bingo, null);
    assert.equal(host.notes.length, 1);
    const left = (await db.ref('youthMeetings/' + meetingId).get()).val();
    assert.ok(!left.bingo && !left.code);
    assert.equal((await db.ref('youthGuests').orderByChild('meetingId').equalTo(meetingId).get()).exists(), false);
  });

  const gameInput = (type, extra) => ({ groupId: gid, title: '함께 놀기', passage: '시편 119:105', question: '말씀이 빛이 된 적이 있나요?', type, ...extra });
  const enter = async (host, names) => (await Promise.all(names.map((name) => guest('playJoin', { code: host.code, name })))).map((j) => j.token);

  test('놀이 공통: 동시 참가, 조 바꾸기, 권한, 정리', async () => {
    const input = gameInput('charades', { teams: 2, rounds: 1, seconds: 60, packs: ['인물'] });
    await fails('permission-denied', () => as(student, 'createMeeting', input));
    let host = await as(owner, 'createMeeting', input);
    const meetingId = host.id, go = (step) => as(owner, 'advance', { meetingId, step });
    await fails('failed-precondition', () => go('start'));
    const tokens = await enter(host, ['가', '나', '다', '라']);
    host = await as(owner, 'meeting', { meetingId });
    assert.deepEqual(host.game.teams.map((t) => t.names.length), [2, 2]);
    await fails('failed-precondition', () => guest('playGame', { token: tokens[0], act: 'claim' }));
    for (const team of [0, 3, 'x', undefined]) await fails('invalid-argument', () => guest('playTeam', { token: tokens[0], team }));
    for (const token of tokens) await guest('playTeam', { token, team: 1 });
    await Promise.all([go('start'), go('start')]);
    await fails('failed-precondition', () => guest('playMission', { token: tokens[0], cell: 0 }));
    const claims = await Promise.allSettled(tokens.map((token) => guest('playGame', { token, act: 'claim' })));
    assert.equal(claims.filter((c) => c.status === 'fulfilled').length, 1, '동시에 눌러도 한 명만');
    const actor = tokens[claims.findIndex((c) => c.status === 'fulfilled')];
    const seen = (await guest('playGame', { token: actor, act: 'begin' })).view;
    assert.ok(seen.game.turn.word);
    assert.ok(!JSON.stringify(await as(owner, 'meeting', { meetingId })).includes(seen.game.turn.word), '큰 화면에는 낱말이 없습니다');
    await guest('playGame', { token: actor, act: 'hit', cursor: seen.game.turn.cursor });
    await fails('permission-denied', () => as(student, 'gameHost', { meetingId, act: 'next', no: 1 }));
    host = await as(second, 'gameHost', { meetingId, act: 'next', no: 1 });
    assert.equal(host.game.turn.phase, 'over');
    await go('share');
    assert.equal((await guest('playGet', { token: actor })).view.game.board[0].text, '1개');
    await go('close');
    assert.equal((await db.ref(`youthMeetings/${meetingId}/game`).get()).exists(), false);
    assert.equal((await db.ref('youthGuests').orderByChild('meetingId').equalTo(meetingId).get()).exists(), false);
  });

  test('보물찾기: QR 인쇄와 조각 찾기', async () => {
    const host = await as(owner, 'createMeeting', gameInput('treasure', { teams: 2, count: 3, verse: '주의 말씀은 내 발에 등이요 내 길에 빛이니이다' }));
    const meetingId = host.id, [token] = await enter(host, ['하늘']);
    await fails('permission-denied', () => as(student, 'gameSheet', { meetingId }));
    const sheet = await as(owner, 'gameSheet', { meetingId });
    assert.equal(sheet.items.length, 3);
    assert.ok(sheet.items.every((i) => i.image.startsWith('data:image/png') && !i.text));
    await as(owner, 'advance', { meetingId, step: 'start' });
    const found = await Promise.all(sheet.items.map((i) => guest('playGame', { token, act: 'find', code: i.code })));
    assert.equal((await guest('playGet', { token })).view.game.found.length, 3, '동시에 찾아도 빠지지 않습니다');
    assert.ok(found.length);
    assert.equal((await guest('playGame', { token, act: 'order', codes: sheet.items.map((i) => i.code) })).view.game.solved, true);
    await as(owner, 'advance', { meetingId, step: 'close' });
    await fails('failed-precondition', () => as(owner, 'gameSheet', { meetingId }));
  });

  test('비밀 천사: 다른 모임과 함께 열림, 늦은 참가 막기, 기기 바꾸기', async () => {
    const angel = await as(owner, 'createMeeting', gameInput('angel', { days: 7 })), meetingId = angel.id;
    const tokens = await enter(angel, ['가', '나', '다', '라']);
    await as(owner, 'advance', { meetingId, step: 'start' });
    await fails('failed-precondition', () => guest('playJoin', { code: angel.code, name: '늦은이' }));
    const mafia = await as(owner, 'createMeeting', gameInput('mafia'));
    assert.equal((await as(owner, 'meeting', { meetingId })).status, 'game', '다른 모임을 열어도 이어집니다');
    await enter(mafia, ['하나', '둘']);
    await fails('failed-precondition', () => as(owner, 'advance', { meetingId: mafia.id, step: 'start' }));
    await as(owner, 'advance', { meetingId: mafia.id, step: 'close' });
    const list = (await as(owner, 'meeting', { meetingId })).game.list, first = list.find((p) => p.name === '가'), other = list.find((p) => p.name === '나');
    await fails('permission-denied', () => as(student, 'gameRejoin', { meetingId, id: first.id }));
    await fails('not-found', () => as(owner, 'gameRejoin', { meetingId: mafia.id, id: first.id }));
    assert.ok((await as(owner, 'gameRejoin', { meetingId, id: first.id })).image);
    await fails('unauthenticated', () => guest('playGet', { token: tokens[0] }));
    await as(owner, 'gameHost', { meetingId, act: 'drop', id: other.id });
    await fails('unauthenticated', () => guest('playGet', { token: tokens[1] }));
    assert.ok((await guest('playGame', { token: tokens[2], act: 'done', day: 1 })).view.game.today);
    await as(owner, 'advance', { meetingId, step: 'close' });
  });

  test('공동체 대항전: 두 공동체, 비율 점수, 미션, 정보 분리, 정리', async () => {
    const other = (await as(outsider, 'createGroup', { name: '이웃 고등부', dept: '고등부', displayName: '이쌤' })).id;
    const input = gameInput('battle', { count: 5, difficulty: '쉬움', missions: ['구호 외치기', '말씀 외우기', '함께 기도하기'] });
    await fails('invalid-argument', () => as(owner, 'createMeeting', { ...input, missions: ['하나'] }));
    const home = await as(owner, 'createMeeting', input), code = home.game.code;
    await fails('already-exists', () => as(owner, 'createMeeting', { ...input, battleCode: code }));
    assert.equal((await as(owner, 'meeting', { meetingId: home.id })).status, 'lobby', '잘못된 참가로 열린 모임이 닫히지 않습니다');
    await fails('not-found', () => as(outsider, 'createMeeting', { ...input, groupId: other, battleCode: 'ZZZZZZ' }));
    const away = await as(outsider, 'createMeeting', { ...input, groupId: other, battleCode: code.toLowerCase() });
    const ours = await enter(home, ['가', '나']);
    await fails('failed-precondition', () => as(owner, 'advance', { meetingId: home.id, step: 'start' }));
    const theirs = await enter(away, ['비밀별명']);
    await fails('permission-denied', () => as(outsider, 'advance', { meetingId: away.id, step: 'start' }));
    let host = await as(owner, 'advance', { meetingId: home.id, step: 'start' });
    assert.equal((await as(outsider, 'meeting', { meetingId: away.id })).status, 'game');
    const { battle: bid } = (await db.ref(`youthMeetings/${home.id}/game`).get()).val();
    const right = async (i) => (await db.ref(`youthBattles/${bid}/questions/${i}/answer`).get()).val();
    const answer = (token, idx, selected) => guest('playGame', { token, act: 'answer', idx, selected });
    const first = await right(0);
    assert.equal((await answer(ours[0], 0, first)).view.game.solution, null);
    await fails('already-exists', () => answer(ours[0], 0, first));
    await Promise.all([answer(ours[1], 0, (first + 1) % 4), answer(theirs[0], 0, first)]);
    await fails('permission-denied', () => as(outsider, 'gameHost', { meetingId: away.id, act: 'next', phase: 'quiz', idx: 0 }));
    const next = () => as(owner, 'gameHost', { meetingId: home.id, act: 'next', phase: host.game.phase, idx: host.game.idx });
    const twice = await Promise.all([next(), next()]);
    host = await as(owner, 'meeting', { meetingId: home.id });
    assert.ok(twice.length && host.game.phase === 'answer');
    assert.deepEqual(host.game.rows.map((r) => [r.name, r.score]), [['이웃 고등부', 100], ['우리 중등부', 50]]);
    assert.ok(!JSON.stringify(host).includes('비밀별명') && !JSON.stringify((await guest('playGet', { token: ours[0] })).view).includes('비밀별명'), '다른 공동체의 별명은 보이지 않습니다');
    await fails('failed-precondition', () => answer(ours[0], 1, 0));
    while (host.game.phase !== 'mission') host = await next();
    host = await as(owner, 'gameHost', { meetingId: home.id, act: 'mission', index: 0, done: '1' });
    host = await as(owner, 'gameHost', { meetingId: home.id, act: 'mission', index: 1, done: '1' });
    assert.equal(host.game.rows[0].name, '우리 중등부');
    await as(owner, 'advance', { meetingId: home.id, step: 'close' });
    assert.equal((await guest('playGet', { token: theirs[0] })).view.game.phase, 'over', '연 공동체가 마쳐도 상대는 결과를 봅니다');
    await as(outsider, 'advance', { meetingId: away.id, step: 'share' });
    await guest('playNote', { token: theirs[0], body: '즐거웠어요' });
    await as(outsider, 'advance', { meetingId: away.id, step: 'close' });
    for (const path of [`youthBattles/${bid}`, `youthBattleCodes/${code}`]) assert.equal((await db.ref(path).get()).exists(), false);
    await as(outsider, 'deleteGroup', { groupId: other, confirm: '이웃 고등부' });
  });

  test('기도: 공개 범위, 함께 기도, 응답 기록', async () => {
    await as(student, 'addPrayer', { groupId: gid, body: '친구와 화해하고 싶어요', visibility: 'group' });
    await as(student, 'addPrayer', { groupId: gid, body: '리더에게만 드리는 기도', visibility: 'teachers' });
    await as(second, 'addPrayer', { groupId: gid, body: '교사들을 위한 기도', visibility: 'teachers' });
    const mine = (await as(student, 'group', { groupId: gid })).prayers;
    assert.deepEqual(mine.map((p) => p.body).sort(), ['리더에게만 드리는 기도', '친구와 화해하고 싶어요']);
    const target = mine.find((p) => p.visibility === 'group').id;
    await as(owner, 'pray', { groupId: gid, prayerId: target });
    const again = await as(owner, 'pray', { groupId: gid, prayerId: target });
    assert.equal(again.prayers.find((p) => p.id === target).count, 1);
    await fails('permission-denied', () => as(owner, 'answerPrayer', { groupId: gid, prayerId: target, body: '대신 씀' }));
    const answered = await as(student, 'answerPrayer', { groupId: gid, prayerId: target, body: '먼저 사과했어요' });
    assert.ok(answered.prayers.find((p) => p.id === target).answeredAt);
  });

  test('출석과 성경읽기: 명단, 권한, 개인 링크, 정리', async () => {
    const care = (uid, action, d = {}) => as(uid, action, { groupId: gid, ...d });
    const now = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10), ago = (n) => new Date(Date.parse(now) - n * 86400000).toISOString().slice(0, 10);
    await fails('permission-denied', () => care(outsider, 'careView'));
    for (const action of ['careAdd', 'careImport', 'careRename', 'careRemove', 'careAttend', 'careClearDay', 'carePlan', 'carePlanEnd', 'carePerson', 'careLink', 'careRevokeLink'])
      await fails('permission-denied', () => care(student, action, { names: '별', person: 'xxxx' }));
    await fails('failed-precondition', () => care(owner,'careAdd',{names:'별이'}));
    let v = await care(owner, 'careAdd', { names: '별이\n바다, 하늘\n별이', confirmed:true });
    assert.deepEqual(v.people.map((p) => p.name), ['바다', '별이', '하늘']);
    await fails('invalid-argument', () => care(owner, 'careAdd', { names: '010-1234-5678', confirmed:true }));
    const [sea, star, sky] = v.people.map((p) => p.id);
    v = await care(owner, 'careImport', {matches:{[student]:sky}});
    assert.equal(v.people.length, 5, '리더가 확인한 명단만 계정과 잇습니다');
    assert.equal(v.people.find((p) => p.id === sky).linked, true);
    await fails('already-exists', () => care(owner, 'careImport'));
    await care(owner, 'careAttend', { date: ago(7), marks: { [sea]: 'away', [star]: 'here', [sky]: 'late' } });
    v = await care(second, 'careAttend', { date: now, marks: { [sea]: 'away', [star]: 'here' } });
    assert.deepEqual([v.people.find((p) => p.id === sea).missed, v.days.length, v.days[0].here], [2, 2, 1]);
    for (const bad of [{ date: ago(-1), marks: { [sea]: 'here' } }, { date: '2026-02-31', marks: { [sea]: 'here' } }, { date: now, marks: { [sea]: 'x' } }, { date: now, marks: {} }]) await fails('invalid-argument', () => care(owner, 'careAttend', bad));
    await fails('not-found', () => care(owner, 'careAttend', { date: now, marks: { constructor: 'here' } }));
    await fails('failed-precondition', () => care(student, 'careRead', { index: 0 }));
    await fails('invalid-argument', () => care(owner, 'carePlan', { title: '거꾸로', from: '요한복음', to: '마가복음', perDay: 1, start: now }));
    v = await care(owner, 'carePlan', { title: '마가복음', from: '마가복음', to: '마가복음', perDay: 1, start: ago(2) });
    assert.deepEqual([v.plan.parts.length, v.plan.now, v.plan.parts[2]], [16, 2, '마가복음 3장']);
    const key = { title: '마가복음', start: ago(2), revision:v.plan.revision };
    const own = await care(student, 'careRead', { index: 2, ...key });
    assert.deepEqual([own.teacher, own.mine.done, own.mine.attendance.late], [false, [2], 1]);
    assert.ok(!JSON.stringify(own).includes('바다') && !('people' in own), '멤버는 남의 기록을 볼 수 없습니다');
    await fails('permission-denied', () => care(student, 'careRead', { index: 2, person: star, ...key }));
    await fails('invalid-argument', () => care(student, 'careRead', { index: 16, ...key }));
    await fails('failed-precondition', () => care(student, 'careRead', { index: 1, title: '옛 표', start: now }));
    const token = (await care(owner, 'careLink', { person: star })).url.split('#')[1];
    const mine = await guest('readMark', { token, index: 0, ...key });
    assert.deepEqual([mine.name, mine.done], ['별이', [0]]);
    assert.ok(!JSON.stringify(mine).includes('바다'));
    const again = (await care(owner, 'careLink', { person: star })).url.split('#')[1];
    await fails('not-found', () => guest('readGet', { token }));
    assert.equal((await guest('readGet', { token: again })).name, '별이');
    assert.deepEqual((await care(owner, 'careRead', { person: star, index: 0, on: false, ...key })).done, []);
    await care(owner,'careRevokeLink',{person:star});
    await fails('not-found',()=>guest('readGet',{token:again}));
    await care(owner,'carePlan',{title:'마가복음',from:'마가복음',to:'마가복음',perDay:2,start:ago(2)});
    await fails('failed-precondition',()=>care(student,'careRead',{index:2,...key}));
    const archived=await care(student,'careView');
    assert.equal(archived.mine.history[0].done,1);
    await care(owner, 'careRemove', { person: star });
    await fails('not-found', () => guest('readGet', { token: again }));
    const saved = (await db.ref('youthCare/' + gid).get()).val();
    assert.ok(!JSON.stringify(saved).includes(star));
    const last = (await care(owner, 'careLink', { person: sea })).url.split('#')[1];
    assert.equal((await guest('readGet', { token: last })).name, '바다');
  });

  test('탈퇴: 만든 교사가 떠나면 다른 교사에게 넘기고 본인 기도는 지운다', async () => {
    await as(owner, 'addPrayer', { groupId: gid, body: '떠나는 교사의 기도', visibility: 'group' });
    await deleteMyAccount.run({ auth: { uid: owner }, data: { confirmation: '삭제' } });
    const group = await as(second, 'group', { groupId: gid });
    assert.equal(group.owner, true);
    assert.ok(!group.prayers.some((p) => p.body === '떠나는 교사의 기도'));
    await as(student, 'leaveGroup', { groupId: gid });
    assert.ok(!(await as(second, 'careView', { groupId: gid })).people.some((p) => p.name === '하늘'));
    await deleteMyAccount.run({ auth: { uid: second }, data: { confirmation: '삭제' } });
    assert.ok(!JSON.stringify((await db.ref('youthCareLinks').get()).val() || {}).includes(gid));
    for (const path of ['youthGroups', 'youthPrayers', 'youthCare']) assert.equal((await db.ref(`${path}/${gid}`).get()).exists(), false);
    assert.equal((await db.ref('youthMeetings').orderByChild('groupId').equalTo(gid).get()).exists(), false);
  });

  test('위기 표현은 안내 대상으로 분류한다', () => {
    assert.equal(helpNeeded('자꾸 죽고 싶다는 생각이 들어요'), true);
    assert.equal(helpNeeded('시험이 걱정이에요'), false);
  });
}
