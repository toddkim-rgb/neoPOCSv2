// 음성간호메모 메인 (00: 환자별 확인대기 목록) → 환자별 메모 상세 (전체 · 수행별 · 병동라운딩, 2026-11-30 Figma 반영:
// '전체' 탭은 type별로 접고 펼 수 있는 그룹으로 보여준다) — SSol design, phase 3.
// Reviewing a memo ("AI가 요약한 콘텐츠를 검토했습니다.") turns 확인대기 into 확인완료.
import { register, go, pop, rerender } from '../router.js';
import { header, asset3d, esc, toast, patientCard } from '../ui.js';
import { icon, sparkles } from '../icons.js';
import { NURSE, TRANSCRIPT, patientTitle } from '../data.js';
import { PATIENTS, fullName } from '../patients.js';
import { state, selectPatient } from '../state.js';
import { aiBar, mountAiBar, AI_ACTIONS, aiBack } from '../aibar.js';
import { openMedDialog } from './med.js';
import { scriptBubbles } from './voice.js';

const meta = (a, b) => `<span class="meta">${esc(a)}<i class="sep">|</i>${esc(b)}</span>`;
export const chip = (text, tone) => `<span class="gchip ${tone}"><span>${esc(text)}</span></span>`;
const sortAt = (m) => m.at.replace(/\D/g, '');

