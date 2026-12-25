'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getDatabase } = require('firebase-admin/database');

const active = Boolean(process.env.FIREBASE_DATABASE_EMULATOR_HOST);
if (!active) {
  test('방탈출 통합테스트는 RTDB Emulator에서 실행', { skip: true }, () => {});
} else {
  const app = initializeApp({
    projectId: 'church-399cb',
    databaseURL: 'https://church-399cb-default-rtdb.firebaseio.com'
  });
  const db = getDatabase(app);
  const { _testing } = require('../escape-room.js');
  const namespace = 'escape-audit-' + process.pid;
  const creator = namespace + '-author';
  const guest = namespace + '-guest';
  const third = namespace + '-third';
  let gameId;
  const steps = [
    { id: 'step01', title: '첫 번째 수수께끼', question: '네 복음서 가운데 마지막 책은 무엇인가요?', answer: '요한복음', fragment: '하나님',
      imagePath: '', hints: [
        { text: '신약에 있습니다.', imagePath: '' },
        { text: '요한이 쓴 복음서입니다.', imagePath: '' }
      ] },
    { id: 'step02', title: '두 번째 수수께끼', question: '모세가 받은 율법의 개수는?', answer: '10', fragment: '은', imagePath: '',
      hints: [{ text: '두 자리 숫자입니다.', imagePath: '' }] },
    { id: 'step03', title: '세 번째 수수께끼', question: '사랑의 반대는 무관심이라는 주제를 생각해보세요.', answer: '사랑', fragment: '사랑', imagePath: '', hints: [] }
  ];
  const req = (uid, action, payload = {}) => _testing.handle({
    auth: { uid },
    data: { action, ...payload },
    rawRequest: { headers: { origin: 'https://church-399cb.web.app' } }
  });
  const verifyFailure = (code, fn) => assert.rejects(fn, error => {
    assert.equal(error.code, code, String(error?.message));
    return true;
  });
  test.after(async () => {
    if (gameId) {
      await Promise.all([
        db.ref('escapeGames/' + gameId).remove(),
        db.ref('escapeRuns').orderByChild('roomId').equalTo(gameId).get().then(async snap => {
          const deletions = [];
          snap.forEach(child => deletions.push(db.ref('escapeRuns/' + child.key).remove()));
          await Promise.all(deletions);
        })
      ]);
    }
    await Promise.all([creator, guest, third].map(uid => db.ref('users/' + uid).remove()));
    await deleteApp(app);
  });

  test('제공 방탈출: 목록 → 풀이 → 탈출, 고치거나 지울 수 없음', async () => {
    const rooms = require('../escape-ready.js');
    await db.ref('users/' + guest).set({ displayName: '참가자', status: 'pending' });
    const listed = (await req(guest, 'list')).rooms.filter(r => r.id.startsWith('ready-'));
    assert.equal(listed.length, 3);
    assert.ok(!JSON.stringify(listed).includes('가브리엘'));
    for (const [roomId, room] of Object.entries(rooms)) {
      const runId = (await req(guest, 'createRun', { roomId, mode: 'solo' })).run.id;
      for (const s of room.steps) assert.equal((await req(guest, 'answer', { runId, stepId: s.id, answer: s.answer })).correct, true, s.title);
      assert.equal((await req(guest, 'finish', { runId, finalAnswer: room.steps.map(s => s.fragment).join('') })).success, true);
      assert.ok((await req(guest, 'leaderboard', { roomId })).ranks.length >= 1);
      await db.ref('escapeRuns/' + runId).remove();
    }
    await db.ref('admins/' + third).set({ name: '운영자', role: 'super' });
    await verifyFailure('failed-precondition', () => req(third, 'delete', { roomId: 'ready-star' }));
    await verifyFailure('failed-precondition', () => req(third, 'moderate', { roomId: 'ready-star', hidden: true }));
    await assert.rejects(() => req(third, 'save', { roomId: 'ready-star', title: '바꾸기', steps, published: true }));
    assert.equal((await db.ref('escapeGames/ready-star').get()).exists(), false);
    await db.ref('admins/' + third).remove();
  });
  test('전체 흐름: 임시저장 → 공개 → 개인 탈출 → QR → 팀 협력 → 비공개 전환', async () => {
    await Promise.all([
      db.ref('users/' + creator).set({ displayName: '제작자', status: 'approved' }),
      db.ref('users/' + guest).set({ displayName: '참가자', status: 'pending' }),
      db.ref('users/' + third).set({ displayName: '세번째 참가자', status: 'pending' })
    ]);

    // 제작/소유권/임시저장
    const created = await req(creator, 'createDraft');
    gameId = created.id;
    assert.ok(gameId.length >= 4);
    await verifyFailure('permission-denied', () => req(guest, 'editorGet', { roomId: gameId }));
    const partial = [{ ...steps[0], question: '', answer: '', fragment: '', hints: [{ text: '', imagePath: '' }] }];
    await req(creator, 'save', { roomId: gameId, title: '', steps: partial, published: false });
    const partialEdit = await req(creator, 'editorGet', { roomId: gameId });
    assert.equal(partialEdit.game.steps[0].answer, '');
    await verifyFailure('invalid-argument', () => req(creator, 'save', { roomId: gameId, title: '세 문제', steps: partial, published: true }));
    await verifyFailure('invalid-argument', () => req(creator, 'createRun', { roomId: gameId, mode: 'solo' }));
    await verifyFailure('permission-denied', () => req(guest, 'get', { roomId: gameId }));

    // 비밀 정보가 공개 응답에 노출되지 않아야 함
    const saved = await req(creator, 'save', { roomId: gameId, title: '세 문제로 완성하는 사랑', theme: '성경',
      description: '3개의 암호 조각을 찾아보세요.', steps, published: true });
    assert.equal(saved.finalPreview, '하나님은사랑');
    const publicData = await req(guest, 'get', { roomId: gameId });
    assert.equal(publicData.room.steps.length, 3);
    assert.ok(!JSON.stringify(publicData.room).includes('요한복음'));
    assert.ok(!JSON.stringify(publicData.room).includes('하나님은사랑'));
    const list = await req(guest, 'list');
    assert.ok(list.rooms.some(g => g.id === gameId));

    // QR 생성 - 게임 입장/각 문제/악의적 출처 거부
    const qr = await req(creator, 'qr', { roomId: gameId, baseUrl: 'https://church-399cb.web.app/escape/',
      stepIds: steps.map(s => s.id) });
    assert.equal(qr.codes.length, 4);
    assert.ok(qr.codes.every(c => c.image.startsWith('data:image/png;base64,')));
    assert.ok(qr.codes.some(c => c.url.includes('step=step01')));
    await verifyFailure('invalid-argument', () => req(creator, 'qr', { roomId: gameId,
      baseUrl: 'https://example-evil.test/escape/', stepIds: [] }));
    await verifyFailure('permission-denied', () => req(guest, 'save', { roomId: gameId,
      title: '가짜', steps, published: true }));

    // 개인 플레이 - 오답, 힌트 순서, 정답조각, 최종 탈출
    const solo = await req(guest, 'createRun', { roomId: gameId, mode: 'solo' });
    assert.equal(solo.run.mode, 'solo');
    assert.equal(solo.run.totalSteps, 3);
    assert.ok(!JSON.stringify(solo).includes('요한복음'));
    const soloId = solo.run.id;
    await verifyFailure('permission-denied', () => req(third, 'getRun', { runId: soloId }));
    await verifyFailure('failed-precondition', () => req(guest, 'finish', { runId: soloId, finalAnswer: '하나님은사랑' }));
    const wrong = await req(guest, 'answer', { runId: soloId, stepId: 'step01', answer: '마태복음' });
    assert.equal(wrong.correct, false);
    await verifyFailure('failed-precondition', () => req(guest, 'hint', { runId: soloId, stepId: 'step01', index: 1 }));
    const h1 = await req(guest, 'hint', { runId: soloId, stepId: 'step01', index: 0 });
    assert.equal(h1.hint.text, steps[0].hints[0].text);
    const correct = await req(guest, 'answer', { runId: soloId, stepId: 'step01', answer: '요한복음' });
    assert.equal(correct.correct, true);
    assert.equal(correct.fragment, '하나님');
    assert.ok(!JSON.stringify(correct.run).includes('solvedByUid'));
    const again = await req(guest, 'answer', { runId: soloId, stepId: 'step01', answer: '요한복음' });
    assert.equal(again.alreadySolved, true);
    await req(guest, 'answer', { runId: soloId, stepId: 'step02', answer: '10' });
    await req(guest, 'answer', { runId: soloId, stepId: 'step03', answer: '사랑' });
    const badEnding = await req(guest, 'finish', { runId: soloId, finalAnswer: '실패' });
    assert.equal(badEnding.success, false);
    const success = await req(guest, 'finish', { runId: soloId, finalAnswer: '하나님 은 사랑' });
    assert.equal(success.success, true);
    assert.ok(success.run.finishedAt);
    const ranks = await req(guest, 'leaderboard', { roomId: gameId });
    assert.ok(ranks.ranks.some(r => r.mode === 'solo'));

    // 팀 모드 - 서로 다른 승인 상태 사용자, 진행 공유, 스냅샷 정답 유지
    const team = await req(creator, 'createRun', { roomId: gameId, mode: 'team', teamName: '첫 번째 조' });
    assert.match(team.run.joinCode, /^[0-9A-F]{8}$/);
    const teamId = team.run.id;
    const member2 = await req(guest, 'joinRun', { code: team.run.joinCode });
    assert.equal(member2.run.members.length, 2);
    const beforeChange = await req(guest, 'hint', { runId: teamId, stepId: 'step01', index: 0 });
    assert.equal(beforeChange.run.hintCount, 1);
    const reflected = await req(creator, 'getRun', { runId: teamId });
    assert.equal(reflected.run.hints.step01[0].text, steps[0].hints[0].text);

    // 작품을 비공개로 내리고 정답을 변경해도 진행 중 팀의 정답은 그대로.
    await req(creator, 'save', { roomId: gameId, title: '비공개 수정 작품',
      steps: [{ ...steps[0], answer: '수정된정답' }, ...steps.slice(1)], published: false });
    await verifyFailure('permission-denied', () => req(third, 'get', { roomId: gameId }));
    const member3 = await req(third, 'joinRun', { code: team.run.joinCode });
    assert.equal(member3.run.members.length, 3);
    const teamQr = await req(guest, 'qr', { roomId: gameId, runId: teamId,
      baseUrl: 'https://church-399cb.web.app/escape/', stepIds: ['step02'] });
    assert.equal(teamQr.codes.length, 3);
    assert.ok(teamQr.codes.some(c => c.id === 'team'));
    await req(guest, 'answer', { runId: teamId, stepId: 'step01', answer: '요한복음' });
    assert.equal((await req(creator, 'getRun', { runId: teamId })).run.solved.step01.fragment, '하나님');
    await req(third, 'answer', { runId: teamId, stepId: 'step02', answer: '10' });
    await req(creator, 'answer', { runId: teamId, stepId: 'step03', answer: '사랑' });
    const teamFinish = await req(guest, 'finish', { runId: teamId, finalAnswer: '하나님은사랑' });
    assert.equal(teamFinish.success, true);
    assert.ok((await req(third, 'getRun', { runId: teamId })).run.finishedAt);
    const privateRanks = await req(guest, 'leaderboard', { roomId: gameId, runId: teamId });
    assert.ok(privateRanks.ranks.some(r => r.mode === 'team'));
    const nowPrivate = await req(guest, 'list');
    assert.ok(!nowPrivate.rooms.some(g => g.id === gameId));
    await verifyFailure('permission-denied', () => req(guest, 'leaderboard', { roomId: gameId }));
  });
}
