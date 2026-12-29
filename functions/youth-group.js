'use strict';
/* 공동체 모임: 공동체 방, 가입 없는 퀴즈 참여, 게임 뒤 나눔, 공동체 기도.
 * 모든 youth* 경로는 클라이언트 직접 접근이 막혀 있고 이 함수만 읽고 씁니다. */
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getDatabase } = require('firebase-admin/database');
const quiz = require('./bible-quiz-v2.js')._room;
const bingo = require('./youth-bingo.js');
const { gameOf } = require('./games/index.js');
const battle = require('./youth-battle.js');
const { member, quota, personalContact } = require('./community-hub.js')._shared;

const DEPTS = ['구역·소그룹', '장년부', '청년부', '고등부', '중등부', '가정', '친구 모임', '연합'];
const PLAY_URL = 'https://church-korea.web.app/play/';
const MEETING_MS = 24 * 60 * 60 * 1000;
const MAX_MEMBERS = 200;
const MAX_GUESTS = 150;
const MAX_NOTES = 3;
const MAX_TEAMS = 10;
// 막지 않고, 글을 쓴 사람에게 도움받을 곳을 바로 안내하기 위한 표현입니다.
const CRISIS = /자살|자해|죽고\s*싶|죽고싶|사라지고\s*싶|살기\s*싫|죽어\s*버리|학대|성폭력|성추행|때려요|맞고\s*있/;

const bad = (message, code = 'invalid-argument') => { throw new HttpsError(code, message); };
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const ref = (path) => getDatabase().ref(path);
const read = async (path) => (await ref(path).get()).val();
const hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const helpNeeded = (value) => CRISIS.test(value);
function text(v, min, max, label) {
  const s = String(v ?? '').trim();
  if (s.length < min || s.length > max) bad(`${label}: ${min}~${max}자로 입력해주세요.`);
  if (personalContact(s)) bad('전화번호나 이메일은 적지 말아주세요.');
  return s;
}
function id(v) {
  const s = String(v ?? '');
  if (!/^[-A-Za-z0-9_]{4,128}$/.test(s)) bad('유효하지 않은 요청입니다.');
  return s;
}
function newCode(length) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => alphabet[crypto.randomInt(alphabet.length)]).join('');
}
async function claimCode(root, length, value) {
  for (let i = 0; i < 8; i += 1) {
    const code = newCode(length);
    const result = await ref(`${root}/${code}`).transaction((now) => (now ? undefined : value), undefined, false);
    if (result.committed) return code;
  }
  return bad('코드를 만들지 못했습니다. 다시 시도해주세요.', 'resource-exhausted');
}

/* ---------- 공동체 ---------- */
const active = (group) => Object.entries(obj(group.members)).filter(([, m]) => m.status === 'active');
const teachers = (group) => active(group).filter(([, m]) => m.role === 'teacher');
// "리더에게만" 글은 리더 한 명만 보는 일이 없도록 리더가 둘 이상일 때만 받습니다.
const teacherNotes = (group) => teachers(group).length >= 2;

async function groupFor(uid, groupId, teacherOnly = false) {
  const gid = id(groupId);
  const group = await read(`youthGroups/${gid}`);
  const me = group?.members?.[uid];
  if (!me) bad('이 공동체의 구성원이 아닙니다.', 'permission-denied');
  if (me.status !== 'active') bad('리더의 승인을 기다리고 있습니다.', 'permission-denied');
  if (teacherOnly && me.role !== 'teacher') bad('리더만 할 수 있습니다.', 'permission-denied');
  return { gid, group, me };
}
const care = require('./youth-care.js')({ bad, obj, id, text, ref, read, hash, groupFor, activeMembers: active });
function visibility(group, value) {
  if (value !== 'teachers') return 'group';
  if (!teacherNotes(group)) bad('리더가 두 명 이상 등록된 뒤에 리더에게만 보낼 수 있습니다.', 'failed-precondition');
  return 'teachers';
}
async function collectGroup(updates, gid, group) {
  updates[`youthGroups/${gid}`] = null;
  updates[`youthPrayers/${gid}`] = null;
  await care.collectAll(updates, gid);
  if (group.inviteCode) updates[`youthGroupCodes/${group.inviteCode}`] = null;
  for (const uid of Object.keys(obj(group.members))) updates[`youthUserGroups/${uid}/${gid}`] = null;
  const meetings = await ref('youthMeetings').orderByChild('groupId').equalTo(gid).get();
  const list = [];
  meetings.forEach((child) => { list.push([child.key, child.val()]); });
  for (const [mid, meeting] of list) {
    await collectLive(updates, mid, meeting);
    updates[`youthMeetings/${mid}`] = null;
    updates[`youthNotes/${mid}`] = null;
  }
}
/** 회원 탈퇴 때 호출됩니다. 맡은 공동체는 다른 리더에게 넘기고, 리더가 없으면 공동체를 지웁니다. */
async function collectYouthDeletes(updates, uid) {
  for (const gid of Object.keys(obj(await read(`youthUserGroups/${uid}`)))) {
    const group = await read(`youthGroups/${gid}`);
    if (!group) continue;
    const heir = teachers(group).find(([other]) => other !== uid);
    if (group.ownerUid === uid && !heir) { await collectGroup(updates, gid, group); continue; }
    if (group.ownerUid === uid) updates[`youthGroups/${gid}/ownerUid`] = heir[0];
    await collectLeave(updates, gid, uid);
  }
  updates[`youthUserGroups/${uid}`] = null;
}
async function collectLeave(updates, gid, uid) {
  updates[`youthGroups/${gid}/members/${uid}`] = null;
  await care.collectMember(updates, gid, uid);
  updates[`youthUserGroups/${uid}/${gid}`] = null;
  for (const [pid, prayer] of Object.entries(obj(await read(`youthPrayers/${gid}`)))) {
    if (prayer.authorUid === uid) updates[`youthPrayers/${gid}/${pid}`] = null;
    else if (prayer.prayed?.[uid]) updates[`youthPrayers/${gid}/${pid}/prayed/${uid}`] = null;
  }
}

