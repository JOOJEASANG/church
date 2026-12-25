/* Creator-authored Christian escape rooms. All game answers, clues and results
 * are verified server-side; RTDB has no direct client read/write permissions.
 */
'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getDatabase } = require('firebase-admin/database');
const { getStorage } = require('firebase-admin/storage');
const QRCode = require('qrcode');
const crypto = require('node:crypto');

const READY = require('./escape-ready');
const MAX_STEPS = 30;
const MAX_MEMBERS = 12;
const RUN_MS = 72 * 60 * 60 * 1000;
const ID = /^[A-Za-z0-9_-]{4,64}$/;
function str(value, max = 200) { return String(value == null ? '' : value).trim().slice(0, max); }
function error(code, message) { throw new HttpsError(code, message); }
function object(value) { return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; }
function validId(value) { if (!ID.test(String(value || ''))) error('invalid-argument', '유효하지 않은 식별자입니다.'); return String(value); }
function normalize(value) { return str(value, 250).toLocaleLowerCase('ko-KR').replace(/[\s\u200b]+/g, ''); }
function ownImage(path, uid, roomId) {
  if (!path) return '';
  const p = String(path);
  const prefix = 'escape-media/' + uid + '/' + roomId + '/';
  if (!p.startsWith(prefix) || !/^escape-media\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]{6,72}\.(jpg|jpeg|png|webp)$/i.test(p)) {
    error('invalid-argument', '이미지는 본인의 방탈출에 업로드한 파일만 사용할 수 있습니다.');
  }
  return p;
}
async function member(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) error('unauthenticated', '로그인이 필요합니다.');
  const db = getDatabase();
  const [profile, admin, helper, held] = await Promise.all(['users/', 'admins/', 'communityModerators/', 'communitySuspended/'].map(path => db.ref(path + uid).get()));
  if (!profile.exists() && !admin.exists()) error('permission-denied', '회원 프로필이 필요합니다.');
  const onHold = !helper.exists() && Number(held.child('until').val()) > Date.now();
  if (!admin.exists() && (onHold || profile.child('status').val() === 'suspended')) error('permission-denied', '현재 이용이 정지된 계정입니다.');
  const communityNick = (await db.ref('communityProfiles/' + uid + '/nickname').get()).val();
  const displayName = str(communityNick || ('이웃-' + uid.slice(-5)), 30);
  return { uid, displayName, isAdmin: admin.exists() || helper.exists() };
}
function publicRoom(id, raw) {
  const game = object(raw);
  return {
    id, title: game.title || '', description: game.description || '',
    theme: game.theme || '성경', imagePath: game.imagePath || '',
    author: game.author || '제작자', stepCount: (game.steps || []).length,
    steps: (game.steps || []).map(s => ({
      id: s.id, title: s.title, question: s.question, imagePath: s.imagePath || '',
      hintCount: (s.hints || []).length
    })),
    published: game.published === true, hiddenByAdmin: game.hiddenByAdmin === true, updatedAt: game.updatedAt || 0,
    createdAt: game.createdAt || 0
  };
}
function validateSteps(steps, uid, gameId, allowIncomplete = false) {
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > MAX_STEPS) error('invalid-argument', '문제는 1~30개로 설정해주세요.');
  const ids = new Set();
  return steps.map((source, idx) => {
    const s = object(source);
    const id = validId(s.id);
    if (ids.has(id)) error('invalid-argument', '중복된 문제 ID가 있습니다.');
    ids.add(id);
    const question = str(s.question, 1200);
    const answer = str(s.answer, 120);
    const fragment = str(s.fragment, 100);
    if (!allowIncomplete && (question.length < 3 || !answer || !fragment)) error('invalid-argument', (idx + 1) + '번 문제·정답·암호 조각을 입력해주세요.');
    const hints = (Array.isArray(s.hints) ? s.hints : []).slice(0, 3).map(h => {
      const hint = object(h);
      const text = str(hint.text, 500);
      const imagePath = ownImage(hint.imagePath, uid, gameId);
      if (!allowIncomplete && !text && !imagePath) error('invalid-argument', '빈 힌트를 제거해주세요.');
      return { text, imagePath };
    });
    return { id, title: str(s.title, 80) || ('문제 ' + (idx + 1)), question, answer,
      fragment, imagePath: ownImage(s.imagePath, uid, gameId), hints };
  });
}
async function getGame(id) {
  validId(id);
  if (Object.hasOwn(READY, id)) return READY[id];
  const snap = await getDatabase().ref('escapeGames/' + id).get();
  if (!snap.exists()) error('not-found', '방탈출을 찾을 수 없습니다.');
  return snap.val();
}
async function accessibleGame(id, uid) {
  const game = await getGame(id);
  if (!game.published && game.authorUid !== uid) error('permission-denied', '공개되지 않은 방탈출입니다.');
  return game;
}
function freshRun(run) { return Number(run && run.expiresAt) > Date.now(); }
async function getRun(id, uid) {
  validId(id);
  const snap = await getDatabase().ref('escapeRuns/' + id).get();
  if (!snap.exists()) error('not-found', '진행 중인 게임이 없습니다.');
  const run = snap.val();
  if (!run.members || !run.members[uid]) error('permission-denied', '이 게임의 참가자가 아닙니다.');
  if (!freshRun(run)) error('deadline-exceeded', '게임 이용 기간(72시간)이 만료되었습니다.');
  return run;
}
function safeRun(id, run, game) {
  const hints = {};
  const open = object(run.hints);
  for (const step of game.steps || []) {
    const marked = open[step.id] && typeof open[step.id] === 'object' ? open[step.id] : {};
    // RTDB may decode numeric hint keys as an array instead of an object.
    hints[step.id] = Object.keys(marked).filter(k => marked[k] === true).map(k => ({
      index: Number(k), text: (step.hints[Number(k)] || {}).text || '',
      imagePath: (step.hints[Number(k)] || {}).imagePath || ''
    })).filter(h => Number.isInteger(h.index) && h.index >= 0 && h.index < step.hints.length);
  }
  return {
    id, roomId: run.roomId, mode: run.mode, teamName: run.teamName || '',
    joinCode: run.joinCode || '', startedAt: run.startedAt, finishedAt: run.finishedAt || 0,
    solved: Object.fromEntries(Object.entries(object(run.solved)).map(([id, s]) => [id, { fragment: s.fragment, solvedAt: s.solvedAt, solvedBy: s.solvedBy }])), hints,
    hintCount: Number(run.hintCount) || 0, wrongCount: Number(run.wrongCount) || 0,
    members: Object.values(object(run.members)).map(p => ({ name: p.name || '참가자' })),
    totalSteps: game.steps.length, expiresAt: run.expiresAt
  };
}
function timeText(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return { seconds, minutes: Math.floor(seconds / 60) };
}
async function leaderboard(roomId) {
  validId(roomId);
  const snap = await getDatabase().ref('escapeRuns').orderByChild('roomId').equalTo(roomId).limitToLast(150).get();
  const entries = [];
  snap.forEach(child => {
    const r = child.val() || {};
    if (r.finishedAt && r.startedAt) {
      entries.push({ name: str(r.teamName || '개인 도전자', 35), mode: r.mode,
        durationMs: r.finishedAt - r.startedAt, hintCount: Number(r.hintCount) || 0,
        wrongCount: Number(r.wrongCount) || 0, finishedAt: r.finishedAt });
    }
  });
  entries.sort((a, b) => (a.durationMs + a.hintCount * 60000 + a.wrongCount * 15000) - (b.durationMs + b.hintCount * 60000 + b.wrongCount * 15000));
  return entries.slice(0, 20).map((v, i) => ({ ...v, rank: i + 1, totalSeconds: timeText(v.durationMs).seconds }));
}
async function qrCodes(memberInfo, data, originHeader) {
  const gameId = validId(data.roomId);
  let teamRun = null;
  if (data.runId) {
    teamRun = await getRun(data.runId, memberInfo.uid);
    if (teamRun.roomId !== gameId || teamRun.mode !== 'team') error('permission-denied', '해당 팀 QR을 생성할 수 없습니다.');
  }
  const game = teamRun?.gameSnapshot || await accessibleGame(gameId, memberInfo.uid);
  const base = str(data.baseUrl, 240);
  let url;
  try { url = new URL(base); } catch { error('invalid-argument', 'QR 연결 주소가 잘못되었습니다.'); }
  if (url.protocol !== 'https:' || !url.pathname.endsWith('/escape/')) error('invalid-argument', 'HTTPS 방탈출 페이지 주소만 허용합니다.');
  // The QR endpoint must point back to the hosting site, not an arbitrary page.
  const allowedHosts = ['church-399cb.web.app', 'church-399cb.firebaseapp.com'];
  const origin = requestOriginHost(originHeader);
  if (!allowedHosts.includes(url.hostname) && url.hostname !== origin) error('invalid-argument', '현재 사이트의 QR 주소만 사용할 수 있습니다.');
  const steps = Array.isArray(data.stepIds) ? data.stepIds.slice(0, MAX_STEPS) : [];
  const urls = [{ id: 'room', url: base + '?room=' + encodeURIComponent(gameId) }];
  for (const id of steps) {
    if (!(game.steps || []).some(s => s.id === id)) error('invalid-argument', '잘못된 문제 ID입니다.');
    urls.push({ id, url: base + '?room=' + encodeURIComponent(gameId) + '&step=' + encodeURIComponent(id) });
  }
  if (teamRun) urls.push({ id: 'team', url: base + '?run=' + encodeURIComponent(data.runId) });
  const codes = await Promise.all(urls.map(async item => ({
    id: item.id, url: item.url, image: await QRCode.toDataURL(item.url, { width: 240, margin: 2, errorCorrectionLevel: 'M' })
  })));
  return { codes };
}
function requestOriginHost(header) {
  try { const url = new URL(String(header || '')); if (url.protocol === 'https:') return url.hostname; } catch {}
  return 'church-399cb.web.app';
}
exports._testing = { normalize, validateSteps, publicRoom, handle: handleEscapeRoom };

