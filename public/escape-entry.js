/* A single opt-in entry; preserves the existing church homepage. */
function bootEscapeEntry() {
  const anchor = document.querySelector('#tab-home .quick-actions');
  if (!anchor || document.getElementById('escapeRoomEntry')) return;
  const style=document.createElement('style');
  style.id='escapeRoomEntryStyle';
  style.textContent=[
    '.escape-entry{display:flex;align-items:center;gap:13px;margin:14px 0 6px;padding:18px 17px;border-radius:19px;background:linear-gradient(125deg,#123746,#197257 80%);color:#fff!important;border:1px solid rgba(255,255,255,.12);text-decoration:none!important;box-shadow:0 10px 25px rgba(14,72,56,.14)}',
    '.escape-entry .symbol{display:grid;place-items:center;width:50px;height:50px;flex-shrink:0;background:rgba(255,255,255,.16);border-radius:15px;font-size:23px}',
    '.escape-entry b{display:block;font-size:16px;font-weight:900;line-height:1.4}',
    '.escape-entry small{display:block;margin-top:4px;font-size:11px;line-height:1.5;opacity:.85;font-weight:650}',
    '.escape-entry .go{margin-left:auto;font-size:25px;opacity:.75}',
    '.escape-entry:focus-visible{outline:3px solid #77be9e;outline-offset:4px}'
  ].join('\n');
  document.head.appendChild(style);
  const entry=document.createElement('a');
  entry.id='escapeRoomEntry';
  entry.className='escape-entry';
  entry.href='/escape/';
  entry.innerHTML='<span class="symbol" aria-hidden="true">🗝️</span><span><b>성경 방탈출 · 직접 만들고 함께 즐겨요</b><small>혼자 도전 · 조별 대결 · 문제별 QR · 정답 조각으로 탈출!</small></span><span class="go" aria-hidden="true">›</span>';
  anchor.insertAdjacentElement('afterend',entry);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootEscapeEntry,{once:true});
else bootEscapeEntry();
