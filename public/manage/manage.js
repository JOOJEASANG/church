import { app, auth } from '/firebase-init.js';
import { authMessage, inAppBrowser, IN_APP_MESSAGE } from '/auth-errors.js';
import {
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult
} from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';

const hub = httpsCallable(getFunctions(app, 'asia-northeast3'), 'communityHub', { timeout: 45000 });
const escapeRoom = httpsCallable(getFunctions(app, 'asia-northeast3'), 'escapeRoom', { timeout: 65000 });
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
const uiIcon=n=>'<svg class="icon" aria-hidden="true"><use href="/icons/ui.svg?v=2#'+n+'"/></svg>';
const ib=(n,label)=>uiIcon(n)+'<span class="ib-label">'+label+'</span>';
const state = { queue: [], recent: [], games: [], filter: 'pending', search: '', busy: false, authorized: false };
let loadSequence = 0;

function announce(message) { $('#status').textContent = message; }
function formatDate(timestamp) {
  const n = Number(timestamp);
  return n > 0 && Number.isFinite(n) ? new Date(n).toLocaleString('ko-KR') : '날짜 미상';
}
function recordCard(item, inQueue) {
  const isHidden = item.hidden === true;
  const reportCount = Math.max(0, Number(item.reports) || 0);
  const statusBadge = isHidden ? '<span class="pill hidden-pill">숨김</span>' :
    inQueue && item.status === 'pending' ? '<span class="pill warning">검토 대기</span>' : '<span class="pill">표시 중</span>';
  const details = inQueue
    ? '<span>신고 ' + reportCount + '건</span>' + (item.reason ? '<span> · 최근 사유: ' + escapeHtml(item.reason) + '</span>' : '')
    : '<span>' + escapeHtml(formatDate(item.createdAt)) + '</span>';
  const id = escapeHtml(item.id);
  return '<article class="item"><div class="item-title"><div><h3>' + escapeHtml(item.title || '제목 없음') +
    '</h3><p class="item-meta">' + escapeHtml(item.kind || '나눔') + ' · ' +
    escapeHtml(item.nickname || '이웃') + ' · ' + details + '</p></div>' + statusBadge + '</div>' +
    '<p class="item-excerpt">' + escapeHtml(item.excerpt || '') + '</p>' +
    '<div class="item-actions">' +
    '<button class="button secondary ib" type="button" title="' + (isHidden ? '복구' : '숨김') + '" data-action="' + (isHidden ? 'restore' : 'hide') +
    '" data-id="' + id + '">' + (isHidden ? ib('eye', '게시물 복구') : ib('eye-off', '게시물 숨김')) + '</button>' +
    '<button class="button danger ib" type="button" title="영구 삭제" data-action="delete" data-id="' + id +
    '">' + ib('trash', '영구 삭제') + '</button></div></article>';
}
function gameCard(game) {
  const id = escapeHtml(game.id);
  return '<article class="item"><div class="item-title"><div><h3>' + escapeHtml(game.title || '제목 없음') +
    '</h3><p class="item-meta">' + escapeHtml(game.author) + ' · ' + Number(game.stepCount || 0) + '문제 · ' +
    escapeHtml(formatDate(game.updatedAt)) + '</p></div><span class="pill' + (game.hidden ? ' hidden-pill">숨김' : '">표시 중') + '</span></div>' +
    '<p class="item-excerpt">' + escapeHtml([game.description, game.excerpt].filter(Boolean).join(' — ')) + '</p>' +
    '<div class="item-actions"><button class="button secondary ib" type="button" title="' + (game.hidden ? '복구' : '숨김') + '" data-kind="game" data-action="' + (game.hidden ? 'restore' : 'hide') +
    '" data-id="' + id + '">' + (game.hidden ? ib('eye', '작품 복구') : ib('eye-off', '작품 숨김')) + '</button>' +
    '<button class="button danger ib" type="button" title="영구 삭제" data-kind="game" data-action="delete" data-id="' + id + '">' + ib('trash', '영구 삭제') + '</button></div></article>';
}
function render() {
  const queue = state.queue, recent = state.recent;
  $('#pendingCount').textContent = queue.filter(i => i.status !== 'resolved').length;
  $('#hiddenCount').textContent = queue.filter(i => i.hidden).length;
  $('#recentCount').textContent = recent.length;
  const keyword = state.search.toLocaleLowerCase('ko-KR');
  const searchFilter = (item) => !keyword || [item.title, item.nickname, item.kind]
    .some(value => String(value || '').toLocaleLowerCase('ko-KR').includes(keyword));
  const filteredQueue = queue.filter(item => (state.filter === 'all' ||
    (state.filter === 'resolved' ? item.status === 'resolved' : item.status !== 'resolved')) && searchFilter(item));
  const filteredRecent = recent.filter(searchFilter);
  $('#queueList').innerHTML = filteredQueue.length
    ? filteredQueue.map(x => recordCard(x, true)).join('')
    : '<div class="empty">해당하는 신고·검토 내역이 없습니다.</div>';
  $('#recentList').innerHTML = filteredRecent.length
    ? filteredRecent.map(x => recordCard(x, false)).join('')
    : '<div class="empty">표시할 최근 게시물이 없습니다.</div>';
  const games = state.games.filter(game => !keyword || [game.title, game.author]
    .some(value => String(value || '').toLocaleLowerCase('ko-KR').includes(keyword)));
  $('#gameList').innerHTML = games.length
    ? games.map(gameCard).join('')
    : '<div class="empty">표시할 방탈출이 없습니다.</div>';
  document.querySelectorAll('[data-filter]').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
  });
}
async function loadOverview() {
  const callId = ++loadSequence;
  const userId = auth.currentUser?.uid;
  if (!userId) return;
  announce('커뮤니티 운영 정보를 불러오는 중입니다.');
  $('#refreshBtn').disabled = true;
  try {
    const [response, games] = await Promise.all([hub({ action: 'adminOverview' }), escapeRoom({ action: 'adminList' })]);
    if (callId !== loadSequence || auth.currentUser?.uid !== userId) return;
    const result = response.data || {};
    state.queue = Array.isArray(result.queue) ? result.queue : [];
    state.recent = Array.isArray(result.recent) ? result.recent : [];
    state.games = Array.isArray(games.data?.rooms) ? games.data.rooms : [];
    state.authorized = true;
    $('#loginPanel').hidden = true;
    $('#dashboard').hidden = false;
    render();
    announce('운영 정보를 갱신했습니다. 목록은 최근 신고 80건·최근 게시물 60건까지 표시합니다.');
  } catch (error) {
    if (callId !== loadSequence) return;
    state.authorized = false;
    $('#dashboard').hidden = true;
    $('#loginPanel').hidden = false;
    const denied = ['functions/permission-denied', 'functions/unauthenticated'].includes(error?.code);
    announce(denied
      ? '이 계정에는 운영 권한이 없습니다. 관리자 권한을 확인하거나 다른 계정으로 로그인하세요.'
      : '운영 정보를 불러오지 못했습니다: ' + String(error?.message || '네트워크 오류'));
  } finally {
    $('#refreshBtn').disabled = false;
  }
}
async function moderate(action, id, button) {
  if (state.busy || !state.authorized) return;
  const hidden = action === 'hide';
  const isGame = button.dataset.kind === 'game';
  const noun = isGame ? '작품' : '게시물';
  const confirmMessage = isGame
    ? (action === 'delete' ? '이 방탈출과 업로드한 그림이 영구적으로 삭제됩니다. 진행하시겠습니까?'
      : hidden ? '이 방탈출을 숨기시겠습니까?' : '이 방탈출을 다시 공개하시겠습니까?')
    : action === 'delete'
    ? '이 게시물과 모든 댓글·신고 기록이 영구적으로 삭제됩니다. 진행하시겠습니까?'
    : hidden ? '이 게시물을 일반 회원에게 숨기시겠습니까?' : '검토를 마치고 이 게시물을 다시 공개하시겠습니까?';
  if (!window.confirm(confirmMessage)) return;
  state.busy = true; button.disabled = true;
  announce('운영 작업을 처리 중입니다.');
  try {
    const call = isGame ? escapeRoom : hub;
    const target = isGame ? { roomId: id } : { id };
    await call(action === 'delete' ? { action: 'delete', ...target } : { action: 'moderate', ...target, hidden });
    await loadOverview();
    announce(action === 'delete' ? noun + '이 삭제되었습니다.' : hidden ? noun + '을 숨겼습니다.' : noun + '을 복구했습니다.');
  } catch (error) {
    announce('작업 실패: ' + String(error?.message || '다시 시도해주세요.'));
  } finally { state.busy = false; button.disabled = false; }
}
$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget, button = form.querySelector('[type=submit]');
  button.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, form.elements.email.value.trim(), form.elements.password.value);
    form.reset();
  } catch (error) {
    announce('로그인 실패: ' + String(authMessage(error) || error?.message || '계정 정보를 확인해주세요.'));
  } finally { button.disabled = false; }
});
$('#googleLogin').addEventListener('click', async () => {
  if (inAppBrowser()) { announce(IN_APP_MESSAGE); return; }
  const button = $('#googleLogin'); button.disabled = true;
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (error) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(error?.code)) {
      await signInWithRedirect(auth, new GoogleAuthProvider()).catch(e => announce('Google 로그인 실패: ' + e.message));
    } else announce('Google 로그인 실패: ' + String(authMessage(error) || error?.message || '계정 정보를 확인해주세요.'));
  } finally { button.disabled = false; }
});
$('#logoutBtn').addEventListener('click', () => signOut(auth).catch(e => announce(e.message)));
$('#refreshBtn').addEventListener('click', loadOverview);
$('#search').addEventListener('input', event => { state.search = event.target.value.trim(); render(); });
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  state.filter = button.dataset.filter; render();
}));
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-action][data-id]');
  if (button) moderate(button.dataset.action, button.dataset.id, button);
});
getRedirectResult(auth).catch(error => announce('Google 로그인 결과를 확인하지 못했습니다: ' + String(error?.message || '오류')));
onAuthStateChanged(auth, user => {
  ++loadSequence;
  state.authorized = false; state.queue = []; state.recent = []; state.games = [];
  $('#logoutBtn').hidden = !user;
  if (!user) {
    $('#loginPanel').hidden = false;
    $('#dashboard').hidden = true;
    announce('운영 관리자 계정으로 로그인해주세요.');
    return;
  }
  loadOverview();
});
