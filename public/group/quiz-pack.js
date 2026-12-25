/** 주제별 퀴즈 묶음 고르기 (functions/bible-quiz-packs.js와 같은 이름) */
const PACKS = [['', '성경 전체에서 골고루'], ['nativity', '성탄절 이야기 (10문제)'], ['parables', '예수님의 비유 (10문제)'], ['exodus', '모세와 출애굽 (10문제)']];
export const quizPack = () => `<label class="field"><span>문제 묶음</span><select class="input" name="pack">${PACKS.map(([v, label]) => `<option value="${v}">${label}</option>`).join('')}</select></label>`;