/** One row per patient who has memos (이름순), computed from their memos. */
function memoPatients() {
  return PATIENTS.filter((p) => state.pt[p.id].memos.length)
    .map((p) => {
      const ms = state.pt[p.id].memos;
      const latest = [...ms].sort((a, b) => sortAt(b).localeCompare(sortAt(a)))[0];
      return { id: p.id, name: fullName(p), sex: p.sex, at: latest.at, total: ms.length, pending: ms.filter((m) => !m.reviewed).length };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

register('vmain', {
  bg: 'screen',
  render: (params) => {
    const rows = memoPatients();
    const pending = rows.reduce((n, r) => n + r.pending, 0);
    return `
      ${header({ title: '음성간호메모', left: 'back', right: 'menu' })}
      <div class="screen-body scroll hub-body vmain">
        <div class="hub-hello">
          <span class="hub-spark">${sparkles('vm-spark', '#C9A6FF', '#8B5CF6')}</span>
          <p class="hub-headline">확인대기 <span class="ptext">음성간호메모</span>가<br><span class="ptext">${pending}건</span> 있습니다.</p>
        </div>
        <div class="mylist memo-rows">${rows
          .map(
            (r) => `
          <button class="myrow" data-act="open-memos" data-pid="${r.id}">
            <img class="myrow-ava" src="${asset3d(r.sex === 'f' ? 'avatar-female' : 'avatar-male')}" alt="">
            <span class="myrow-body"><span class="myrow-name">${esc(r.name)}</span>${meta(r.at, `총 ${r.total}건`)}</span>
            ${r.pending ? chip('확인대기', 'purple') : ''}
          </button>`,
          )
          .join('')}</div>
      </div>
      ${aiBar()}`;
  },
  mount: (el, params) => mountAiBar(el, params),
  actions: {
    ...AI_ACTIONS,
    'hdr-back': () => {
      if (!aiBack()) pop();
    },
    'hdr-menu': () => go('navmenu'),
    'open-memos': (t) => {
      selectPatient(t.dataset.pid);
      go('vpatient');
    },
  },
  onBack: () => aiBack(),
});

/* ---------------- 환자별 음성간호메모 ---------------- */
const openScripts = new Set();

/** 메모 한 건의 내용(항목·스크립트·검토) — 평면 목록 카드와 '전체' 탭 그룹 안 항목이 함께 쓴다. */
function memoContent(m) {
  const lines = m.script || TRANSCRIPT;
  const open = openScripts.has(m.id);
  return `
    <div class="memo-items">${m.items.map((i) => `<p class="mi-t">${esc(i.title)}</p><p class="mi-d">${esc(i.desc)}</p>`).join('')}</div>
    <div class="memo-script${open ? ' open' : ''}">
      <button class="memo-toggle" data-act="script" data-id="${m.id}" aria-expanded="${open}"><span>시간별 대화 스크립트 (${lines.length}턴)</span><span class="chev">${open ? icon.arrowUp : icon.arrowDown}</span></button>
      ${open ? `<div class="chat">${scriptBubbles(lines)}</div>` : ''}
    </div>
    <div class="memo-foot">
      <button class="memo-check${m.reviewed ? ' on' : ''}" data-act="review" data-id="${m.id}" role="checkbox" aria-checked="${m.reviewed}"><span class="cb">${icon.check}</span><span>AI가 요약한 콘텐츠를 검토했습니다.</span></button>
      <span class="who">${esc(m.who || NURSE.label)}</span>
    </div>`;
}

/**
 * 평면 목록(수행별 · 병동라운딩)의 카드 — 항목이 1건씩이라 묶을 그룹은 없지만, '전체' 탭과 같은 2줄 머리
 * (유형명+확인상태 / 날짜+확인상태)를 그대로 써서 스타일을 통일한다(2026-12-02 요청, '전체' 탭 기준). 접고
 * 펼 그룹이 아니므로 버튼이 아닌 고정 행이고 꺽쇠도 없다.
 */
function memoCard(m) {
  const st = m.reviewed ? chip('확인완료', 'green') : chip('확인대기', 'purple');
  return `
    <div class="memo-group">
      <div class="memo-group-head">
        <span class="l"><i class="gdot" style="background:${m.color}"></i><b>${esc(m.type)}</b></span>
        <span class="r">${st}</span>
      </div>
      <div class="memo-group-body">
        <div class="memo-entry">
          <div class="memo-entry-head"><span class="at">${esc(m.at)}</span>${st}</div>
          ${memoContent(m)}
        </div>
      </div>
    </div>`;
}

/**
 * '전체' 탭 그룹 안의 항목 (2026-12-01 요청): 그룹 머리에 이미 유형명이 있으므로 항목마다 또 보여주지 않는다
 * (제목 중복 제거) — 날짜·건별 확인상태만 남기고, 그룹과 한 카드 테두리 안에 놓인다.
 */
function memoEntry(m) {
  return `
    <div class="memo-entry">
      <div class="memo-entry-head"><span class="at">${esc(m.at)}</span>${m.reviewed ? chip('확인완료', 'green') : chip('확인대기', 'purple')}</div>
      ${memoContent(m)}
    </div>`;
}

export const MEMO_TABS = [
  ['all', '전체'],
  ['perform', '수행별'],
  ['round', '병동라운딩'],
];

/** 전체 탭: type별로 묶어 접고 펼 수 있는 그룹으로 보여준다 (2026-11-30 Figma 반영). */
function memoGroups(list) {
  const groups = [];
  for (const m of list) {
    let g = groups.find((x) => x.type === m.type);
    if (!g) {
      g = { type: m.type, color: m.color, items: [] };
      groups.push(g);
    }
    g.items.push(m);
  }
  return groups;
}
function memoGroup(g) {
  const pending = g.items.some((m) => !m.reviewed);
  const closed = state.memoGroupClosed.has(g.type);
  return `
    <div class="memo-group">
      <button class="memo-group-head" data-act="group" data-t="${esc(g.type)}" aria-expanded="${!closed}">
        <span class="l"><i class="gdot" style="background:${g.color}"></i><b>${esc(g.type)}</b></span>
        <span class="r">${chip(pending ? '확인대기' : '확인완료', pending ? 'purple' : 'green')}<span class="chev">${closed ? icon.arrowDown : icon.arrowUp}</span></span>
      </button>
      ${closed ? '' : `<div class="memo-group-body">${g.items.map(memoEntry).join('')}</div>`}
    </div>`;
}

/** 전체/수행별/병동라운딩 탭 바 — 음성간호메모 메인에서 환자를 고른 화면과 환자상세 카드 확장에서 함께 쓴다. */
export function memoTabsRow(tab) {
  return `
    <div class="sort-row memo-tabs" role="tablist">
      ${MEMO_TABS.map(([k, label]) => `<button class="sort-chip${tab === k ? ' on' : ''}" data-act="tab" data-t="${k}" role="tab" aria-selected="${tab === k}">${label}</button>`).join('')}
    </div>`;
}

/** 탭에 맞는 목록 본문(전체 탭은 유형별 그룹, 나머지는 평면 목록). */
export function memoBody(tab) {
  const list = tab === 'all' ? state.memos : state.memos.filter((m) => m.kind === tab);
  if (!list.length) return '<p class="memo-empty">음성간호메모가 없습니다.</p>';
  return tab === 'all' ? memoGroups(list).map(memoGroup).join('') : list.map(memoCard).join('');
}

export const MEMO_ACTIONS = {
  tab: (t) => {
    state.memoTab = t.dataset.t;
    rerender();
  },
  group: (t) => {
    const type = t.dataset.t;
    if (state.memoGroupClosed.has(type)) state.memoGroupClosed.delete(type);
    else state.memoGroupClosed.add(type);
    rerender();
  },
  script: (t) => {
    const id = t.dataset.id;
    if (openScripts.has(id)) openScripts.delete(id);
    else openScripts.add(id);
    rerender();
  },
  review: (t) => {
    const m = state.memos.find((x) => x.id === t.dataset.id);
    m.reviewed = !m.reviewed;
    rerender();
    if (m.reviewed) toast('AI 요약 검토를 완료했습니다.');
  },
};

register('vpatient', {
  bg: 'screen',
  render: (params) => {
    if (params.tab) state.memoTab = params.tab; // ?shot=vpatient&tab=perform (scripts/shoot-ssol.mjs)
    const tab = state.memoTab;
    const total = state.memos.length;
    const pending = state.memos.filter((m) => !m.reviewed).length;
    return `
      ${header({ title: '음성간호메모', left: 'back', right: 'menu' })}
      <div class="screen-body scroll vpatient">
        ${patientCard({ prn: state.orders.some((o) => o.prn) })}
        <section class="dcard">
          <div class="dcard-head">
            <span class="l"><h3 class="dcard-title">음성간호메모<small>총 ${total}건</small></h3></span>
            <span class="r">${pending ? chip(`확인대기 ${pending}건`, 'purple') : ''}</span>
          </div>
          ${memoTabsRow(tab)}
          ${memoBody(tab)}
        </section>
      </div>`;
  },
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => go('navmenu'),
    'patient-detail': () => go('detail'),
    'prn-info': () => openMedDialog('prn'),
    ...MEMO_ACTIONS,
  },
});
