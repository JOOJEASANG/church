'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const dbHost = process.env.FIREBASE_DATABASE_EMULATOR_HOST;
if (!dbHost || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  test('핵심 오류 회귀 테스트는 Firebase Auth + Database Emulator에서 실행', { skip: true }, () => {});
} else {
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || 'church-399cb';
  process.env.FIREBASE_CONFIG = JSON.stringify({
    projectId: 'church-399cb', databaseURL: 'https://church-399cb-default-rtdb.firebaseio.com',
    storageBucket: 'church-399cb.firebasestorage.app'
  });
  const index = require('../index.js');
  const { bibleQuizV2 } = require('../bible-quiz-v2.js');
  const hubCall = require('../community-hub.js')._testing.callable;
  const escapeCall = require('../escape-room.js')._testing.handle;
  const { getDatabase } = require('firebase-admin/database');
  const { getAuth } = require('firebase-admin/auth');
  const { getApp, deleteApp } = require('firebase-admin/app');
  const db = getDatabase();
  const prefix = 'core-' + process.pid + '-';
  const [host, guest, admin] = ['host', 'guest', 'admin'].map((v) => prefix + v);
  const quiz = (uid, action, d = {}) => bibleQuizV2.run({ auth: { uid }, data: { action, ...d } });
  const hub = (uid, action, d = {}) => hubCall({ auth: { uid }, data: { action, ...d } });
  const escape = (uid, action, d = {}) => escapeCall({ auth: { uid }, data: { action, ...d } });
  const fails = (code, run) => assert.rejects(run, (e) => { assert.equal(e.code, code, e.message); return true; });
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
  // 에뮬레이터는 서명 없는 토큰을 받으므로 실제 회원 권한으로 보안 규칙을 확인할 수 있습니다.
  function asUser(uid, method, path, body) {
    const now = Math.floor(Date.now() / 1000);
    const token = encode({ alg: 'none', typ: 'JWT' }) + '.' + encode({
      iss: 'https://securetoken.google.com/church-399cb', aud: 'church-399cb', sub: uid, user_id: uid,
      auth_time: now, iat: now, exp: now + 3600, firebase: { sign_in_provider: 'password', identities: {} }
    }) + '.';
    return fetch(`http://${dbHost}/${path}.json?ns=church-399cb-default-rtdb&auth=${token}`,
      { method, body: body === undefined ? undefined : JSON.stringify(body) }).then((r) => r.status);
  }

  test.before(async () => {
    for (const uid of [host, guest]) {
      await getAuth().createUser({ uid, email: uid + '@example.test' });
      await db.ref('users/' + uid).set({ displayName: '회원', phone: '', role: '성도', memberType: 'member', status: 'pending' });
    }
    await db.ref('admins/' + admin).set({ name: '운영자', role: 'super' });
  });
  test.after(async () => {
    await Promise.all([host, guest].flatMap((uid) => [db.ref('users/' + uid).remove(), getAuth().deleteUser(uid).catch(() => {})]));
    await db.ref('admins/' + admin).remove();
    await deleteApp(getApp());
  });

  test('퀴즈 대회: 첫 답은 채점되고 같은 문제의 두 번째 답만 거부된다', async () => {
    const room = await quiz(host, 'roomCreate', { count: 5 });
    await quiz(guest, 'roomJoin', { code: room.code });
    await fails('failed-precondition', () => quiz(host, 'roomNext', { roomId: room.roomId }));
    await quiz(host, 'roomStart', { roomId: room.roomId });
    const { answer } = (await db.ref(`quizV2CompetitionRooms/${room.roomId}/questions/0`).get()).val();
    const result = await quiz(guest, 'roomAnswer', { roomId: room.roomId, selected: answer });
    assert.equal(result.correct, true);
    await fails('already-exists', () => quiz(guest, 'roomAnswer', { roomId: room.roomId, selected: answer }));
    const view = await quiz(host, 'roomGet', { roomId: room.roomId });
    assert.equal(view.participants.find((p) => p.uid === guest).score, result.points);
    for (let i = 0; i < 5; i += 1) await quiz(host, 'roomNext', { roomId: room.roomId });
    await fails('failed-precondition', () => quiz(host, 'roomNext', { roomId: room.roomId }));
  });

  test('정지 회원은 자기 프로필을 지워 정지를 풀 수 없다', async () => {
    await db.ref('users/' + guest + '/status').set('suspended');
    assert.equal(await asUser(guest, 'DELETE', 'users/' + guest), 401);
    assert.equal(await asUser(guest, 'PUT', 'users/' + guest + '/status', 'pending'), 401);
    await fails('permission-denied', () => hub(guest, 'profile', { agreed: true }));
    await db.ref('users/' + guest + '/status').set('pending');
    assert.equal(await asUser(guest, 'PATCH', 'users/' + guest, { displayName: '새 이름' }), 200);
  });

  test('운영자는 남의 방탈출을 숨기고 복구하고 삭제할 수 있다', async () => {
    const { id } = await escape(host, 'createDraft');
    const save = (published) => escape(host, 'save', { roomId: id, title: '시험 작품', published,
      steps: [{ id: 'step1', question: '문제입니다', answer: '답', fragment: '사랑', hints: [] }] });
    await save(true);
    await fails('permission-denied', () => escape(guest, 'moderate', { roomId: id, hidden: true }));
    await fails('permission-denied', () => escape(guest, 'adminList'));
    await fails('permission-denied', () => escape(guest, 'delete', { roomId: id }));
    await escape(admin, 'moderate', { roomId: id, hidden: true });
    assert.ok(!(await escape(guest, 'list')).rooms.some((r) => r.id === id));
    await fails('permission-denied', () => escape(guest, 'get', { roomId: id }));
    await fails('failed-precondition', () => save(true));
    await save(false);
    assert.ok((await escape(admin, 'adminList')).rooms.some((r) => r.id === id && r.hidden));
    await escape(admin, 'moderate', { roomId: id, hidden: false });
    assert.ok((await escape(guest, 'list')).rooms.some((r) => r.id === id));
    await escape(admin, 'delete', { roomId: id });
    await fails('not-found', () => escape(host, 'editorGet', { roomId: id }));
  });

  test('탈퇴하면 퀴즈 데이터가 지워지고 남의 글 집계도 줄어든다', async () => {
    const post = await hub(host, 'create', { kind: '감사', title: '감사합니다', body: '오늘도 함께해 주셔서 감사합니다.' });
    await hub(guest, 'comment', { id: post.id, body: '저도 감사해요' });
    await hub(guest, 'react', { id: post.id });
    await quiz(guest, 'customCreate', { question: '질문입니다', options: ['1', '2', '3', '4'], answer: 0, reference: '창 1:1', explanation: '설명' });
    const session = await quiz(guest, 'practiceStart', { count: 5 });
    await quiz(guest, 'practiceFinish', { sessionId: session.sessionId });
    const own = await quiz(guest, 'roomCreate', { count: 5 });
    const joined = await quiz(host, 'roomCreate', { count: 5 });
    await quiz(guest, 'roomJoin', { code: joined.code });
    await index.deleteMyAccount.run({ auth: { uid: guest }, data: { confirmation: '삭제' } });
    for (const path of ['quizStatsServer/' + guest, 'quizCustomQuestionsServer/' + guest, 'quizV2PracticeSessions/' + guest,
      'quizV2CompetitionRooms/' + own.roomId, 'quizV2CompetitionCodes/' + own.code,
      'quizV2CompetitionRooms/' + joined.roomId + '/participants/' + guest])
      assert.equal((await db.ref(path).get()).exists(), false, path);
    const left = (await db.ref('communityPosts/' + post.id).get()).val();
    assert.deepEqual([left.comments, left.reactions], [0, 0]);
    await hub(host, 'delete', { id: post.id });
  });
}
