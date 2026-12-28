/** 성경읽기표. 공동체 화면과 개인 링크 화면이 함께 씁니다. attrs(순서, 읽음)는 버튼에 붙일 동작입니다. */
import { esc } from '/group/ui.js';
const short = (date) => { const [, m, d] = date.split('-').map(Number); return `${m}/${d}`; };
const dateAt = (start, i) => new Date(Date.parse(start) + i * 86400000).toISOString().slice(0, 10);
export function readingHtml(plan, done, attrs) {
  if (!plan) return '<p class="empty-state">아직 함께 읽을 성경이 정해지지 않았어요.</p>';
  const has = new Set(done), total = plan.parts.length, late = plan.parts.findIndex((_, i) => i < plan.now + (plan.ended ? 1 : 0) && !has.has(i));
  const behind = plan.parts.filter((_, i) => i < plan.now + (plan.ended ? 1 : 0) && !has.has(i)).length;
  const row = (i) => `<button type="button" class="read-cell${i === plan.now && !plan.ended ? ' is-now' : ''}" ${attrs(i, !has.has(i))} aria-pressed="${has.has(i)}"><small>${short(dateAt(plan.start, i))}</small><span>${esc(plan.parts[i])}</span><i aria-hidden="true">${has.has(i) ? '✓' : ''}</i></button>`;
  const big = (label, i) => `<div class="read-today"><div><small>${label}</small><strong>${esc(plan.parts[i])}</strong></div><button type="button" class="${has.has(i) ? 'outline-btn is-on' : 'primary-btn'}" ${attrs(i, !has.has(i))} aria-pressed="${has.has(i)}">${has.has(i) ? '읽었어요 ✓' : '읽었어요'}</button></div>`;
  return `<p class="read-title"><b>${esc(plan.title)}</b> <span>${total}일 중 ${has.size}일 읽음</span></p><div class="read-bar"><i style="width:${Math.round(has.size / total * 100)}%"></i></div>
    ${has.size >= total ? '<p class="group-alert"><b>끝까지 다 읽었어요!</b> 정말 잘했어요.</p>' : plan.now < 0 ? `<p class="group-alert">${short(plan.start)}부터 함께 시작해요.</p>` : ''}
    ${plan.now >= 0 && !plan.ended ? big('오늘 읽을 말씀', plan.now) : ''}
    ${late >= 0 ? big(`밀린 말씀 ${behind}일 · 천천히 하나씩 읽어요`, late) : ''}
    <details class="read-all"><summary>전체 읽기표</summary><div class="read-grid">${plan.parts.map((_, i) => row(i)).join('')}</div></details>`;
}
const MARK = { here: '출석', late: '지각', away: '결석' };
export const recentMarks = (a) => (a.recent.length ? `<p>출석 ${a.here}번 · 지각 ${a.late}번 · 결석 ${a.away}번</p><div class="mark-row">${a.recent.map((r) => `<span class="mark-${r.mark}"><small>${short(r.date)}</small>${MARK[r.mark]}</span>`).join('')}</div>` : '<p class="helper-note">아직 출석 기록이 없어요.</p>');
