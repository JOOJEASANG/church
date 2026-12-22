'use strict';
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { getDatabase } = require('firebase-admin/database');
const { getAuth } = require('firebase-admin/auth');

// 누구나 읽는 게시판. 여기 없는 종류는 모두 회원 전용으로 다룹니다.
const OPEN_KINDS = new Set(['자유', '찬양', '자료']);
const KINDS = new Set([...OPEN_KINDS, '기도', '감사', '도움', '질문']);
const REASONS = new Set(['스팸·광고', '부적절한 표현', '개인정보 노출', '기타']);
const LISTS = new Set(['list', 'search', 'popular']);
const MODERATION_QUEUE_LIMIT = 80;
const MODERATION_RECENT_LIMIT = 60;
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
  const [profile, admin] = await Promise.all([db.ref('users/' + uid).get(), db.ref('admins/' + uid).get()]);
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
  const nicknameSnap = await db.ref('communityProfiles/' + uid).get();
  let nickname = trim(nicknameSnap.child('nickname').val(), 24);
  if (!nickname) {
    nickname = nickFallback(uid);
    if (initialize) await db.ref('communityProfiles/' + uid).update({nickname, updatedAt:Date.now()});
  }
  return { uid, nickname, isModerator: admin.exists(), status: profile.child('status').val() || 'pending' };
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
async function commentRows(id, uid) {
  const snap = await getDatabase().ref('communityComments/' + id).orderByChild('createdAt').limitToLast(35).get();
  const rows = [];
  snap.forEach(c => { const v = c.val() || {}; rows.push({id:c.key, body:v.body, nickname:v.nickname || '이웃', createdAt:v.createdAt || 0, mine:Boolean(uid) && v.authorUid === uid}); });
  return rows.sort((a, b) => a.createdAt - b.createdAt);
}
// 로그인하지 않은 방문자는 공개 게시판의 숨기지 않은 글만 읽을 수 있습니다.
async function guest(action, d) {
  if (LISTS.has(action)) return listing(action, d, {guest:true, uid:null, moderator:false, see:p => !p.hidden && OPEN_KINDS.has(p.kind)});
  const id = validId(d.id), p = (await getDatabase().ref('communityPosts/' + id).get()).val();
  if (!p || p.hidden || !OPEN_KINDS.has(p.kind)) bad('삭제되었거나 회원만 볼 수 있는 글입니다. 로그인 후 확인해주세요.', 'unauthenticated');
  return action === 'post' ? {item:postView(id, p, null)} : {items:await commentRows(id, null)};
}
async function readPost(id, m) {
  const snap = await getDatabase().ref('communityPosts/' + id).get();
  if(!snap.exists()) bad('삭제되었거나 없는 게시물입니다.', 'not-found');
  const p=snap.val();
  if(p.hidden && !(m.isModerator || p.authorUid===m.uid)) bad('현재 검토 중인 게시물입니다.', 'permission-denied');
  return p;
}
async function callable(request) {
  const d=obj(request.data), action=trim(d.action,32), db=getDatabase();
  if(!request.auth?.uid && (LISTS.has(action) || ['post','comments'].includes(action))) return guest(action, d);
  const m=await member(request, action==='profile');
  switch(action) {
    case 'profile': return {nickname:m.nickname, moderator:m.isModerator, status:m.status};
    case 'setNickname': {
      const nickname=trim(d.nickname,24);
      if(nickname.length<2 || nickname.length>20 || !/^[\p{L}\p{N}\s_-]+$/u.test(nickname))
        bad('닉네임은 한글·영문·숫자 2~20자로 입력해주세요.');
      if(/관리자|운영자|공식/.test(nickname) && !m.isModerator) bad('공식 운영진으로 혼동되는 이름은 사용할 수 없습니다.');
      await db.ref('communityProfiles/'+m.uid).set({nickname,updatedAt:Date.now()});
      return {nickname};
    }
    case 'list': case 'search': case 'popular':
      return listing(action, d, {guest:false, uid:m.uid, moderator:m.isModerator, see:p=>!p.hidden || m.isModerator || p.authorUid===m.uid});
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
      return {item:postView(id,await readPost(id,m),m.uid,m.isModerator)};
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
      const id=validId(d.id), p=await readPost(id,m);
      if(p.authorUid!==m.uid&&!m.isModerator)bad('본인 게시물만 삭제할 수 있습니다.','permission-denied');
      await db.ref().update({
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
      const id=validId(d.id), p=await readPost(id,m);
      if(p.hidden)bad('검토 중인 게시물입니다.','failed-precondition');
      const reaction=await db.ref('communityReactions/'+id+'/'+m.uid).transaction(current=>current?undefined:true,undefined,false);
      if(reaction.committed)await db.ref('communityPosts/'+id+'/reactions').transaction(n=>(Number(n)||0)+1);
      return {added:reaction.committed};
    }
    case 'comments': {
      const id=validId(d.id);
      await readPost(id,m);
      return {items:await commentRows(id,m.uid)};
    }
    case 'comment': {
      const id=validId(d.id), p=await readPost(id,m), body=trim(d.body,400);
      if(p.hidden)bad('검토 중인 게시물입니다.','failed-precondition');
      if(body.length<2 || String(d.body||'').length>400)bad('댓글은 2~400자로 입력해주세요.');
      if(personalContact(body))bad('연락처나 이메일을 공개 댓글에 작성하지 말아주세요.');
      await quota(m.uid,'comment');
      const ref=db.ref('communityComments/'+id).push();
      await ref.set({body,authorUid:m.uid,nickname:m.nickname,createdAt:Date.now()});
      await db.ref('communityPosts/'+id+'/comments').transaction(n=>(Number(n)||0)+1);
      // 글마다 알림 하나를 두고 읽지 않은 댓글 수만 늘립니다. 누가 썼는지는 저장하지 않습니다.
      if(p.authorUid!==m.uid)await db.ref('communityNotices/'+p.authorUid+'/'+id)
        .transaction(v=>({title:trim(p.title,70),count:(v&&!v.read?Number(v.count)||0:0)+1,at:Date.now(),read:false}),undefined,false);
      return {id:ref.key};
    }
    case 'deleteComment': {
      const id=validId(d.id), commentId=validId(d.commentId);
      const p=await readPost(id,m), snap=await db.ref('communityComments/'+id+'/'+commentId).get();
      if(!snap.exists())bad('삭제된 댓글입니다.','not-found');
      if(snap.child('authorUid').val()!==m.uid&&!m.isModerator&&p.authorUid!==m.uid)bad('댓글을 삭제할 권한이 없습니다.','permission-denied');
      await db.ref('communityComments/'+id+'/'+commentId).remove();
      await db.ref('communityPosts/'+id+'/comments').transaction(n=>Math.max(0,(Number(n)||0)-1));
      return {ok:true};
    }
    case 'report': {
      const id=validId(d.id), reason=trim(d.reason,40);
      if(!REASONS.has(reason))bad('신고 사유를 선택해주세요.');
      const p=await readPost(id,m);
      if(p.authorUid===m.uid)bad('본인 게시물은 신고할 수 없습니다.');
      await quota(m.uid,'report');
      const marker=await db.ref('communityReports/'+id+'/'+m.uid).transaction(current=>current?undefined:{reason,createdAt:Date.now()},undefined,false);
      if(marker.committed){
        const cnt=await db.ref('communityReportCounts/'+id).transaction(n=>(Number(n)||0)+1);
        const count=Number(cnt.snapshot.val())||0;
        const review=await db.ref('communityModerationQueue/'+id).transaction(current=>{
          const previous=obj(current), baseline=Math.max(0,Number(previous.reviewedAtCount)||0);
          const autoHide=count-baseline>=3;
          return {
            title:trim(p.title,70), kind:trim(p.kind,12), nickname:trim(p.nickname||'이웃',24),
            excerpt:trim(p.body,200), reportCount:count, lastReason:reason,
            hidden:Boolean(p.hidden)||Boolean(previous.hidden)||autoHide,
            status:'pending', updatedAt:Date.now(), reviewedAtCount:baseline
          };
        },undefined,false);
        if(review.snapshot.child('hidden').val()===true)
          await db.ref('communityPosts/'+id+'/hidden').set(true);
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
          nickname:trim(v.nickname,24), excerpt:trim(v.excerpt,200),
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
      return {queue,recent,limits:{queue:MODERATION_QUEUE_LIMIT,recent:MODERATION_RECENT_LIMIT}};
    }
    case 'moderate': {
      if(!m.isModerator)bad('관리자만 사용할 수 있습니다.','permission-denied');
      if(typeof d.hidden!=='boolean')bad('게시물 처리 상태가 올바르지 않습니다.');
      const id=validId(d.id), p=await readPost(id,m), hidden=d.hidden;
      const [countSnap,queueSnap]=await Promise.all([
        db.ref('communityReportCounts/'+id).get(),
        db.ref('communityModerationQueue/'+id).get()
      ]);
      const count=Math.max(0,Number(countSnap.val())||0), prev=obj(queueSnap.val());
      await db.ref().update({
        ['communityPosts/'+id+'/hidden']:hidden,
        ['communityModerationQueue/'+id]:{
          title:trim(p.title,70),kind:trim(p.kind,12),nickname:trim(p.nickname||'이웃',24),
          excerpt:trim(p.body,200),reportCount:count,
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
    default: bad('지원하지 않는 요청입니다.');
  }
}
exports.communityHub=onCall({cors:true,timeoutSeconds:45,memory:'256MiB'},callable);
exports._testing={forget:()=>memory.clear(),trim,personalContact,dateKey,postView,callable};
exports._shared={member,quota,personalContact};
