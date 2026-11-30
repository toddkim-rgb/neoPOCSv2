// 금일 처방 플랜 상세 (환자상세 '금일 처방 플랜' 요약 줄에서 진입, 2026-11-30 Figma 반영): 그날의 투약 오더와
// 채혈 오더를 한 화면에 전체/투약/채혈 탭으로 모아 보여주는 조회 전용 화면. 수행(스캔·체크)은 하지 않는다.
import { register, go, pop, rerender } from '../router.js';
import { header, badge, esc, medGroups, medCard } from '../ui.js';
import { state } from '../state.js';

const PLAN_TABS = [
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

function bldPlanList() {
  const orders = state.work.bld.orders;
  return `<div class="meds">${orders.map((o) => `<div class="med"><div class="med-cards">${bldPlanCard(o)}</div></div>`).join('')}</div>`;
}

/** 투약 오더 그룹 카드(묶음처방 색 띠 포함) — medList()의 전체 래퍼(자체 제목·총 N건) 없이 카드만. */
function medPlanList(orders) {
  const groups = medGroups(orders)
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

register('plan', {
  bg: 'screen',
  render: () => {
    const meds = state.orders.filter((o) => !o.prn);
    const bld = state.work.bld.orders;
    const tab = state.planTab;
    const total = meds.length + bld.length;
    return `
      ${header({ title: '금일 처방 플랜', left: 'back', right: 'menu' })}
      <div class="screen-body scroll plan-detail">
        <div class="dcard-head"><h3 class="dcard-title">금일 처방 플랜</h3><span class="ai-count">총 ${total}건</span></div>
        <div class="sort-row memo-tabs" role="tablist">
          ${PLAN_TABS.map(([k, label]) => `<button class="sort-chip${tab === k ? ' on' : ''}" data-act="tab" data-t="${k}" role="tab" aria-selected="${tab === k}">${label}</button>`).join('')}
        </div>
        ${tab !== 'bld' ? medPlanList(meds) : ''}
        ${tab !== 'med' ? bldPlanList() : ''}
      </div>`;
  },
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => go('navmenu'),
    tab: (t) => {
      state.planTab = t.dataset.t;
      rerender();
    },
  },
});
