/* 이전 교회 홈페이지가 쓰던 자료의 건수 확인·백업·일괄 삭제.
 * 새 커뮤니티와 함께 쓰는 users, admins와 최초 관리자 설정(config/security)은 다루지 않습니다.
 */
'use strict';
const { getDatabase } = require('firebase-admin/database');
const { getStorage } = require('firebase-admin/storage');
const { HttpsError } = require('firebase-functions/v2/https');

const LABELS = {
  announcements: '공지', sermons: '설교', bulletins: '주보', events: '교회 일정', gallery: '갤러리',
  config: '교회 정보', applications: '각종 신청', feedback: '의견', rooms: '재능나눔방', roomBoards: '재능나눔 게시판',
  prayers: '이전 기도제목', prayedBy: '이전 기도 참여', posts: '이전 게시글', postLikes: '이전 좋아요', postComments: '이전 댓글',
  userNotes: '개인 묵상 노트', fcmTokens: '이전 알림 등록', _seed: '초기 자료 표시'
};
const FILES = ['bulletins/', 'img/', 'posts/', 'gallery/'];
const KEEP_CONFIG = 'security';
const CONFIRM = '이전 자료 삭제';

async function read(root) {
  const value = (await getDatabase().ref(root).get()).val();
  if (root !== 'config' || !value) return value;
  const { [KEEP_CONFIG]: _kept, ...rest } = value;
  return Object.keys(rest).length ? rest : null;
}
const count = (value) => (value && typeof value === 'object' ? Object.keys(value).length : value === null ? 0 : 1);

async function summary() {
  const bucket = getStorage().bucket();
  const [items, files] = await Promise.all([
    Promise.all(Object.entries(LABELS).map(async ([id, label]) => ({ id, label, count: count(await read(id)) }))),
    Promise.all(FILES.map(async (prefix) => (await bucket.getFiles({ prefix }))[0].length))
  ]);
  return { items: items.filter((item) => item.count), files: files.reduce((a, b) => a + b, 0), confirm: CONFIRM };
}
/** 응답 크기를 줄이려고 항목 하나씩 내려줍니다. */
async function backup(id) {
  if (!Object.hasOwn(LABELS, id)) throw new HttpsError('invalid-argument', '백업할 수 없는 항목입니다.');
  return { id, data: await read(id) };
}
async function remove(confirm, actorUid) {
  if (confirm !== CONFIRM) throw new HttpsError('failed-precondition', `확인 문구 "${CONFIRM}"를 그대로 입력해주세요.`);
  const db = getDatabase(), updates = {};
  for (const id of Object.keys(LABELS)) if (id !== 'config') updates[id] = null;
  for (const key of Object.keys((await read('config')) || {})) updates[`config/${key}`] = null;
  await db.ref('communityModerationLog').push().set({ actorUid, action: 'legacyDelete', createdAt: Date.now() });
  await db.ref().update(updates);
  const bucket = getStorage().bucket();
  for (const prefix of FILES) await bucket.deleteFiles({ prefix, force: true });
  return summary();
}
module.exports = { summary, backup, remove };
