/** 가입 없이 여는 개인 성경읽기표. 링크의 # 뒤 값은 서버 주소 기록에 남지 않습니다. */
import { app as firebaseApp } from '/firebase-init.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.12.1/firebase-functions.js';
import { esc, toast } from '/group/ui.js';
import { readingHtml } from '/group/reading.js';
const call = httpsCallable(getFunctions(firebaseApp, 'asia-northeast3'), 'youthGroup', { timeout: 45000 });
const app = document.getElementById('app');
let view = null, busy = false;
const token = () => location.hash.slice(1);
const api = async (action, data = {}) => (await call({ action, token: token(), ...data })).data;
function draw(next) {
  const open = Boolean(app.querySelector('.read-all[open]')), y = scrollY;
  view = next;
  app.innerHTML = `<header class="play-head"><span>${esc(view.group)}</span><strong>${esc(view.name)}님의 성경읽기</strong></header><section class="account-panel">${readingHtml(view.plan, view.done, (i, on) => `data-index="${i}" data-on="${on ? 1 : ''}"`)}</section>
    <p class="helper-note center">이 주소는 나만의 읽기표예요. 즐겨찾기해두고, 다른 사람에게 보내지 마세요.</p>`;
  if (open) app.querySelector('.read-all')?.setAttribute('open', '');
  scrollTo(0, y);
}
async function load() {
  try { draw(await api('readGet')); }
  catch (error) { app.innerHTML = `<section class="account-panel center"><h1>읽기표를 열지 못했어요</h1><p>${esc(error.message)}</p><a class="outline-btn" href="/">홈으로</a></section>`; }
}
app.addEventListener('click', async (event) => {
  const b = event.target.closest('[data-index]');
  if (!b || busy) return;
  busy = true; b.disabled = true;
  try { draw(await api('readMark', { index: Number(b.dataset.index), on: b.dataset.on === '1', title: view.plan.title, start: view.plan.start, revision:view.plan.revision })); }
  catch (error) { toast(error.message); b.disabled = false; if (error.code === 'functions/failed-precondition') await load(); }
  finally { busy = false; }
});
addEventListener('hashchange', load);
// 다음 날 다시 열면 오늘 분량으로 바꿉니다.
document.addEventListener('visibilitychange', () => { if (!document.hidden && view && !busy) load(); });
load();
