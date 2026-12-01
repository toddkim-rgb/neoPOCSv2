// 금일 처방 플랜 (환자상세 '금일 처방 플랜' 카드에서 확장, 2026-12-01 Figma 반영: 새 화면이 아니라 환자상세
// 안에서 카드가 확장되는 UI): 그날의 투약 오더와 채혈 오더를 전체/투약/채혈 탭으로 모아 보여주는 조회 전용 목록.
// 수행(스캔·체크)은 하지 않는다. 화면을 직접 등록하지 않고 detail.js가 가져다 쓰는 조각들만 내보낸다.
import { rerender } from '../router.js';
import { badge, esc, medGroups, medCard } from '../ui.js';
import { state } from '../state.js';

export const PLAN_TABS = [
  ['all', '전체'],
  ['med', '투약'],
  ['bld', '채혈'],
];

/** 채혈 오더 1건 = 카드 1장(수행 화면과 달리 스캔 상태가 아니라 채혈 완료 시각을 보여주는 조회용). */
function bldPlanCard(o) {
  const done = state.work.bld.tubes.includes(o.id);
  const row = o.now
    ? `<div class="trow${done ? '' : ' future'}"><span class="l"><span class="dot"></span><span class="t">${esc(o.now.time)} </span></span><span class="who">${done ? esc(o.now.who) : ''}</span></div>`
    : '';
  return `
    <div class="med-card">
      <div class="med-top"><span class="l">${badge('채혈', 'nar')}</span>${badge('1회')}</div>
      <p class="med-name">${esc(o.name)}</p>
      <p class="med-date">검체번호 : ${esc(o.specimen)} · 검체상세 : ${esc(o.detail)}</p>
      <p class="med-date">발행처 : ${esc(o.issuer)} · 발행시간 : ${esc(o.issued)}</p>
      <div class="med-rows">${row}</div>
    </div>`;
}

function bldPlanList(bld) {
  return `<div class="meds">${bld.map((o) => `<div class="med"><div class="med-cards">${bldPlanCard(o)}</div></div>`).join('')}</div>`;
}

/** 투약 오더 그룹 카드(묶음처방 색 띠 포함) — medList()의 전체 래퍼(자체 제목·총 N건) 없이 카드만. */
function medPlanList(meds) {
  const groups = medGroups(meds)
    .map(
      (g) => `
      <div class="med">
        <span class="med-bar" style="background: var(--bar-${g.bar})"></span>
        <div class="med-cards">${g.items.map((o) => medCard(o)).join('')}</div>
      </div>`,
    )
    .join('');
  return `<div class="meds">${groups}</div>`;
}

export const planMeds = () => state.orders.filter((o) => !o.prn);
export const planBld = () => state.work.bld.orders;

export function planTabsRow(tab) {
  return `
    <div class="sort-row memo-tabs" role="tablist">
      ${PLAN_TABS.map(([k, label]) => `<button class="sort-chip${tab === k ? ' on' : ''}" data-act="plan-tab" data-t="${k}" role="tab" aria-selected="${tab === k}">${label}</button>`).join('')}
    </div>`;
}

export function planBody(tab, meds, bld) {
  return `${tab !== 'bld' ? medPlanList(meds) : ''}${tab !== 'med' ? bldPlanList(bld) : ''}`;
}

export const PLAN_ACTIONS = {
  'plan-tab': (t) => {
    state.planTab = t.dataset.t;
    rerender();
  },
};