function logModeration(actorUid, gameId, action) {
  return getDatabase().ref('communityModerationLog').push().set({ gameId, actorUid, action, createdAt: Date.now() });
}

async function handleEscapeRoom(request) {
  const user = await member(request);
  const d = object(request.data);
  const action = str(d.action, 35);
  const db = getDatabase();
  switch (action) {
    case 'createDraft': {
      const ref = db.ref('escapeGames').push();
      await ref.set({ authorUid: user.uid, author: '제작자', title: '새 방탈출', description: '',
        theme: '성경', published: false, steps: [], createdAt: Date.now(), updatedAt: Date.now() });
      return { id: ref.key };
    }
    case 'myGames': {
      const snap = await db.ref('escapeGames').orderByChild('authorUid').equalTo(user.uid).limitToLast(80).get();
      const entries = [];
      snap.forEach(child => { const r = child.val(); entries.push(publicRoom(child.key, r)); });
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      return { rooms: entries };
    }
    case 'list': {
      const snap = await db.ref('escapeGames').orderByChild('published').equalTo(true).limitToLast(80).get();
      const entries = [];
      snap.forEach(child => { const r = child.val(); if (r.steps && r.steps.length) entries.push(publicRoom(child.key, r)); });
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      return { rooms: [...entries, ...Object.entries(READY).map(([id, r]) => publicRoom(id, r))] };
    }
    case 'editorGet': {
      const id = validId(d.roomId);
      const game = await getGame(id);
      if (game.authorUid !== user.uid) error('permission-denied', '본인이 만든 방탈출만 수정할 수 있습니다.');
      return { id, game };
    }
    case 'save': {
      const id = validId(d.roomId);
      const old = await getGame(id);
      if (old.authorUid !== user.uid) error('permission-denied', '본인이 만든 방탈출만 수정할 수 있습니다.');
      const published = d.published === true;
      if (published && old.hiddenByAdmin) error('failed-precondition', '운영자가 숨긴 작품입니다. 임시저장만 할 수 있으며, 다시 공개하려면 운영자의 복구가 필요합니다.');
      const steps = validateSteps(d.steps, user.uid, id, !published);
      const title = str(d.title, 100) || (published ? '' : '제목 없는 방탈출');
      if (published && title.length < 2) error('invalid-argument', '방탈출 제목을 두 글자 이상 입력해주세요.');
      const content = {
        title, description: str(d.description, 1200), theme: str(d.theme, 40) || '성경',
        imagePath: ownImage(d.imagePath, user.uid, id), steps, published,
        updatedAt: Date.now(), author: str(d.author, 30) || old.author || '제작자'
      };
      await db.ref('escapeGames/' + id).update(content);
      return { id, published, finalPreview: steps.map(s => s.fragment).join('') };
    }
    case 'delete': {
      const id = validId(d.roomId);
      if (Object.hasOwn(READY, id)) error('failed-precondition', '사이트에서 제공하는 작품은 지울 수 없습니다.');
      const game = await getGame(id);
      if (game.authorUid !== user.uid && !user.isAdmin) error('permission-denied', '본인 작품만 삭제할 수 있습니다.');
      if (game.published && !user.isAdmin) error('failed-precondition', '공개 중인 작품은 먼저 비공개로 전환해주세요.');
      await db.ref('escapeGames/' + id).remove();
      const prefix = 'escape-media/' + game.authorUid + '/' + id + '/';
      await getStorage().bucket().deleteFiles({ prefix, force: true }).catch(() => {});
      if (game.authorUid !== user.uid) await logModeration(user.uid, id, 'escape-delete');
      return { ok: true };
    }
    case 'adminList': {
      if (!user.isAdmin) error('permission-denied', '관리자만 사용할 수 있습니다.');
      const snap = await db.ref('escapeGames').orderByKey().limitToLast(100).get();
      const entries = [];
      // 공개한 적 없는 개인 임시저장 작품은 운영자에게도 보여주지 않습니다.
      snap.forEach(child => {
        const r = child.val();
        if (!r.published && !r.hiddenByAdmin) return;
        const view = publicRoom(child.key, r);
        entries.push({ id: view.id, title: view.title, description: view.description, author: view.author,
          stepCount: view.stepCount, hidden: view.hiddenByAdmin, updatedAt: view.updatedAt,
          excerpt: str(view.steps.map(s => s.question).join(' / '), 300) });
      });
      entries.sort((a, b) => b.updatedAt - a.updatedAt);
      return { rooms: entries };
    }
    case 'moderate': {
      if (!user.isAdmin) error('permission-denied', '관리자만 사용할 수 있습니다.');
      if (typeof d.hidden !== 'boolean') error('invalid-argument', '처리 상태가 올바르지 않습니다.');
      const id = validId(d.roomId);
      if (Object.hasOwn(READY, id)) error('failed-precondition', '사이트에서 제공하는 작품은 숨길 수 없습니다.');
      const game = await getGame(id);
      if (d.hidden ? !game.published : !game.hiddenByAdmin) error('failed-precondition', '이미 처리되었거나 공개되지 않은 작품입니다.');
      // 숨긴 동안 제작자가 비워 둔 문제가 있으면 다시 공개하지 않습니다.
      if (!d.hidden) validateSteps(game.steps, game.authorUid, id);
      await db.ref('escapeGames/' + id).update({ published: !d.hidden, hiddenByAdmin: d.hidden ? true : null });
      await logModeration(user.uid, id, d.hidden ? 'escape-hide' : 'escape-restore');
      return { ok: true };
    }
    case 'get': {
      const id = validId(d.roomId);
      const game = await accessibleGame(id, user.uid);
      return { room: publicRoom(id, game) };
    }
    case 'createRun': {
      const roomId = validId(d.roomId);
      const game = await accessibleGame(roomId, user.uid);
      if (!game.steps || game.steps.length < 1) error('failed-precondition', '아직 문제를 등록하지 않았습니다.');
      // Drafts can be saved incomplete but cannot be played until every puzzle is valid.
      validateSteps(game.steps, game.authorUid, roomId);
      const mode = d.mode === 'team' ? 'team' : 'solo';
      const teamName = mode === 'team' ? str(d.teamName, 35) || '우리 팀' : '개인 도전자';
      const ref = db.ref('escapeRuns').push();
      const now = Date.now();
      let joinCode = '';
      if (mode === 'team') {
        let reserved = false;
        for (let i = 0; i < 8; i += 1) {
          const candidate = crypto.randomBytes(5).toString('hex').slice(0, 8).toUpperCase();
          const claim = await db.ref('escapeJoinCodes/' + candidate).transaction(current => current
            ? undefined : { runId: ref.key, expiresAt: now + RUN_MS }, undefined, false);
          if (claim.committed) { joinCode = candidate; reserved = true; break; }
        }
        if (!reserved) error('resource-exhausted', '팀 코드를 만들지 못했습니다. 다시 시도해주세요.');
      }
      const run = { roomId, mode, teamName, joinCode, leaderUid: user.uid, startedAt: now, expiresAt: now + RUN_MS,
        gameSnapshot: game, memberCount: 1,
        members: { [user.uid]: { name: user.displayName, joinedAt: now } },
        solved: {}, hints: {}, attempts: {}, hintCount: 0, wrongCount: 0, finishedAt: 0 };
      await ref.set(run);
      return { run: safeRun(ref.key, run, game), room: publicRoom(roomId, game) };
    }
    case 'joinRun': {
      let id = d.runId ? validId(d.runId) : '';
      if (!id) {
        const code = str(d.code, 12).toUpperCase();
        if (!/^[0-9A-F]{8}$/.test(code)) error('invalid-argument', '8자리 팀 참가 코드를 입력해주세요.');
        const codeSnap = await db.ref('escapeJoinCodes/' + code).get();
        if (!codeSnap.exists() || Number(codeSnap.child('expiresAt').val()) < Date.now()) error('not-found', '팀 참가 코드를 찾지 못했습니다.');
        id = validId(codeSnap.child('runId').val());
      }
      const ref = db.ref('escapeRuns/' + id);
      const snap = await ref.get();
      if (!snap.exists()) error('not-found', '참가할 팀을 찾지 못했습니다.');
      const existing = snap.val();
      if (!freshRun(existing) || existing.finishedAt || existing.mode !== 'team') error('failed-precondition', '종료되었거나 만료된 팀입니다.');
      if (!existing.members?.[user.uid]) {
        const countRef = ref.child('memberCount');
        const count = await countRef.transaction(value => {
          const n = Number(value) || Object.keys(existing.members || {}).length;
          return n >= MAX_MEMBERS ? undefined : n + 1;
        }, undefined, false);
        if (!count.committed) error('resource-exhausted', '팀 참가 정원(12명)이 가득 찼습니다.');
        let added = false;
        try {
          const membership = await ref.child('members/' + user.uid).transaction(current => {
            if (current) return;
            added = true;
            return { name: user.displayName, joinedAt: Date.now() };
          }, undefined, false);
          if (!membership.committed) added = false;
        } catch (e) {
          added = false;
          throw e;
        } finally {
          if (!added) await countRef.transaction(n => Math.max(1, (Number(n) || 1) - 1));
        }
      }
      const run = (await ref.get()).val();
      if (!run.members?.[user.uid]) error('failed-precondition', '팀 참가 정보를 저장하지 못했습니다.');
      const game = run.gameSnapshot || await accessibleGame(run.roomId, user.uid);
      return { run: safeRun(id, run, game), room: publicRoom(run.roomId, game) };
    }
    case 'getRun': {
      const id = validId(d.runId);
      const run = await getRun(id, user.uid);
      const game = (run.gameSnapshot || await accessibleGame(run.roomId, user.uid));
      return { run: safeRun(id, run, game), room: publicRoom(run.roomId, game) };
    }
    case 'answer': {
      const id = validId(d.runId), stepId = validId(d.stepId);
      const run = await getRun(id, user.uid);
      if (run.finishedAt) error('failed-precondition', '이미 탈출한 게임입니다.');
      const game = run.gameSnapshot || await accessibleGame(run.roomId, user.uid);
      const step = (game.steps || []).find(s => s.id === stepId);
      if (!step) error('not-found', '문제를 찾지 못했습니다.');
      if (run.solved?.[stepId]) return { correct: true, alreadySolved: true, run: safeRun(id, run, game) };
      const answer = normalize(d.answer);
      if (!answer) error('invalid-argument', '정답을 입력해주세요.');
      const correct = answer === normalize(step.answer);
      const now = Date.now();
      const countRef = db.ref('escapeRuns/' + id + '/attempts/' + user.uid + '/' + stepId);
      const count = await countRef.transaction(raw => {
        const counter = object(raw);
        const since = Number(counter.since) || now;
        const recent = now - since < 60000;
        const failed = recent ? Number(counter.failed) || 0 : 0;
        if (failed >= 8) return;
        return { failed: failed + (correct ? 0 : 1), since: recent ? since : now };
      }, undefined, false);
      if (!count.committed) error('resource-exhausted', '입력 횟수가 많습니다. 1분 후 다시 시도해주세요.');
      if (correct) {
        const solved = await db.ref('escapeRuns/' + id + '/solved/' + stepId).transaction(existing => {
          if (existing) return;
          return { fragment: step.fragment, solvedAt: now, solvedBy: user.displayName, solvedByUid: user.uid };
        }, undefined, false);
        const updated = await getRun(id, user.uid);
        return { correct: true, alreadySolved: !solved.committed, fragment: step.fragment, run: safeRun(id, updated, game) };
      }
      await db.ref('escapeRuns/' + id + '/wrongCount').transaction(value => (Number(value) || 0) + 1);
      return { correct: false, fragment: '', run: safeRun(id, await getRun(id, user.uid), game) };
    }
    case 'hint': {
      const id = validId(d.runId), stepId = validId(d.stepId);
      const index = Number(d.index);
      const run = await getRun(id, user.uid);
      if (run.finishedAt) error('failed-precondition', '이미 탈출한 게임입니다.');
      const game = run.gameSnapshot || await accessibleGame(run.roomId, user.uid);
      const step = (game.steps || []).find(s => s.id === stepId);
      if (!step || !Number.isInteger(index) || index < 0 || index >= (step.hints || []).length) error('invalid-argument', '힌트를 찾지 못했습니다.');
      const prefix = db.ref('escapeRuns/' + id + '/hints/' + stepId);
      if (index > 0) {
        const previous = await prefix.child(String(index - 1)).get();
        if (previous.val() !== true) error('failed-precondition', '이전 힌트를 먼저 확인해주세요.');
      }
      const result = await prefix.child(String(index)).transaction(current => current === true ? undefined : true, undefined, false);
      if (result.committed) {
        await db.ref('escapeRuns/' + id + '/hintCount').transaction(value => (Number(value) || 0) + 1);
      }
      return { hint: step.hints[index], run: safeRun(id, await getRun(id, user.uid), game) };
    }
    case 'finish': {
      const id = validId(d.runId);
      const run = await getRun(id, user.uid);
      const game = run.gameSnapshot || await accessibleGame(run.roomId, user.uid);
      if (Object.keys(object(run.solved)).length !== game.steps.length) error('failed-precondition', '모든 문제를 먼저 해결해주세요.');
      const expected = game.steps.map(s => s.fragment).join('');
      if (normalize(d.finalAnswer) !== normalize(expected)) return { success: false, message: '최종 문장이 일치하지 않습니다. 획득한 조각을 순서대로 연결해주세요.' };
      const now = Date.now();
      await db.ref('escapeRuns/' + id + '/finishedAt').transaction(value => Number(value) > 0 ? value : now);
      return { success: true, run: safeRun(id, await getRun(id, user.uid), game) };
    }
    case 'leaderboard': {
      const id = validId(d.roomId);
      if (d.runId) {
        const run = await getRun(d.runId, user.uid);
        if (run.roomId !== id) error('permission-denied', '다른 게임의 기록에는 접근할 수 없습니다.');
      } else await accessibleGame(id, user.uid);
      return { ranks: await leaderboard(id) };
    }
    case 'qr': return qrCodes(user, d, request.rawRequest?.headers?.origin);
    default: error('invalid-argument', '지원하지 않는 방탈출 요청입니다.');
  }
}

exports.escapeRoom = onCall({ cors: true, timeoutSeconds: 60, memory: '512MiB' }, handleEscapeRoom);