/* ---------- 모임 ---------- */
/** 참가 토큰·코드·퀴즈 방처럼 모임이 끝나면 필요 없는 것만 모읍니다. */
async function collectLive(updates, mid, meeting) {
  const guests = await ref('youthGuests').orderByChild('meetingId').equalTo(mid).get();
  guests.forEach((child) => { updates[`youthGuests/${child.key}`] = null; });
  if (meeting.code) updates[`youthMeetingCodes/${meeting.code}`] = null;
  if (meeting.type === 'battle' && meeting.game) await battle.collectLeave(updates, meeting.game.battle, mid);
  if (meeting.quizRoomId) {
    updates[`quizV2CompetitionRooms/${meeting.quizRoomId}`] = null;
    if (meeting.quizCode) updates[`quizV2CompetitionCodes/${meeting.quizCode}`] = null;
  }
}
async function closeMeeting(mid, meeting) {
  const updates = {};
  await collectLive(updates, mid, meeting);
  Object.assign(updates, {
    [`youthMeetings/${mid}/status`]: 'closed', [`youthMeetings/${mid}/closedAt`]: Date.now(),
    [`youthMeetings/${mid}/code`]: null, [`youthMeetings/${mid}/names`]: null, [`youthMeetings/${mid}/bingo`]: null, [`youthMeetings/${mid}/game`]: null, [`youthMeetings/${mid}/quizRoomId`]: null, [`youthMeetings/${mid}/quizCode`]: null
  });
  await ref('/').update(updates);
}
async function meetingById(mid) {
  const meeting = await read(`youthMeetings/${id(mid)}`);
  if (!meeting) bad('모임을 찾을 수 없습니다.', 'not-found');
  return meeting;
}
async function meetingForTeacher(uid, mid) {
  const meeting = await meetingById(mid);
  const { group } = await groupFor(uid, meeting.groupId, true);
  return { meeting, group };
}
const liveRoom = (meeting) => (meeting.quizRoomId && meeting.status !== 'closed' ? quiz.roomById(meeting.quizRoomId) : null);
function quizState(meeting, room) {
  const index = Number(room.currentIndex);
  const q = meeting.status === 'quiz' ? room.questions[index] : null;
  const revealed = Boolean(q) && Number(meeting.revealed ?? -1) >= index;
  const board = quiz.people(room);
  return {
    index, total: room.questions.length, revealed,
    question: q ? quiz.publicQuestion(q) : null,
    solution: revealed ? { answer: Number(q.answer), reference: q.reference || '', explanation: q.explanation || '' } : null,
    answered: board.filter((p) => Number(room.participants[p.uid].lastAnsweredIndex) === index).length,
    board
  };
}
async function notes(mid, all) {
  return Object.entries(obj(await read(`youthNotes/${mid}`)))
    .filter(([, n]) => all || n.visibility === 'group')
    .map(([key, n]) => ({ id: key, name: n.name, kind: n.kind, body: n.body, visibility: n.visibility, createdAt: n.createdAt }))
    .sort((a, b) => a.createdAt - b.createdAt);
}
async function hostView(uid, mid) {
  let { meeting, group } = await meetingForTeacher(uid, mid);
  if (meeting.status !== 'closed' && meeting.expiresAt < Date.now()) {
    await closeMeeting(mid, meeting);
    meeting = await meetingById(mid);
  }
  const room = await liveRoom(meeting);
  const state = room ? quizState(meeting, room) : null;
  return {
    id: mid, groupId: meeting.groupId, groupName: group.name, title: meeting.title, passage: meeting.passage,
    question: meeting.question, status: meeting.status, code: meeting.code || '',
    type: meeting.type || 'quiz',
    quiz: state ? { ...state, board: state.board.map((p) => ({ name: p.name, score: p.score })) } : null,
    bingo: meeting.bingo ? { missions: meeting.bingo.missions, teams: bingo.teams(meeting.bingo), requests: bingo.requests(meeting.bingo) } : null,
    game: meeting.type === 'battle' && meeting.game ? { ...await battle.view(meeting.game.battle, mid), ...hostPeople(meeting) } : meeting.game ? { ...gameOf(meeting.type).host(meeting.game, Date.now(), meeting.status), ...hostPeople(meeting) } : null,
    notes: await notes(mid, true)
  };
}
/** 놀이 상태를 한 번에 바꿉니다. 여러 명이 동시에 눌러도 순서대로 처리됩니다. */
async function changeGame(mid, change) {
  let problem = null;
  const result = await ref(`youthMeetings/${mid}/game`).transaction((now) => {
    problem = null;
    if (!now) return now;
    try { return change(now); } catch (error) { problem = error; return undefined; }
  }, undefined, false);
  if (problem) throw problem;
  if (!result.snapshot.exists()) bad('이미 끝난 모임입니다.', 'failed-precondition');
}
function hostPeople(meeting) {
  const list = Object.values(obj(meeting.game.players));
  const teams = Array.from({ length: Number(meeting.game.teams) || 0 }, (_, i) => ({ no: i + 1, names: list.filter((p) => p.team === i + 1).map((p) => p.name) }));
  return { people: list.map((p) => p.name), teams };
}
async function gameHost(uid, d) {
  const mid = id(d.meetingId);
  const { meeting } = await meetingForTeacher(uid, mid), game = gameOf(meeting.type);
  if (meeting.type === 'battle' && meeting.status === 'game') {
    await (d.act === 'mission' ? battle.mission : battle.next)(meeting.game.battle, mid, d);
    return hostView(uid, mid);
  }
  if (!game || meeting.status !== 'game') bad('놀이를 진행하는 중에만 할 수 있습니다.', 'failed-precondition');
  await changeGame(mid, (now) => game.hostAct(now, d, Date.now()));
  if (d.act === 'drop' && meeting.game.players?.[d.id]) await ref(`youthGuests/${id(d.id)}`).remove();
  return hostView(uid, mid);
}
/** 기기를 바꾸거나 기록을 지운 멤버가 같은 자리로 돌아오게 합니다. 이전 기기의 참가 정보는 쓸 수 없게 됩니다. */
async function gameRejoin(uid, d) {
  const mid = id(d.meetingId), guestId = id(d.id);
  const { meeting } = await meetingForTeacher(uid, mid), path = `youthGuests/${guestId}`, guest = await read(path);
  if (!meeting.code || guest?.meetingId !== mid) bad('참가자를 찾지 못했습니다.', 'not-found');
  const secret = crypto.randomBytes(24).toString('hex');
  await ref(`${path}/secretHash`).set(hash(secret));
  const url = `${PLAY_URL}?code=${meeting.code}#resume=${guestId}.${secret}`;
  return { name: guest.name, image: await QRCode.toDataURL(url, { width: 480, margin: 2, errorCorrectionLevel: 'M' }) };
}
async function gameSheet(uid, d) {
  const { meeting } = await meetingForTeacher(uid, d.meetingId), game = gameOf(meeting.type);
  if (!game?.sheet || !meeting.game) bad('인쇄할 QR이 없습니다.', 'failed-precondition');
  return { title: meeting.title, items: await Promise.all(game.sheet(meeting.game).map(async (item) => ({ ...item,
    image: await QRCode.toDataURL(`${PLAY_URL}?code=${meeting.code}&find=${item.code}`, { width: 420, margin: 2, errorCorrectionLevel: 'M' }) }))) };
}
async function advance(uid, d) {
  const mid = id(d.meetingId);
  const { meeting } = await meetingForTeacher(uid, mid);
  const step = String(d.step || '');
  if (meeting.status === 'closed') bad('이미 끝난 모임입니다.', 'failed-precondition');
  if (step === 'close') { await closeMeeting(mid, meeting); return hostView(uid, mid); }
  if (meeting.type === 'bingo') {
    if (step === 'start') {
      if (!bingo.players(meeting.bingo).length) bad('참가자가 들어온 뒤 시작해주세요.', 'failed-precondition');
      if (meeting.status === 'lobby') await ref(`youthMeetings/${mid}/status`).set('bingo');
    } else if (step === 'share') await ref(`youthMeetings/${mid}/status`).set('share');
    else bad('지원하지 않는 진행 단계입니다.');
    return hostView(uid, mid);
  }
  if (meeting.type === 'battle') {
    const bid = meeting.game.battle;
    if (step === 'start') await battle.start(bid, mid);
    else if (step === 'share') { await battle.finish(bid, mid); await ref(`youthMeetings/${mid}/status`).set('share'); }
    else bad('지원하지 않는 진행 단계입니다.');
    return hostView(uid, mid);
  }
  const game = gameOf(meeting.type);
  if (game) {
    if (step === 'start') {
      if (meeting.status !== 'lobby') return hostView(uid, mid);
      if (Object.keys(obj(meeting.game.players)).length < (game.min || 1)) bad(game.min ? `${game.min}명 이상 들어온 뒤 시작해주세요.` : '참가자가 들어온 뒤 시작해주세요.', 'failed-precondition');
      const claim = await ref(`youthMeetings/${mid}/status`).transaction((now) => (now === 'lobby' || now === null ? 'game' : undefined), undefined, false);
      if (claim.committed) await changeGame(mid, (now) => game.start(now, Date.now()));
    } else if (step === 'share') await ref(`youthMeetings/${mid}/status`).set('share');
    else bad('지원하지 않는 진행 단계입니다.');
    return hostView(uid, mid);
  }
  const host = { uid: meeting.hostUid };
  const target = { roomId: meeting.quizRoomId };
  const room = await quiz.roomById(meeting.quizRoomId);
  // 두 번 눌리거나 다른 리더가 먼저 넘긴 경우 문제를 건너뛰지 않게 합니다.
  const current = meeting.status === 'quiz' && Number(d.index) === Number(room.currentIndex);
  if (step === 'start') {
    if (meeting.status !== 'lobby') return hostView(uid, mid);
    if (!Object.keys(obj(room.participants)).length) bad('참가자가 들어온 뒤 시작해주세요.', 'failed-precondition');
    await quiz.roomStart(host, target);
    await ref(`youthMeetings/${mid}`).update({ status: 'quiz', revealed: -1 });
  } else if (step === 'reveal') {
    if (current) await ref(`youthMeetings/${mid}/revealed`).set(Number(room.currentIndex));
  } else if (step === 'next') {
    if (current) {
      const next = await quiz.roomNext(host, target);
      if (next.status === 'finished') await ref(`youthMeetings/${mid}/status`).set('share');
    }
  } else if (step === 'share') {
    await ref(`youthMeetings/${mid}/status`).set('share');
  } else bad('지원하지 않는 진행 단계입니다.');
  return hostView(uid, mid);
}

