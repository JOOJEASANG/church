'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');
const { createHash, randomUUID } = require('node:crypto');
const { dailyFor } = require('./daily-share');

// 누구나 읽는 게시판. 여기 없는 종류는 모두 회원 전용으로 다룹니다.
const OPEN_KINDS = new Set(['자유', '찬양', '자료']);
const KINDS = new Set([...OPEN_KINDS, '기도', '감사', '도움', '질문']);
const REASONS = new Set(['스팸·광고', '부적절한 표현', '개인정보 노출', '기타']);
const LISTS = new Set(['list', 'search', 'popular']);
const MODERATION_QUEUE_LIMIT = 80;
const MODERATION_RECENT_LIMIT = 60;
const FOREVER = 253370764800000; // 기한 없는 정지
const SUSPEND_DAYS = new Set([1, 7, 30, 0]);
const PER_DAY = { create: 5, comment: 25, report: 15 };
function trim(v, n) { return String(v ?? '').trim().slice(0, n); }
function bad(message, code = 'invalid-argument') { throw new HttpsError(code, message); }
function obj(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
function validId(v) { const s = trim(v, 100); if (!/^[-A-Za-z0-9_]{4,100}$/.test(s)) bad('유효하지 않은 게시물입니다.'); return s; }
function personalContact(v) {
  return /(?:^|\D)0\d{1,2}[- .]?\d{3,4}[- .]?\d{4}(?:\D|$)/.test(v)
    || /[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(v);
}
function dateKey(now=Date.now()) { return new Date(now + 9*60*60*1000).toISOString().slice(0,10); }
function nickFallback(uid) { return '이웃-' + uid.slice(-5); }
async function member(request, initialize = false) {
  const uid = request.auth?.uid;
  if (!uid) bad('로그인 후 이용할 수 있습니다.', 'unauthenticated');
  const db = getDatabase();
  const [profile, admin, helper, suspended] = await Promise.all(
    ['users/', 'admins/', 'communityModerators/', 'communitySuspended/'].map(path => db.ref(path + uid).get()));
  const isModerator = admin.exists() || helper.exists();
  let exists = profile.exists();
  if (initialize && !exists && !admin.exists()) {
    if (request.data?.agreed !== true) bad('이용 안내와 개인정보 처리 내용을 확인하고 동의해주세요.', 'failed-precondition');
    const account = await getAuth().getUser(uid);
    const name = trim(account.displayName || '성도', 80) || '성도';
    const initial = {
      email: account.email || '', displayName: name, phone: '',
      role: '성도', memberType: 'member', status: 'pending',
      provider: 'community', createdAt: Date.now(), agreedTosAt: Date.now(), agreedPrivacyAt: Date.now()
    };
    await db.ref('users/' + uid).transaction(current => current || initial, undefined, false);
    exists = true;
  }
  if (!exists && !admin.exists()) bad('회원 프로필을 먼저 등록해주세요.', 'failed-precondition');
  if (!admin.exists() && profile.child('status').val() === 'suspended') bad('이용이 정지된 계정입니다.', 'permission-denied');
  const until = Number(suspended.child('until').val()) || 0;
  if (!isModerator && until > Date.now()) bad((until >= FOREVER ? '이용이 정지된 계정입니다.'
    : new Date(until + 9*3600000).toISOString().slice(0, 16).replace('T', ' ') + '까지 이용이 정지된 계정입니다.') + ' 사유: ' + trim(suspended.child('reason').val(), 40), 'permission-denied');
  const nicknameSnap = await db.ref('communityProfiles/' + uid).get();
  let nickname = trim(nicknameSnap.child('nickname').val(), 24);
  if (!nickname) {
    nickname = nickFallback(uid);
    if (initialize) await db.ref('communityProfiles/' + uid).update({nickname, updatedAt:Date.now()});
  }
  return { uid, nickname, isModerator, isSuper: admin.child('role').val() === 'super', status: profile.child('status').val() || 'pending' };
}
async function quota(uid, action, limit = PER_DAY[action]) {
  const now=Date.now(), day=dateKey(now);
  const q = await getDatabase().ref('communityQuota/' + uid + '/' + day + '/' + action)
    .transaction(current => Number(current || 0) >= limit ? undefined : Number(current || 0) + 1, undefined, false);
  if (!q.committed) bad('오늘의 이용 횟수를 초과했습니다. 내일 다시 이용해주세요.', 'resource-exhausted');
}
function postView(id, p, uid, moderator = false) {
  return {id, kind:p.kind, open:OPEN_KINDS.has(p.kind), title:p.title, body:p.body, nickname:p.nickname || '이웃',
    createdAt:Number(p.createdAt)||0, updatedAt:Number(p.updatedAt)||0,
    mine:p.authorUid === uid, reactions:Number(p.reactions)||0, comments:Number(p.comments)||0,
    reported:Boolean(p.hidden) && (p.authorUid===uid || moderator) };
}
const PAGE = 20, SCAN = 80, SEARCH_SCAN = 500, POPULAR_DAYS = 14, POPULAR_LIMIT = 5;
function cursorOf([id, p], field) { return Number(p[field]) + ':' + id; }
function readCursor(v) {
  if (v === undefined || v === null || v === '') return null;
  const m = /^(\d{1,16}):([-A-Za-z0-9_]{4,100})$/.exec(String(v));
  if (!m) bad('목록 위치가 올바르지 않습니다.');
  return [Number(m[1]), m[2]];
}
// 최신 글부터 한 쪽씩 읽습니다. 비회원은 openAt이 있는 공개 글만 훑으므로 회원 글이 섞이지 않습니다.
async function feed({guest, kind, before, see, uid, moderator}) {
  const field = guest ? 'openAt' : 'createdAt', rows = [];
  let cursor = readCursor(before), more = true;
  for (let round = 0; round < 5 && more && rows.length <= PAGE; round++) {
    let q = getDatabase().ref('communityPosts').orderByChild(field);
    q = cursor ? q.startAt(1).endBefore(cursor[0], cursor[1]) : q.startAt(1);
    const batch = [];
    (await q.limitToLast(SCAN).get()).forEach(c => { batch.push([c.key, c.val()]); });
    batch.reverse();
    more = batch.length === SCAN;
    if (batch.length) { const [id, p] = batch[batch.length - 1]; cursor = [Number(p[field]), id]; }
    rows.push(...batch.filter(([, p]) => (!kind || p.kind === kind) && see(p)));
  }
  const page = rows.slice(0, PAGE);
  const next = rows.length > PAGE ? cursorOf(page[PAGE - 1], field) : more && cursor ? cursor.join(':') : null;
  return {items:page.map(([id, p]) => postView(id, p, uid, moderator)), next};
}
// 검색과 인기글은 최근 글을 잠시 기억해두고 고릅니다. 숨김·삭제가 바로 반영되도록 보여줄 글은 다시 읽습니다.
const memory = new Map();
async function remember(key, ms, load) {
  const hit = memory.get(key);
  if (hit && hit.until > Date.now()) return hit.value;
  const value = load();
  memory.set(key, {value, until:Date.now() + ms});
  value.catch(() => memory.delete(key));
  return value;
}
async function recent(guest, limit, since = 1) {
  const rows = [];
  (await getDatabase().ref('communityPosts').orderByChild(guest ? 'openAt' : 'createdAt').startAt(since).limitToLast(limit).get())
    .forEach(c => { rows.push([c.key, c.val()]); });
  return rows.reverse();
}
async function fresh(rows, see, uid, moderator) {
  const snaps = await Promise.all(rows.map(([id]) => getDatabase().ref('communityPosts/' + id).get()));
  return snaps.filter(x => x.exists() && see(x.val())).map(x => postView(x.key, x.val(), uid, moderator));
}
async function search(d, {guest, see, uid, moderator}) {
  const words = trim(d.q, 40).toLocaleLowerCase('ko-KR').split(/\s+/).filter(Boolean);
  if (words.join('').length < 2) bad('검색어를 두 글자 이상 입력해주세요.');
  const rows = await remember('search' + guest, 120000, () => recent(guest, SEARCH_SCAN));
  const found = rows.filter(([, p]) => { const text = [p.title, p.body, p.nickname].join(' ').toLocaleLowerCase('ko-KR'); return words.every(w => text.includes(w)); });
  return {items:await fresh(found.slice(0, 30), see, uid, moderator), next:null};
}
async function popular({guest, see, uid, moderator}) {
  const rows = await remember('popular' + guest, 300000, async () => {
    const score = p => (Number(p.reactions) || 0) * 2 + (Number(p.comments) || 0);
    return (await recent(guest, 300, Date.now() - POPULAR_DAYS * 86400000)).filter(([, p]) => !p.hidden && score(p) >= 3)
      .sort((a, b) => score(b[1]) - score(a[1])).slice(0, POPULAR_LIMIT + 5);
  });
  return {items:(await fresh(rows, p => !p.hidden && see(p), uid, moderator)).slice(0, POPULAR_LIMIT)};
}
function listing(action, d, who) {
  if (d.kind && !KINDS.has(d.kind)) bad('게시판을 다시 선택해주세요.');
  if (action === 'popular') return popular(who);
  return action === 'search' ? search(d, who) : feed({...who, kind:d.kind, before:d.before});
}
// 차단한 사람의 글과 댓글은 나에게만 보이지 않습니다.
async function blockedBy(uid) {
  const out = new Set();
  (await getDatabase().ref('communityBlocks/' + uid).get()).forEach(c => { out.add(c.child('authorUid').val()); });
  return out;
}
// 신고·숨김·정지·차단이 가리키는 글이나 댓글을 찾습니다.
async function target(d, m) {
  const id = validId(d.id), post = await readPost(id, m);
  if (!d.commentId) notDaily(post);
  if (!d.commentId) return {key:id, path:'communityPosts/' + id, value:post, card:{title:trim(post.title,70), kind:trim(post.kind,12), nickname:trim(post.nickname||'이웃',24), excerpt:trim(post.body,200)}};
  const key = validId(d.commentId), path = 'communityComments/' + id + '/' + key, value = (await getDatabase().ref(path).get()).val();
  if (!value) bad('삭제된 댓글입니다.', 'not-found');
  return {key, path, value, card:{title:trim(post.title,70), kind:'댓글', postId:id, nickname:trim(value.nickname||'이웃',24), excerpt:trim(value.body,200)}};
}
function reviewPaths(key) { return Object.fromEntries(['communityReports/', 'communityReportCounts/', 'communityModerationQueue/'].map(p => [p + key, null])); }
// 오늘의 나눔: 하루에 글 하나가 있는 것처럼 다루고, 한 줄 나눔은 댓글로 저장해 신고·차단·숨김을 함께 씁니다.
const DAILY_DAYS = 7, DAILY_LIMIT = 100;
const dailyDate = id => /^daily-(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
function dailyPost(date) { const v = dailyFor(date); return {daily:true, hidden:false, kind:'나눔', title:'오늘의 나눔 ' + date, body:v.text + ' (' + v.ref + ')\n\n' + v.question, nickname:'크리스천 커뮤니티', createdAt:Date.parse(date + 'T00:00:00+09:00')}; }
function notDaily(p) { if (p.daily) bad('오늘의 나눔에서는 할 수 없는 일입니다.'); }
async function daily(d, {uid, moderator, blocked}) {
  const today = dateKey(), date = trim(d.date, 10) || today;
  if (!Array.from({length:DAILY_DAYS}, (_, i) => dateKey(Date.now() - i * 86400000)).includes(date)) bad('지난 7일의 나눔만 볼 수 있습니다.');
  const id = 'daily-' + date;
  const [rows, amens] = await Promise.all([commentRows(id, uid, moderator, blocked, DAILY_LIMIT), getDatabase().ref('communityAmens/' + id).get()]);
  return {id, today, ...dailyFor(date), items:rows.reverse().map(r => ({...r, amens:amens.child(r.id).numChildren(), amened:Boolean(uid) && amens.child(r.id + '/' + uid).exists()}))};
}
async function commentRows(id, uid, moderator = false, blocked = new Set(), limit = 35) {
  const snap = await getDatabase().ref('communityComments/' + id).orderByChild('createdAt').limitToLast(limit).get();
  const rows = [];
  snap.forEach(c => { const v = c.val() || {}, mine = Boolean(uid) && v.authorUid === uid;
    if (blocked.has(v.authorUid) || (v.hidden && !mine && !moderator)) return;
    rows.push({hidden:v.hidden === true, id:c.key, body:v.body, nickname:v.nickname || '이웃', createdAt:v.createdAt || 0, mine}); });
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}
// 로그인하지 않은 방문자는 공개 게시판의 숨기지 않은 글만 읽을 수 있습니다.
async function guest(action, d) {
  if (action === 'daily') return daily(d, {uid:null, moderator:false});
  if (LISTS.has(action)) return listing(action, d, {guest:true, uid:null, moderator:false, see:p => !p.hidden && OPEN_KINDS.has(p.kind)});
  const id = validId(d.id), p = (await getDatabase().ref('communityPosts/' + id).get()).val();
  if (!p || p.hidden || !OPEN_KINDS.has(p.kind)) bad('삭제되었거나 회원만 볼 수 있는 글입니다. 로그인 후 확인해주세요.', 'unauthenticated');
  return action === 'post' ? {item:postView(id, p, null)} : {items:await commentRows(id, null)};
}
async function readPost(id, m) {
  if (dailyDate(id)) return dailyPost(dailyDate(id));
  const snap = await getDatabase().ref('communityPosts/' + id).get();
  if(!snap.exists()) bad('삭제되었거나 없는 게시물입니다.', 'not-found');
  const p=snap.val();
  if(p.hidden && !(m.isModerator || p.authorUid===m.uid)) bad('현재 검토 중인 게시물입니다.', 'permission-denied');
  return p;
}
const MUTATIONS = new Set(['react','comment','delete','deleteComment','report','moderate','dailyWrite','amen']);
async function lockPost(db, id) {
  const ref = db.ref('communityLocks/'+validId(id)), token = randomUUID();
  for (let attempt=0; attempt<10; attempt++) {
    const now=Date.now(), result=await ref.transaction(current =>
      current && current.until>now ? undefined : {token,until:now+60000},undefined,false);
    if (result.committed) return async()=>{
      // RTDB 트랜잭션의 초기 캐시가 null일 수 있습니다. null을 반환하면 서버 값으로 재시도되어
      // 자신의 잠금만 해제하며, 다른 작업이 가진 잠금은 지우지 않습니다.
      await ref.transaction(current=>current===null||current?.token===token?null:undefined,undefined,false);};
    await new Promise(resolve=>setTimeout(resolve,150+attempt*35));
  }
  bad('다른 처리 작업이 진행 중입니다. 잠시 후 다시 시도해주세요.','aborted');
}
async function siteNotice(db) {
  const v=(await db.ref('communitySiteNotice').get()).val();
  return v?.active ? {title:trim(v.title,80),body:trim(v.body,500),at:Number(v.at)||0} : null;
}
async function home(db, who, uid) {
  const [list, popularItems, notice] = await Promise.all([listing('list',{},who),popular(who),siteNotice(db)]);
  const notices=[];
  if(uid) (await db.ref('communityNotices/'+uid).orderByChild('at').limitToLast(30).get()).forEach(c=>{
    const v=c.val(); notices.push({id:c.key,title:trim(v.title,70),count:Number(v.count)||1,at:Number(v.at)||0,read:v.read===true});
  });
  return {items:list.items,popular:popularItems.items,notice,notices:{items:notices.reverse(),unread:notices.filter(x=>!x.read).length}};
}
async function callable(request) {
  const d=obj(request.data), action=trim(d.action,32), db=getDatabase();
  if(!request.auth?.uid && action==='home') return home(db,{guest:true,uid:null,moderator:false,see:p=>!p.hidden&&OPEN_KINDS.has(p.kind)},null);
  if(!request.auth?.uid && (LISTS.has(action) || ['post','comments','daily'].includes(action))) return guest(action, d);
  const m=await member(request, action==='profile');
  const unlock=MUTATIONS.has(action)?await lockPost(db,action==='dailyWrite'?'daily-'+dateKey():d.id):null;
  try { switch(action) {
    case 'home': {
      const blocked=await blockedBy(m.uid);
      return home(db,{guest:false,uid:m.uid,moderator:m.isModerator,see:p=>!blocked.has(p.authorUid)&&(!p.hidden||m.isModerator||p.authorUid===m.uid)},m.uid);
    }
    case 'adminMembers': {
      if(!m.isSuper)bad('최고관리자만 회원을 검색할 수 있습니다.','permission-denied');
      const q=trim(d.q,20); if(q.length<2)bad('닉네임을 두 글자 이상 입력해주세요.');
      const snap=await db.ref('communityProfiles').orderByChild('nickname').startAt(q).endAt(q+'\uf8ff').limitToFirst(40).get(), rows=[];
      snap.forEach(c=>rows.push({id:c.key,nickname:trim(c.child('nickname').val(),24)}));
      const items=await Promise.all(rows.map(async r=>{
        const [profile,hold,admin,moderator]=await Promise.all(['users/','communitySuspended/','admins/','communityModerators/'].map(path=>db.ref(path+r.id).get()));
        return profile.exists()?{...r,staff:admin.exists()||moderator.exists(),held:profile.child('status').val()==='suspended'||Number(hold.child('until').val())>Date.now(),until:Number(hold.child('until').val())||0}:null;
      }));
      return {items:items.filter(Boolean)};
    }
    case 'adminMemberHold': {
      if(!m.isSuper)bad('최고관리자만 사용할 수 있습니다.','permission-denied');
      const uid=validId(d.id),days=Number(d.days),reason=trim(d.reason,40);
      if(!SUSPEND_DAYS.has(days)||d.days==null||d.days===''||!REASONS.has(reason))bad('정지 기간과 사유를 확인해주세요.');
      const [profile,admin,helper,nick]=await Promise.all(['users/','admins/','communityModerators/','communityProfiles/'].map(path=>db.ref(path+uid).get()));
      if(!profile.exists()||admin.exists()||helper.exists())bad('정지할 수 없는 계정입니다.','failed-precondition');
      await db.ref('communitySuspended/'+uid).set({until:days?Date.now()+days*86400000:FOREVER,reason,nickname:trim(nick.child('nickname').val(),24),at:Date.now()});
      await db.ref('communityModerationLog').push().set({targetUid:uid,actorUid:m.uid,action:'suspend',days,createdAt:Date.now()});
      return {ok:true};
    }
    case 'adminNotice': {
      if(!m.isSuper)bad('최고관리자만 공지를 변경할 수 있습니다.','permission-denied');
      if(typeof d.active!=='boolean')bad('공지 공개 상태를 확인해주세요.');
      const title=trim(d.title,80),body=trim(d.body,500);
      if(d.active&&(!title||!body))bad('제목과 내용을 입력해주세요.');
      await db.ref('communitySiteNotice').set({active:d.active,title,body,at:Date.now()});
      await db.ref('communityModerationLog').push().set({actorUid:m.uid,action:'notice',createdAt:Date.now()});
      return {ok:true};
    }
    case 'profile': return {nickname:m.nickname, moderator:m.isModerator, status:m.status};
    case 'block': {
      const {value,card}=await target(d,m), ref=db.ref('communityBlocks/'+m.uid), snap=await ref.get();
      if(value.authorUid===m.uid)bad('나를 차단할 수는 없습니다.');
      if(snap.numChildren()>=200)bad('차단은 200명까지 할 수 있습니다.','resource-exhausted');
      let known=false;snap.forEach(c=>{if(c.child('authorUid').val()===value.authorUid)known=true;});
      if(!known)await ref.push({authorUid:value.authorUid,nickname:card.nickname,createdAt:Date.now()});
      return {ok:true};
    }
    case 'blocks': {
      const items=[];
      (await db.ref('communityBlocks/'+m.uid).get()).forEach(c=>{items.push({id:c.key,nickname:trim(c.child('nickname').val()||'이웃',24),createdAt:Number(c.child('createdAt').val())||0});});
      return {items:items.reverse()};
    }
    case 'unblock': {
      await db.ref('communityBlocks/'+m.uid+'/'+validId(d.id)).remove();
      return {ok:true};
    }
    case 'setNickname': {
      const nickname=trim(d.nickname,24);
      if(nickname.length<2 || nickname.length>20 || !/^[\p{L}\p{N}\s_-]+$/u.test(nickname))
        bad('닉네임은 한글·영문·숫자 2~20자로 입력해주세요.');
      if(/관리자|운영자|공식/.test(nickname) && !m.isModerator) bad('공식 운영진으로 혼동되는 이름은 사용할 수 없습니다.');
      await db.ref('communityProfiles/'+m.uid).set({nickname,updatedAt:Date.now()});
      return {nickname};
    }
    case 'list': case 'search': case 'popular': {
      const blocked=await blockedBy(m.uid);
      return listing(action, d, {guest:false, uid:m.uid, moderator:m.isModerator, see:p=>!blocked.has(p.authorUid) && (!p.hidden || m.isModerator || p.authorUid===m.uid)});
    }
    case 'daily': return daily(d, {uid:m.uid, moderator:m.isModerator, blocked:await blockedBy(m.uid)});
    case 'dailyWrite': {
      const body=trim(d.body,101), id='daily-'+dateKey();
      if(body.length<2||body.length>100)bad('한 줄 나눔은 2~100자로 적어주세요.');
      if(personalContact(body))bad('연락처나 이메일은 적지 말아주세요.');
      if(d.date!==dateKey())bad('날짜가 바뀌었습니다. 새 질문에 답해주세요.','failed-precondition');
      // 하루 한 번만 남기도록 사람과 날짜로 자리를 정합니다. 주소에서 누구인지는 알 수 없습니다.
      const ref=db.ref('communityComments/'+id+'/d'+createHash('sha256').update(id+m.uid).digest('hex').slice(0,24));
      if((await ref.get()).exists())bad('오늘은 이미 나누었어요. 고치려면 지우고 다시 적어주세요.','already-exists');
      await quota(m.uid,'comment');
      const saved=await ref.transaction(v=>v?undefined:{body,authorUid:m.uid,nickname:m.nickname,createdAt:Date.now()},undefined,false);
      if(!saved.committed)bad('오늘은 이미 나누었어요. 고치려면 지우고 다시 적어주세요.','already-exists');
      return {ok:true};
    }
    case 'amen': {
      const id=validId(d.id), key=validId(d.commentId);
      if(!dailyDate(id))bad('오늘의 나눔에서만 할 수 있습니다.');
      const v=(await db.ref('communityComments/'+id+'/'+key).get()).val();
      if(!v||v.hidden)bad('삭제되었거나 검토 중인 나눔입니다.','not-found');
      if(v.authorUid===m.uid)bad('다른 분의 나눔에 아멘해주세요.');
      const ref=db.ref('communityAmens/'+id+'/'+key+'/'+m.uid);
      if(d.on===false)await ref.remove();else await ref.set(true);
      return {ok:true};
    }
    case 'notices': {
      const snap=await db.ref('communityNotices/'+m.uid).orderByChild('at').limitToLast(30).get();
      const items=[];
      snap.forEach(c=>{const v=c.val();items.push({id:c.key,title:trim(v.title,70),count:Number(v.count)||1,at:Number(v.at)||0,read:v.read===true});});
      items.reverse();
      return {items,unread:items.filter(x=>!x.read).length};
    }
    case 'readNotice': {
      const ref=db.ref('communityNotices/'+m.uid+'/'+validId(d.id));
      await ref.transaction(v=>v===null?null:{...v,read:true,count:0},undefined,false);
      return {ok:true};
    }
    case 'post': {
      const id=validId(d.id);
      const p=await readPost(id,m);
      if(!m.isModerator&&(await blockedBy(m.uid)).has(p.authorUid))bad('차단한 회원의 게시물입니다.','permission-denied');
      return {item:postView(id,p,m.uid,m.isModerator)};
    }
    case 'create': {
      const kind=trim(d.kind,12), title=trim(d.title,100), body=trim(d.body,1600);
      if(!KINDS.has(kind))bad('게시물 종류를 선택해주세요.');
      if(title.length<2 || trim(d.title,100).length>70 || body.length<10)bad('제목 2~70자와 내용 10자 이상을 입력해주세요.');
      if(String(d.body||'').length>1600)bad('내용은 1,600자 이하여야 합니다.');
      if(personalContact(title+' '+body))bad('전화번호나 이메일은 공개 게시물에 작성하지 말아주세요.');
      await quota(m.uid,'create');
      const ref=db.ref('communityPosts').push(), now=Date.now();
      await ref.set({kind,title,body,nickname:m.nickname,authorUid:m.uid,createdAt:now,updatedAt:now,reactions:0,comments:0,hidden:false,
        ...(OPEN_KINDS.has(kind)?{openAt:now}:{})});
      return {id:ref.key};
    }
    case 'delete': {
      const id=validId(d.id), p=await readPost(id,m);notDaily(p);
      if(p.authorUid!==m.uid&&!m.isModerator)bad('본인 게시물만 삭제할 수 있습니다.','permission-denied');
      const commentKeys=Object.keys((await db.ref('communityComments/'+id).get()).val()||{});
      await db.ref().update({
        ...Object.assign({},...commentKeys.map(reviewPaths)),
        ['communityPosts/'+id]:null,
        ['communityComments/'+id]:null,
        ['communityReactions/'+id]:null,
        ['communityReports/'+id]:null,
        ['communityReportCounts/'+id]:null,
        ['communityModerationQueue/'+id]:null,
        ['communityNotices/'+p.authorUid+'/'+id]:null
      });
      return {ok:true};
    }
    case 'react': {
      const id=validId(d.id), p=await readPost(id,m);notDaily(p);
      if(p.hidden)bad('검토 중인 게시물입니다.','failed-precondition');
      const reaction=await db.ref('communityReactions/'+id+'/'+m.uid).transaction(current=>current?undefined:true,undefined,false);
      if(reaction.committed)await db.ref('communityPosts/'+id+'/reactions').transaction(n=>(Number(n)||0)+1);
      return {added:reaction.committed};
    }
    case 'comments': {
      const id=validId(d.id);
      const p=await readPost(id,m), blocked=await blockedBy(m.uid);
      if(!m.isModerator&&blocked.has(p.authorUid))bad('차단한 회원의 게시물입니다.','permission-denied');
      return {items:await commentRows(id,m.uid,m.isModerator,blocked)};
    }
    case 'comment': {
      const id=validId(d.id), p=await readPost(id,m), body=trim(d.body,400);notDaily(p);
      if(p.hidden)bad('검토 중인 게시물입니다.','failed-precondition');
      if(body.length<2 || String(d.body||'').length>400)bad('댓글은 2~400자로 입력해주세요.');
      if(personalContact(body))bad('연락처나 이메일을 공개 댓글에 작성하지 말아주세요.');
      await quota(m.uid,'comment');
      const ref=db.ref('communityComments/'+id).push();
      await ref.set({body,authorUid:m.uid,nickname:m.nickname,createdAt:Date.now()});
      await db.ref('communityPosts/'+id+'/comments').transaction(n=>(Number(n)||0)+1);
      // 글마다 알림 하나를 두고 읽지 않은 댓글 수만 늘립니다. 누가 썼는지는 저장하지 않습니다.
      if(p.authorUid!==m.uid&&!(await blockedBy(p.authorUid)).has(m.uid))await db.ref('communityNotices/'+p.authorUid+'/'+id)
        .transaction(v=>({title:trim(p.title,70),count:(v&&!v.read?Number(v.count)||0:0)+1,at:Date.now(),read:false}),undefined,false);
      return {id:ref.key};
    }
    case 'deleteComment': {
      const id=validId(d.id), commentId=validId(d.commentId);
      const p=await readPost(id,m), snap=await db.ref('communityComments/'+id+'/'+commentId).get();
      if(!snap.exists())bad('삭제된 댓글입니다.','not-found');
      if(snap.child('authorUid').val()!==m.uid&&!m.isModerator&&p.authorUid!==m.uid)bad('댓글을 삭제할 권한이 없습니다.','permission-denied');
      await db.ref().update({['communityComments/'+id+'/'+commentId]:null,['communityAmens/'+id+'/'+commentId]:null,...reviewPaths(commentId)});
      if(!p.daily)await db.ref('communityPosts/'+id+'/comments').transaction(n=>Math.max(0,(Number(n)||0)-1));
      return {ok:true};
    }
    case 'report': {
      const reason=trim(d.reason,40);
      if(!REASONS.has(reason))bad('신고 사유를 선택해주세요.');
      const {key:id,path,value:p,card}=await target(d,m);
      if(p.authorUid===m.uid)bad('내가 쓴 글이나 댓글은 신고할 수 없습니다.');
      await quota(m.uid,'report');
      const marker=await db.ref('communityReports/'+id+'/'+m.uid).transaction(current=>current?undefined:{reason,createdAt:Date.now()},undefined,false);
      if(marker.committed){
        const cnt=await db.ref('communityReportCounts/'+id).transaction(n=>(Number(n)||0)+1);
        const count=Number(cnt.snapshot.val())||0;
        const review=await db.ref('communityModerationQueue/'+id).transaction(current=>{
          const previous=obj(current), baseline=Math.max(0,Number(previous.reviewedAtCount)||0);
          const autoHide=count-baseline>=3;
          return {
            ...card, reportCount:count, lastReason:reason,
            hidden:Boolean(p.hidden)||Boolean(previous.hidden)||autoHide,
            status:'pending', updatedAt:Date.now(), reviewedAtCount:baseline
          };
        },undefined,false);
        if(review.snapshot.child('hidden').val()===true)
          await db.ref(path+'/hidden').set(true);
      }
      return {ok:true,reported:marker.committed};
    }
    case 'adminOverview': {
      if(!m.isModerator)bad('관리자만 사용할 수 있습니다.','permission-denied');
      const [queueSnap,recentSnap]=await Promise.all([
        db.ref('communityModerationQueue').orderByChild('updatedAt').limitToLast(MODERATION_QUEUE_LIMIT).get(),
        db.ref('communityPosts').orderByChild('createdAt').limitToLast(MODERATION_RECENT_LIMIT).get()
      ]);
      const queue=[],recent=[];
      queueSnap.forEach(child=>{
        const v=obj(child.val());
        queue.push({
          id:child.key, title:trim(v.title,70),kind:trim(v.kind,12),
          nickname:trim(v.nickname,24), excerpt:trim(v.excerpt,200), postId:v.postId||null,
          reports:Math.max(0,Number(v.reportCount)||0), reason:trim(v.lastReason,40),
          hidden:v.hidden===true,status:v.status==='resolved'?'resolved':'pending',
          updatedAt:Number(v.updatedAt)||0
        });
      });
      recentSnap.forEach(child=>{
        const v=obj(child.val());
        if(!v.title) return;
        recent.push({
          id:child.key,title:trim(v.title,70),kind:trim(v.kind,12),
          nickname:trim(v.nickname,24),excerpt:trim(v.body,200),
          hidden:v.hidden===true,createdAt:Number(v.createdAt)||0
        });
      });
      queue.sort((a,b)=>b.updatedAt-a.updatedAt);
      recent.sort((a,b)=>b.createdAt-a.createdAt);
      const suspended=[],now=Date.now();
      (await db.ref('communitySuspended').get()).forEach(c=>{const v=c.val();if(Number(v.until)>now)suspended.push({id:c.key,nickname:trim(v.nickname,24),reason:trim(v.reason,40),until:Number(v.until)>=FOREVER?0:Number(v.until),at:Number(v.at)||0});});
      suspended.sort((a,b)=>b.at-a.at);
      const moderators=[];
      if(m.isSuper)(await db.ref('communityModerators').get()).forEach(c=>{moderators.push({id:c.key,name:trim(c.child('name').val(),80),email:trim(c.child('email').val(),254)});});
      const noticeSnap=m.isSuper?(await db.ref('communitySiteNotice').get()).val():null;
      return {queue,recent,suspended,canManage:m.isSuper,moderators,notice:noticeSnap?{active:noticeSnap.active===true,title:trim(noticeSnap.title,80),body:trim(noticeSnap.body,500)}:null,limits:{queue:MODERATION_QUEUE_LIMIT,recent:MODERATION_RECENT_LIMIT}};
    }
    case 'moderate': {
      if(!m.isModerator)bad('관리자만 사용할 수 있습니다.','permission-denied');
      if(typeof d.hidden!=='boolean')bad('게시물 처리 상태가 올바르지 않습니다.');
      const {key:id,path,card}=await target(d,m), hidden=d.hidden;
      const [countSnap,queueSnap]=await Promise.all([
        db.ref('communityReportCounts/'+id).get(),
        db.ref('communityModerationQueue/'+id).get()
      ]);
      const count=Math.max(0,Number(countSnap.val())||0), prev=obj(queueSnap.val());
      await db.ref().update({
        [path+'/hidden']:hidden,
        ['communityModerationQueue/'+id]:{
          ...card,reportCount:count,
          lastReason:trim(prev.lastReason,40),hidden,
          status:hidden?'pending':'resolved',updatedAt:Date.now(),
          reviewedAtCount:hidden?Math.max(0,Number(prev.reviewedAtCount)||0):count
        }
      });
      await db.ref('communityModerationLog').push().set({
        postId:id,actorUid:m.uid,action:hidden?'hide':'restore',createdAt:Date.now()
      });
      return {ok:true};
    }
    case 'suspend': {
      if(!m.isModerator)bad('운영자만 사용할 수 있습니다.','permission-denied');
      const days=Number(d.days),reason=trim(d.reason,40);
      if(!SUSPEND_DAYS.has(days)||d.days===''||d.days==null)bad('정지 기간을 선택해주세요.');
      if(!REASONS.has(reason))bad('정지 사유를 선택해주세요.');
      const {value,card}=await target(d,m),uid=value.authorUid;
      const staff=await Promise.all(['admins/','communityModerators/'].map(p=>db.ref(p+uid).get()));
      if(staff.some(x=>x.exists()))bad('운영자 계정은 정지할 수 없습니다.','failed-precondition');
      await db.ref('communitySuspended/'+uid).set({until:days?Date.now()+days*86400000:FOREVER,reason,nickname:card.nickname,at:Date.now()});
      await db.ref('communityModerationLog').push().set({targetUid:uid,actorUid:m.uid,action:'suspend',days,createdAt:Date.now()});
      return {ok:true};
    }
    case 'unsuspend': {
      if(!m.isModerator)bad('운영자만 사용할 수 있습니다.','permission-denied');
      const uid=validId(d.id);
      await db.ref('communitySuspended/'+uid).remove();
      await db.ref('communityModerationLog').push().set({targetUid:uid,actorUid:m.uid,action:'unsuspend',createdAt:Date.now()});
      return {ok:true};
    }
    // 커뮤니티 운영자는 게시판만 관리합니다. 이전 교회 회원 자료를 볼 수 있는 admins와 분리합니다.
    case 'addModerator': {
      if(!m.isSuper)bad('최고관리자만 운영자를 정할 수 있습니다.','permission-denied');
      const email=trim(d.email,254).toLowerCase();
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))bad('이메일 주소를 확인해주세요.');
      const user=await getAuth().getUserByEmail(email).catch(e=>{if(e.code==='auth/user-not-found')return null;throw e;});
      if(!user||!(await db.ref('users/'+user.uid).get()).exists())bad('이 이메일로 가입한 회원이 없습니다. 먼저 가입하도록 안내해주세요.','not-found');
      if((await db.ref('admins/'+user.uid).get()).exists())bad('이미 관리자인 계정입니다.','already-exists');
      await db.ref().update({['communityModerators/'+user.uid]:{name:trim(user.displayName||'운영자',80),email,at:Date.now()},['communitySuspended/'+user.uid]:null});
      await db.ref('communityModerationLog').push().set({targetUid:user.uid,actorUid:m.uid,action:'addModerator',createdAt:Date.now()});
      return {ok:true};
    }
    case 'removeModerator': {
      if(!m.isSuper)bad('최고관리자만 운영자를 정할 수 있습니다.','permission-denied');
      const uid=validId(d.id);
      await db.ref('communityModerators/'+uid).remove();
      await db.ref('communityModerationLog').push().set({targetUid:uid,actorUid:m.uid,action:'removeModerator',createdAt:Date.now()});
      return {ok:true};
    }
    default: bad('지원하지 않는 요청입니다.');
  } } finally { if(unlock) await unlock().catch(()=>{}); }
}
exports.communityHub=onCall({cors:true,timeoutSeconds:45,memory:'256MiB'},callable);
exports._testing={forget:()=>memory.clear(),trim,personalContact,dateKey,postView,callable};
exports._shared={member,quota,personalContact};
