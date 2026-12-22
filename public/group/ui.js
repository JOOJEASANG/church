// 학생 화면과 부서 화면이 함께 쓰는 표시 도구
export const esc = (v) => String(v ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');
export const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="/icons/ui.svg?v=4#${name}"/></svg>`;
export const iconLabel = (name, label) => `${icon(name)}<span class="ib-label">${label}</span>`;
export const optionLetter = (i) => 'ABCD'[i] || '';
export const day = (t) => new Date(Number(t)).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' });
let timer;
export function toast(message) {
  const root = document.getElementById('toastRoot');
  root.innerHTML = `<div class="toast">${esc(message)}</div>`;
  clearTimeout(timer);
  timer = setTimeout(() => { root.textContent = ''; }, 3500);
}
export const helpBox = () => `<section class="account-panel help-box" role="alert"><strong>혼자 견디지 않아도 괜찮아요.</strong>
  <p>믿을 수 있는 선생님이나 어른에게 꼭 이야기해주세요. 지금 바로 이야기할 곳도 있어요.</p>
  <div class="help-links"><a href="tel:1388">청소년 상담 1388</a><a href="tel:109">자살예방 상담 109</a><a href="tel:112">위험할 때 112</a></div></section>`;
export const boardRows = (board) => board.map((p, i) => `<div class="board-row"><b>${i + 1}</b><span>${esc(p.name)}</span><strong>${Number(p.score)}점</strong></div>`).join('') || '<p class="helper-note">아직 참가자가 없습니다.</p>';
export const noteCards = (notes, remove = '') => notes.map((n) => `<article class="note"><p>${esc(n.body)}</p><small>${esc(n.name)} · ${n.kind === 'prayer' ? '기도제목' : '나눔'}${n.visibility === 'teachers' ? ' · 선생님께만' : ''}</small>${remove ? `<button type="button" class="text-btn ib" title="나눔 삭제" data-do="deleteNote" data-meeting="${esc(remove)}" data-note="${esc(n.id)}">${iconLabel('trash', '삭제')}</button>` : ''}</article>`).join('') || '<p class="helper-note">아직 남긴 나눔이 없습니다.</p>';
