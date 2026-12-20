'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const QRCode = require('qrcode');
const { _testing } = require('../escape-room.js');

const authorUid = 'demo_author';
const roomId = 'demo_room';
const step = {
  id: 'step01',
  title: '첫 번째 비밀',
  question: '첫 번째 문제를 풀고 말씀을 찾으세요.',
  answer: '요한복음',
  fragment: '사랑',
  imagePath: '',
  hints: [{ text: '신약의 복음서입니다.', imagePath: '' }]
};

test('문제·정답·암호 조각의 구조를 검증한다', () => {
  const validated = _testing.validateSteps([step], authorUid, roomId);
  assert.equal(validated.length, 1);
  assert.equal(validated[0].answer, '요한복음');
  assert.equal(validated[0].fragment, '사랑');
  assert.equal(validated[0].hints[0].text, '신약의 복음서입니다.');
});

test('중복 문제 ID와 비어 있는 정답을 거절한다', () => {
  assert.throws(() => _testing.validateSteps([step, step], authorUid, roomId));
  assert.throws(() => _testing.validateSteps([{ ...step, answer: '' }], authorUid, roomId));
});

test('다른 제작자의 이미지를 등록할 수 없다', () => {
  assert.throws(() => _testing.validateSteps([
    { ...step, imagePath: 'escape-media/other/demo_room/abcdefghi.webp' }
  ], authorUid, roomId));
});

test('게임 공개 데이터에는 정답·암호 조각·힌트 본문이 없다', () => {
  const game = { title: '두루마리의 비밀', theme: '성경', description: '예시',
    steps: _testing.validateSteps([step], authorUid, roomId), published: true };
  const preview = _testing.publicRoom(roomId, game);
  assert.equal(preview.stepCount, 1);
  assert.equal(preview.steps[0].question, step.question);
  assert.equal(preview.steps[0].hintCount, 1);
  for (const hidden of ['answer', 'fragment', 'hints']) {
    assert.equal(Object.hasOwn(preview.steps[0], hidden), false);
  }
});

test('최종 문장은 공백 차이와 영문 대소문자를 무시해 검증할 수 있다', () => {
  assert.equal(_testing.normalize('하나님 은 사랑'), _testing.normalize('하나님은사랑'));
  assert.equal(_testing.normalize('AGAPE'), _testing.normalize('agape'));
});

test('QR코드가 외부 이미지 서비스 없이 PNG 데이터로 생성된다', async () => {
  const png = await QRCode.toDataURL('https://church-399cb.web.app/escape/?room=demo_room&step=step01',
    { width: 240, errorCorrectionLevel: 'M' });
  assert.match(png, /^data:image\/png;base64,/);
});