/** 리더가 미션을 확인하거나(done) 되돌립니다. 요청이 없어도 직접 채울 수 있습니다. */
async function bingoMark(uid, d) {
  const mid = id(d.meetingId);
  const { meeting } = await meetingForTeacher(uid, mid);
  if (meeting.type !== 'bingo' || meeting.status !== 'bingo') bad('빙고를 진행하는 중에만 확인할 수 있습니다.', 'failed-precondition');
  const team = teamNo(d.team, meeting), cell = cellNo(d.cell);
  await ref(`youthMeetings/${mid}/bingo/cells/${team}/${cell}`).transaction((now) => {
    if (d.done !== true) return null;
    return now?.state === 'done' ? undefined : { state: 'done', at: Date.now() };
  }, undefined, false);
  return hostView(uid, mid);
}
function teamNo(v, meeting) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > Number(meeting.bingo?.teams)) bad('조를 다시 선택해주세요.');
  return n;
}
function cellNo(v) {
  const n = Number(v);
  if (v === null || v === '' || !Number.isInteger(n) || n < 0 || n >= bingo.SIZE) bad('미션을 다시 선택해주세요.');
  return n;
}

/* ---------- 가입 없는 참가 ---------- */
async function playJoin(d) {
  const code = String(d.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) bad('모임 코드 6자리를 입력해주세요.');
  const name = text(d.name, 1, 12, '별명');
  const entry = await read(`youthMeetingCodes/${code}`);
  if (!entry || entry.expiresAt < Date.now()) bad('열려 있는 모임을 찾지 못했습니다. 코드를 확인해주세요.', 'not-found');
  const mid = entry.meetingId;
  const meeting = await meetingById(mid);
  if (meeting.status === 'closed') bad('이미 끝난 모임입니다.', 'failed-precondition');
  const rule = gameOf(meeting.type), limit = Math.min(MAX_GUESTS, rule?.max || MAX_GUESTS);
  if (rule?.closed && meeting.status !== 'lobby') bad('이미 짝을 정해서 새로 들어올 수 없어요. 리더에게 말씀해주세요.', 'failed-precondition');
  // 정원과 별명을 한 번에 확보해 동시에 들어와도 겹치지 않게 합니다.
  const key = hash(name.toLocaleLowerCase('ko-KR').replace(/\s+/g, '')).slice(0, 24);
  let full = false;
  const claim = await ref(`youthMeetings/${mid}/names`).transaction((now) => {
    const names = obj(now);
    full = Object.keys(names).length >= limit;
    if (full || names[key]) return undefined;
    return { ...names, [key]: true };
  }, undefined, false);
  if (!claim.committed) bad(full ? '참가 인원이 가득 찼습니다.' : '이미 쓰고 있는 별명입니다. 다른 별명을 적어주세요.', 'already-exists');
  const guestId = 'guest-' + crypto.randomBytes(9).toString('hex');
  const secret = crypto.randomBytes(24).toString('hex');
  await ref(`youthGuests/${guestId}`).set({ meetingId: mid, name, secretHash: hash(secret), notes: 0, expiresAt: entry.expiresAt });
  if (meeting.type === 'bingo') {
    await ref(`youthMeetings/${mid}/bingo/players`).transaction(
      (now) => ({ ...obj(now), [guestId]: { name, team: bingo.smallestTeam(now, Number(meeting.bingo.teams)) } }), undefined, false);
  } else if (gameOf(meeting.type) || meeting.type === 'battle') {
    if (meeting.type === 'battle') await battle.addPlayer(meeting.game.battle, guestId, mid);
    await changeGame(mid, (now) => ({ ...now, players: { ...now.players, [guestId]: { name, ...(now.teams ? { team: bingo.smallestTeam(now.players, Number(now.teams)) } : {}) } } }));
  } else await quiz.roomJoin({ uid: guestId, name }, { roomId: meeting.quizRoomId });
  return { token: `${guestId}.${secret}`, view: await playView(guestId, { meetingId: mid, name, notes: 0 }) };
}
async function guestFrom(token) {
  const [guestId, secret] = String(token ?? '').split('.');
  if (!/^guest-[0-9a-f]{18}$/.test(guestId || '') || !secret) bad('다시 참가해주세요.', 'unauthenticated');
  const guest = await read(`youthGuests/${guestId}`);
  if(guest?.secretHash===hash(secret)&&guest.expiresAt<Date.now()){
    const meeting=await read(`youthMeetings/${guest.meetingId}`);
    if(meeting&&meeting.status!=='closed'&&meeting.expiresAt<Date.now())await closeMeeting(guest.meetingId,meeting);
  }
  if (!guest || guest.secretHash !== hash(secret) || guest.expiresAt < Date.now()) bad('모임이 끝났거나 참가 정보가 만료되었습니다.', 'unauthenticated');
  return { guestId, guest };
}
async function playView(guestId, guest) {
  const meeting = await meetingById(guest.meetingId);
  if (meeting.status === 'closed') return { status: 'closed', title: meeting.title };
  const [room, group] = await Promise.all([liveRoom(meeting), read(`youthGroups/${meeting.groupId}`)]);
  if (meeting.type === 'bingo') return bingoView(guestId, guest, meeting, group);
  if (gameOf(meeting.type) || meeting.type === 'battle') return gameView(guestId, guest, meeting, group);
  const state = quizState(meeting, room);
  const rank = state.board.findIndex((p) => p.uid === guestId);
  const me = room.participants?.[guestId] || {};
  const view = {
    status: meeting.status, title: meeting.title, groupName: group?.name || '', name: guest.name, players: state.board.length,
    quiz: { ...state, board: state.board.slice(0, 5).map((p) => ({ name: p.name, score: p.score })) },
    me: { rank: rank + 1, score: Number(me.score) || 0, answered: Number(me.lastAnsweredIndex) === state.index }
  };
  return meeting.status === 'share' ? { ...view, ...await shareView(guest, meeting, group) } : view;
}
async function shareView(guest, meeting, group) {
  return {
    passage: meeting.passage, question: meeting.question, notes: await notes(guest.meetingId, false),
    notesLeft: Math.max(0, MAX_NOTES - (Number(guest.notes) || 0)), teacherNotes: teacherNotes(group || {})
  };
}
async function bingoView(guestId, guest, meeting, group) {
  const people = bingo.players(meeting.bingo), team = people.find((p) => p.id === guestId)?.team || 1;
  // 다른 조 멤버의 별명은 보내지 않습니다.
  const list = bingo.teams(meeting.bingo).map(({ names, ...t }) => ({ ...t, size: names.length, ...(t.no === team ? { names } : {}) }));
  const view = { type: 'bingo', status: meeting.status, title: meeting.title, groupName: group?.name || '', name: guest.name, players: people.length,
    bingo: { team, teams: list, missions: meeting.status === 'lobby' ? [] : meeting.bingo.missions } };
  return meeting.status === 'share' ? { ...view, ...await shareView(guest, meeting, group) } : view;
}
async function gameView(guestId, guest, meeting, group) {
  const s = meeting.game, list = Object.values(obj(s.players)), team = s.players?.[guestId]?.team || 0;
  const view = { type: meeting.type, status: meeting.status, title: meeting.title, groupName: group?.name || '', name: guest.name, players: list.length,
    team, teams: Array.from({ length: Number(s.teams) || 0 }, (_, i) => ({ no: i + 1, size: list.filter((p) => p.team === i + 1).length })),
    game: meeting.status === 'lobby' ? null : meeting.type === 'battle' ? await battle.view(s.battle, guest.meetingId, guestId) : gameOf(meeting.type).play(s, guestId, Date.now(), meeting.status) };
  return meeting.status === 'share' ? { ...view, ...await shareView(guest, meeting, group) } : view;
}
async function playGame(d) {
  const { guestId, guest } = await guestFrom(d.token);
  const meeting = await meetingById(guest.meetingId), game = gameOf(meeting.type);
  if (meeting.type === 'battle' && meeting.status === 'game') {
    await battle.answer(meeting.game.battle, guestId, d);
    return { view: await playView(guestId, guest) };
  }
  if (!game || meeting.status !== 'game') bad(meeting.status === 'lobby' ? '리더가 시작하면 할 수 있어요.' : '놀이가 끝났습니다.', 'failed-precondition');
  await changeGame(guest.meetingId, (now) => {
    if (!now.players?.[guestId]) bad('다시 참가해주세요.', 'failed-precondition');
    return game.playAct(now, guestId, d, Date.now());
  });
  return { view: await playView(guestId, guest) };
}
async function bingoGuest(d) {
  const { guestId, guest } = await guestFrom(d.token);
  const meeting = await meetingById(guest.meetingId);
  if (meeting.type !== 'bingo' || !['lobby', 'bingo'].includes(meeting.status)) bad('지금은 할 수 없습니다.', 'failed-precondition');
  return { guestId, guest, meeting, path: `youthMeetings/${guest.meetingId}/bingo` };
}
async function playTeam(d) {
  const { guestId: gid, guest: who } = await guestFrom(d.token), mine = await meetingById(who.meetingId);
  if (gameOf(mine.type)) {
    if (!mine.game?.teams || !['lobby', 'game'].includes(mine.status)) bad('지금은 할 수 없습니다.', 'failed-precondition');
    const team = Number(d.team);
    if (!Number.isInteger(team) || team < 1 || team > Number(mine.game.teams)) bad('조를 다시 선택해주세요.');
    await changeGame(who.meetingId, (now) => ({ ...now, players: { ...now.players, [gid]: { ...now.players[gid], team } } }));
    return { view: await playView(gid, who) };
  }
  const { guestId, guest, meeting, path } = await bingoGuest(d);
  await ref(`${path}/players/${guestId}/team`).set(teamNo(d.team, meeting));
  return { view: await playView(guestId, guest) };
}
async function playMission(d) {
  const { guestId, guest, meeting, path } = await bingoGuest(d);
  if (meeting.status !== 'bingo') bad('리더가 시작하면 미션을 할 수 있습니다.', 'failed-precondition');
  const cell = cellNo(d.cell), team = Number(meeting.bingo.players?.[guestId]?.team);
  // 같은 조 친구가 먼저 보냈으면 그대로 둡니다.
  await ref(`${path}/cells/${teamNo(team, meeting)}/${cell}`).transaction(
    (now) => (now ? undefined : { state: 'pending', name: guest.name, at: Date.now() }), undefined, false);
  return { view: await playView(guestId, guest) };
}
async function playAnswer(d) {
  const { guestId, guest } = await guestFrom(d.token);
  const meeting = await meetingById(guest.meetingId);
  const room = await liveRoom(meeting);
  if (!room || meeting.status !== 'quiz' || Number(d.index) !== Number(room.currentIndex) || Number(meeting.revealed ?? -1) >= Number(room.currentIndex))
    bad('이 문제의 답 제출이 끝났습니다.', 'failed-precondition');
  await quiz.roomAnswer({ uid: guestId }, { roomId: meeting.quizRoomId, selected: d.selected });
  return { view: await playView(guestId, guest) };
}
async function playNote(d) {
  const { guestId, guest } = await guestFrom(d.token);
  const meeting = await meetingById(guest.meetingId);
  if (meeting.status !== 'share') bad('지금은 나눔을 남길 수 없습니다.', 'failed-precondition');
  const body = text(d.body, 2, 300, '나눔');
  const kind = d.kind === 'prayer' ? 'prayer' : 'reflection';
  const scope = visibility(await read(`youthGroups/${meeting.groupId}`), d.visibility);
  const used = await ref(`youthGuests/${guestId}/notes`).transaction((n) => (Number(n) >= MAX_NOTES ? undefined : (Number(n) || 0) + 1), undefined, false);
  if (!used.committed) bad(`한 모임에서 ${MAX_NOTES}개까지 남길 수 있습니다.`, 'resource-exhausted');
  await ref(`youthNotes/${guest.meetingId}`).push().set({ name: guest.name, kind, body, visibility: scope, createdAt: Date.now() });
  return { help: helpNeeded(body), view: await playView(guestId, { ...guest, notes: used.snapshot.val() }) };
}

