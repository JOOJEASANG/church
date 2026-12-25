/* 내 정보의 글씨 크기 선택. 이 기기에만 저장합니다. */
const root = document.documentElement, buttons = [...document.querySelectorAll('[data-text-size]')];
const mark = () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.textSize === (root.dataset.text || 'medium'))));
buttons.forEach((b) => b.addEventListener('click', () => {
  root.dataset.text = b.dataset.textSize;
  try { localStorage.setItem('textSize', b.dataset.textSize); } catch {}
  mark();
}));
mark();