/* ---------- 회원 화면 ---------- */
async function groupView(uid, groupId) {
  const { gid, group, me } = await groupFor(uid, groupId);
  const isTeacher = me.role === 'teacher';
  const [prayers, meetingSnap] = await Promise.all([
    ref(`youthPrayers/${gid}`).orderByChild('createdAt').limitToLast(60).get(),
    ref('youthMeetings').orderByChild('groupId').equalTo(gid).limitToLast(30).get()
  ]);
  const prayerList = [], meetings = [], expired=[];
  prayers.forEach((child) => {
    const p = child.val();
    if (p.visibility === 'teachers' && !isTeacher && p.authorUid !== uid) return;
    prayerList.push({ id: child.key, name: p.name, body: p.body, visibility: p.visibility, createdAt: p.createdAt,
      answeredAt: p.answeredAt || 0, answer: p.answer || '', count: Object.keys(obj(p.prayed)).length,
      prayed: Boolean(p.prayed?.[uid]), mine: p.authorUid === uid });
  });
  meetingSnap.forEach((child) => {
    const m = child.val();
    if(m.status!=='closed'&&m.expiresAt<Date.now())expired.push([child.key,m]);
    meetings.push({ id: child.key, type: m.type || 'quiz', title: m.title, passage: m.passage, question: m.question, createdAt: m.createdAt,
      status: m.expiresAt < Date.now() ? 'closed' : m.status, code: m.status === 'closed'||m.expiresAt<Date.now() ? '' : m.code || '' });
  });
  for(const [mid,m] of expired)await closeMeeting(mid,m);
  const recent = meetings.sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
  for (const m of recent) m.notes = await notes(m.id, isTeacher);
  const people = Object.entries(obj(group.members))
    .filter(([, m]) => isTeacher || m.status === 'active')
    .map(([key, m]) => ({ name: m.name, role: m.role, status: m.status, owner: key === group.ownerUid, me: key === uid, ...(isTeacher ? { uid: key } : {}) }));
  return {
    id: gid, name: group.name, dept: group.dept, role: me.role, owner: group.ownerUid === uid,
    inviteCode: isTeacher ? group.inviteCode : '', teacherNotes: teacherNotes(group),
    members: people, meetings: recent, prayers: prayerList.reverse(),
    prayedTotal: prayerList.reduce((sum, p) => sum + p.count, 0)
  };
}
async function memberAction(m, action, d) {
  const uid = m.uid;
  if (action.startsWith('care')) return care.action(uid, action, d);
  switch (action) {
    case 'myGroups': {
      const ids = Object.keys(obj(await read(`youthUserGroups/${uid}`)));
      const groups = await Promise.all(ids.map(async (gid) => {
        const g = await read(`youthGroups/${gid}`), me = g?.members?.[uid];
        return me ? { id: gid, name: g.name, dept: g.dept, role: me.role, status: me.status, members: active(g).length } : null;
      }));
      return { nickname: m.nickname, groups: groups.filter(Boolean) };
    }
    case 'createGroup': {
      const name = text(d.name, 2, 30, '공동체 이름'), display = text(d.displayName, 1, 20, '공동체에서 쓸 이름');
      if (!DEPTS.includes(d.dept)) bad('공동체를 선택해주세요.');
      await quota(uid, 'youthGroup', 3);
      const gid = ref('youthGroups').push().key;
      const inviteCode = await claimCode('youthGroupCodes', 8, gid);
      await ref('/').update({
        [`youthGroups/${gid}`]: { name, dept: d.dept, ownerUid: uid, inviteCode, createdAt: Date.now(),
          members: { [uid]: { name: display, role: 'teacher', status: 'active', joinedAt: Date.now() } } },
        [`youthUserGroups/${uid}/${gid}`]: true
      });
      return { id: gid };
    }
    case 'joinGroup': {
      const code = String(d.code ?? '').trim().toUpperCase(), display = text(d.displayName, 1, 20, '공동체에서 쓸 이름');
      if (!/^[A-Z0-9]{8}$/.test(code)) bad('초대 코드 8자리를 입력해주세요.');
      await quota(uid, 'youthJoin', 20);
      const gid = await read(`youthGroupCodes/${code}`);
      if (!gid) bad('초대 코드를 확인해주세요.', 'not-found');
      const group = await read(`youthGroups/${gid}`);
      if (Object.keys(obj(group.members)).length >= MAX_MEMBERS) bad('공동체 인원이 가득 찼습니다.', 'resource-exhausted');
      await ref(`youthGroups/${gid}/members/${uid}`).transaction(
        (now) => (now ? undefined : { name: display, role: 'student', status: 'pending', joinedAt: Date.now() }), undefined, false);
      await ref(`youthUserGroups/${uid}/${gid}`).set(true);
      return { id: gid };
    }
    case 'group': return groupView(uid, d.groupId);
    case 'setMember': {
      const { gid, group } = await groupFor(uid, d.groupId, true);
      const target = id(d.uid), person = group.members?.[target];
      if (!person) bad('구성원을 찾지 못했습니다.', 'not-found');
      if (target === group.ownerUid) bad('공동체를 만든 리더는 바꿀 수 없습니다.', 'failed-precondition');
      const owner = group.ownerUid === uid;
      if (d.change === 'approve') await ref(`youthGroups/${gid}/members/${target}/status`).set('active');
      else if (d.change === 'teacher' || d.change === 'student') {
        if (!owner) bad('리더 지정은 공동체를 만든 리더만 할 수 있습니다.', 'permission-denied');
        if (person.status !== 'active') bad('먼저 가입을 승인해주세요.', 'failed-precondition');
        await ref(`youthGroups/${gid}/members/${target}/role`).set(d.change);
      } else if (d.change === 'remove') {
        if (person.role === 'teacher' && !owner) bad('리더는 공동체를 만든 리더만 내보낼 수 있습니다.', 'permission-denied');
        const updates = {}; await collectLeave(updates, gid, target); await ref('/').update(updates);
      } else bad('지원하지 않는 변경입니다.');
      return groupView(uid, gid);
    }
    case 'leaveGroup': {
      const gid = id(d.groupId), group = await read(`youthGroups/${gid}`);
      if (!group?.members?.[uid]) bad('이 공동체의 구성원이 아닙니다.', 'permission-denied');
      if (group.ownerUid === uid) bad('공동체를 만든 리더는 나갈 수 없습니다. 공동체를 삭제해주세요.', 'failed-precondition');
      const updates = {}; await collectLeave(updates, gid, uid); await ref('/').update(updates);
      return { ok: true };
    }
    case 'deleteGroup': {
      const { gid, group } = await groupFor(uid, d.groupId, true);
      if (group.ownerUid !== uid) bad('공동체를 만든 리더만 삭제할 수 있습니다.', 'permission-denied');
      if (String(d.confirm ?? '').trim() !== group.name) bad('공동체 이름을 정확히 입력해주세요.');
      const updates = {}; await collectGroup(updates, gid, group); await ref('/').update(updates);
      return { ok: true };
    }
    case 'createMeeting': {
      const { gid, group } = await groupFor(uid, d.groupId, true);
      const title = text(d.title, 2, 40, '모임 제목'), passage = text(d.passage, 2, 60, '말씀'), question = text(d.question, 5, 200, '나눔 질문');
      const isBingo = d.type === 'bingo', game = gameOf(d.type);
      const isBattle = d.type === 'battle', battleCode = isBattle ? String(d.battleCode ?? '').trim() : '';
      const joining = battleCode ? await battle.find(battleCode, gid) : null, contest = isBattle && !joining ? await battle.prepare(uid, d, text) : null;
      const gameState = game ? game.create(d, text) : isBattle ? { battle: joining || ref('youthBattles').push().key } : null;
      let board = null;
      if (isBingo) {
        if (!Array.isArray(d.missions) || d.missions.length !== bingo.SIZE) bad(`미션 ${bingo.SIZE}개를 모두 적어주세요.`);
        const count = Number(d.teams);
        if (!Number.isInteger(count) || count < 2 || count > MAX_TEAMS) bad(`조는 2~${MAX_TEAMS}개까지 만들 수 있습니다.`);
        board = { missions: d.missions.map((v, i) => text(v, 2, 30, `${i + 1}번 미션`)), teams: count };
        if (new Set(board.missions).size !== bingo.SIZE) bad('같은 미션이 두 번 들어 있습니다.');
      }
      await quota(uid, 'youthMeeting', 20);
      const open = await ref('youthMeetings').orderByChild('groupId').equalTo(gid).get();
      const stale = [];
      // 여러 날 이어지는 놀이는 다른 모임과 함께 열어둘 수 있습니다.
      const aside = (type) => Boolean(gameOf(type)?.aside);
      open.forEach((child) => { if (child.val().status !== 'closed' && aside(child.val().type) === aside(d.type)) stale.push([child.key, child.val()]); });
      for (const [mid, meeting] of stale) await closeMeeting(mid, meeting);
      const room = isBingo || game || isBattle ? null : await quiz.roomCreate({ uid, name: m.nickname }, { ...obj(d.quiz), title });
      // 진행하는 리더는 순위에 넣지 않습니다.
      if (room) await ref(`quizV2CompetitionRooms/${room.roomId}/participants/${uid}`).remove();
      const mid = ref('youthMeetings').push().key, now = Date.now(), expiresAt = now + MEETING_MS * (game?.daysOf?.(gameState) || game?.days || 1);
      const code = await claimCode('youthMeetingCodes', 6, { meetingId: mid, expiresAt });
      if (joining) await battle.enter(joining, mid, { name: group.name, gid });
      else if (isBattle) await battle.open(gameState.battle, await claimCode('youthBattleCodes', 6, { id: gameState.battle, expiresAt }), mid, { name: group.name, gid }, contest);
      await ref(`youthMeetings/${mid}`).set({ groupId: gid, hostUid: uid, title, passage, question, status: 'lobby', code,
        ...(room ? { quizRoomId: room.roomId, quizCode: room.code, revealed: -1 } : gameState ? { type: d.type, game: gameState } : { type: 'bingo', bingo: board }), createdAt: now, expiresAt });
      return hostView(uid, mid);
    }
    case 'meeting': return hostView(uid, id(d.meetingId));
    case 'meetingQr': {
      const { meeting } = await meetingForTeacher(uid, d.meetingId);
      if (!meeting.code) bad('이미 끝난 모임입니다.', 'failed-precondition');
      const url = `${PLAY_URL}?code=${meeting.code}`;
      return { url, image: await QRCode.toDataURL(url, { width: 480, margin: 2, errorCorrectionLevel: 'M' }) };
    }
    case 'advance': return advance(uid, d);
    case 'bingoMark': return bingoMark(uid, d);
    case 'gameHost': return gameHost(uid, d);
    case 'gameRejoin': return gameRejoin(uid, d);
    case 'gameSheet': return gameSheet(uid, d);
    case 'deleteNote': {
      await meetingForTeacher(uid, d.meetingId);
      await ref(`youthNotes/${id(d.meetingId)}/${id(d.noteId)}`).remove();
      return { ok: true };
    }
    case 'addPrayer': {
      const { gid, group, me } = await groupFor(uid, d.groupId);
      const body = text(d.body, 2, 500, '기도제목'), scope = visibility(group, d.visibility);
      await quota(uid, 'youthPrayer', 10);
      await ref(`youthPrayers/${gid}`).push().set({ body, name: me.name, authorUid: uid, visibility: scope, createdAt: Date.now() });
      return { help: helpNeeded(body), group: await groupView(uid, gid) };
    }
    case 'pray': case 'answerPrayer': case 'deletePrayer': {
      const { gid, me } = await groupFor(uid, d.groupId);
      const path = `youthPrayers/${gid}/${id(d.prayerId)}`, prayer = await read(path);
      const teacher = me.role === 'teacher', mine = prayer?.authorUid === uid;
      if (!prayer || (prayer.visibility === 'teachers' && !teacher && !mine)) bad('기도제목을 찾지 못했습니다.', 'not-found');
      if (action === 'pray') await ref(`${path}/prayed/${uid}`).set(true);
      else if (action === 'answerPrayer') {
        if (!mine) bad('작성한 사람만 응답을 남길 수 있습니다.', 'permission-denied');
        await ref(path).update({ answeredAt: Date.now(), answer: text(d.body, 2, 300, '응답') });
      } else {
        if (!mine && !teacher) bad('삭제할 권한이 없습니다.', 'permission-denied');
        await ref(path).remove();
      }
      return groupView(uid, gid);
    }
    default: return bad('지원하지 않는 요청입니다.');
  }
}
async function handle(request) {
  const d = obj(request.data), action = String(d.action ?? '');
  switch (action) {
    case 'readGet': case 'readMark': return care.guest(action, d);
    case 'playJoin': return playJoin(d);
    case 'playGet': { const { guestId, guest } = await guestFrom(d.token); return { view: await playView(guestId, guest) }; }
    case 'playAnswer': return playAnswer(d);
    case 'playNote': return playNote(d);
    case 'playTeam': return playTeam(d);
    case 'playGame': return playGame(d);
    case 'playMission': return playMission(d);
    default: return memberAction(await member(request), action, d);
  }
}

exports.youthGroup = onCall({ cors: true, timeoutSeconds: 45, memory: '256MiB' }, handle);
exports.collectYouthDeletes = collectYouthDeletes;
exports._testing = { handle, helpNeeded };
