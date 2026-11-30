// 환자 상세 (neo-med-detail-01): demographics, care info, allergy/infection, vitals, AI records, today's plan.
// Shows the selected patient (PATIENT); AI 음성간호메모 = memos saved in this session first, then the patient's EMR history.
// 멀티미디어 (2026-11-23): the AI camera's 사진 기록 (주입 펌프 · 환부 · 기타) and the 사진 · 동영상 · 음성기록 added
// with '+ 추가' (media.js, this patient: no wristband scan), newest first; a tapped item opens with its memo.
// 임상관찰기록 (2026-11-23): 최종 측정 6칸; '직전 기록 보기' shows the same 6 cells with each item's previous
// measurement within 24 hours (the small history table was removed: too small to read on the PDA).
import { register, go, pop, rerender } from '../router.js';
import { confirmReset } from './med.js';
import { header, aiBarButton, esc, patientName } from '../ui.js';
import { icon } from '../icons.js';
import { PATIENT, ALLERGY_KO, INFECTION_KO, PRN_CATALOG } from '../data.js';
import { state } from '../state.js';
import { flagOf } from './vitals.js';
import { photoRow } from './photo.js';
import { mediaRow, openMediaList, openMediaViewer } from './media.js';

// 환자 기본정보 + 환자상세를 한 카드로 (2026-11-27 요청: 상세정보 · 병상정보가 두 군데 중복 출력되던 것을 합침;
// 2026-11-30 Figma 반영: 진료상세까지 한 카드로 더 합침)
const patientInfoCard = () => `
  <section class="dcard">
    <h3 class="dcard-title">${patientName()}</h3>
    ${[
      ['상세정보', PATIENT.detail], ['병상정보', PATIENT.bed], ['체격정보', PATIENT.body], ['주진단명', PATIENT.dx],
      ['시술명', PATIENT.surgery], ['진료과', PATIENT.dept], ['담당의', PATIENT.doctor], ['입원일시', PATIENT.admitted],
    ]
      .map(([k, v]) => `<div class="drow"><span class="k">${k}</span><span>${esc(v)}</span></div>`)
      .join('')}
  </section>`;

// 처방오더(PRN, 2026-11-30 Figma 반영): 그날의 투약 오더(state.orders)와 별개로, 입원 중 상시 승인된
// 필요시 처방 카테고리 — 모든 환자 공통(병원 공통 프로토콜 성격이라 환자별로 다르게 만들지 않음).
const prnCard = () => `
  <section class="dcard prn">
    <h3 class="dcard-title">${icon.medCross}<span>처방오더</span><small>(PRN)</small></h3>
    ${PRN_CATALOG.map(([k, v]) => `<div class="drow"><span class="k">${k}</span><span>${esc(v)}</span></div>`).join('')}
  </section>`;

/** 측정 일시 (MM/DD HH:MM) of the latest record. */
const measuredAt = () => state.vitals.items[0]?.at || state.vitals.time;

/**
 * 활력징후 트렌드 (환자 상세 '트렌드 보기', 2026-11-27 요청): '직전 기록'(24시간 전 값만) 대신 지난 3일 그래프.
 * 라이브러리 없이 손으로 그리는 작은 꺾은선(SVG) — state.pt[pid].vhist(과거 3일, 오래된 순 아님: 최신이 앞)를 뒤집고
 * 맨 끝에 지금 값을 더해 '오래된 → 최신' 순서로 만든다.
 */
function trendSeries(k) {
  const hist = [...state.pt[state.pid].vhist].reverse();
  const pts = hist.map((r) => ({ at: r.at, v: parseFloat(r.values[k]) })).filter((p) => Number.isFinite(p.v));
  const now = state.vitals.items.find((i) => i.k === k);
  if (now && String(now.v ?? '').trim()) pts.push({ at: now.at || measuredAt(), v: parseFloat(now.v) });
  return pts;
}
function sparkline(pts, w = 96, h = 34, cls = 'trend-svg') {
  if (pts.length < 2) return `<svg viewBox="0 0 ${w} ${h}" class="${cls}" aria-hidden="true"></svg>`;
  const vals = pts.map((p) => p.v);
  const min = Math.min(...vals);
  const span = Math.max(...vals) - min || 1;
  const stepX = w / (pts.length - 1);
  const y = (v) => h - 5 - ((v - min) / span) * (h - 9);
  const coords = vals.map((v, i) => `${(i * stepX).toFixed(1)},${y(v).toFixed(1)}`);
  const [lx, ly] = coords[coords.length - 1].split(',');
  return `
    <svg viewBox="0 0 ${w} ${h}" class="${cls}" preserveAspectRatio="none" aria-hidden="true">
      <polyline points="${coords.join(' ')}" fill="none" />
      <circle cx="${lx}" cy="${ly}" r="2.4" />
    </svg>`;
}
/** 환자상세 '활력징후' 한 줄(2026-11-30 Figma 반영): 이름·시각 + 값 + 미니 그래프 + 정상/주의/경고. */
function vitalRow(v) {
  const has = String(v.v ?? '').trim();
  const flag = v.flag || '';
  return `
    <div class="vrow">
      <div class="vrow-left"><span class="vrow-name">${v.k}</span><span class="vrow-date">${esc(v.at || measuredAt())}</span></div>
      <div class="vrow-val">${has ? `<span class="vv ${flag}">${esc(v.v)}</span><span class="vu">${esc(v.unit)}</span>` : `<span class="vv none">미측정</span>`}</div>
      ${has ? sparkline(trendSeries(v.k), 48, 24, `vrow-spark${flag ? ` ${flag}` : ''}`) : ''}
      ${has ? `<span class="vflag ${flag || 'ok'}">${flag === 'danger' ? '경고' : flag === 'warn' ? '주의' : '정상'}</span>` : ''}
    </div>`;
}
function trendCard() {
  const cells = state.vitals.items
    .map((i) => {
      const pts = trendSeries(i.k);
      const last = pts[pts.length - 1];
      const flag = last ? flagOf(i.k, String(last.v)) : '';
      const range = pts.length ? `${Math.min(...pts.map((p) => p.v))}–${Math.max(...pts.map((p) => p.v))} ${i.unit}` : '데이터 없음';
      return `
      <div class="vcell trend-cell">
        <div class="vcell-top"><span class="vk">${i.k}</span>${flag ? `<span class="vflag ${flag}">${flag === 'danger' ? '경고' : '주의'}</span>` : ''}</div>
        ${sparkline(pts)}
        <p class="trend-range">${esc(range)}</p>
      </div>`;
    })
    .join('');
  return `
    <div class="vprev trend">
      <div class="vprev-head"><span class="vprev-title">활력징후 트렌드</span><small>최근 3일</small></div>
      <div class="vgrid prev">${cells}</div>
    </div>`;
}

// 약물이상반응 · 감염정보 pill에 한글 표기를 덧붙인다 (2026-11-30 Figma 반영).
const pills = (items, ko = {}) =>
  items.length
    ? items.map((a) => `<span class="pill">${esc(a)}${ko[a] ? `<small>(${esc(ko[a])})</small>` : ''}</span>`).join('')
    : '<span class="pill none">없음</span>';

/**
 * 멀티미디어: 사진 기록 (AI 카메라) + 사진 · 동영상 · 음성기록, newest first ('MM/DD HH:MM' sorts as text).
 * 2026-11-27 요청: 여기엔 더 이상 '+ 추가'가 없고(추가는 새 멀티미디어 상세화면에서), 카드 머리를 누르면 그 상세화면으로 이동.
 */
function mediaCard() {
  const s = state.pt[state.pid];
  const rows = [...s.media.map((m) => [m.at, mediaRow(m)]), ...s.photos.map((p) => [p.at, photoRow(p)])].sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  return `
      <section class="dcard photo-records">
        <button class="dcard-head" data-act="media-list"><h3 class="dcard-title">멀티미디어</h3><span class="ai-count">총 ${rows.length}건</span><span class="chev">${icon.chevronRight}</span></button>
        <div class="ph-list">${rows.length ? rows.map((r) => r[1]).join('') : '<p class="ph-empty">사진 · 동영상 · 음성기록이 없습니다.</p>'}</div>
      </section>`;
}

/** 음성간호메모 · 금일 처방 플랜 요약 줄 (2026-11-30 Figma 반영): 환자상세에서는 건수만 보여주고, 누르면 전체화면(탭 포함)으로 이동. */
function memoLinkRow() {
  const total = state.memos.length;
  const pending = state.memos.filter((m) => !m.reviewed).length;
  return `
    <section class="dcard">
      <button class="dcard-head" data-act="open-memo">
        <span class="l"><h3 class="dcard-title">음성간호메모<small>총 ${total}건</small></h3></span>
        <span class="r">${pending ? `<span class="gchip purple"><span>확인대기 ${pending}건</span></span>` : ''}<span class="chev">${icon.chevronRight}</span></span>
      </button>
    </section>`;
}
function planLinkRow() {
  const total = state.orders.filter((o) => !o.prn).length + state.work.bld.orders.length;
  return `
    <section class="dcard">
      <button class="dcard-head" data-act="open-plan">
        <span class="l"><h3 class="dcard-title">금일 처방 플랜<small>총 ${total}건</small></h3></span>
        <span class="chev">${icon.chevronRight}</span>
      </button>
    </section>`;
}

register('detail', {
  bg: 'screen',
  render: () => {
    const abnormal = state.vitals.items.filter((v) => v.flag).length;
    return `
    ${header({ title: '환자상세', left: 'back', right: 'menu' })}
    <div class="screen-body scroll detail">
      ${aiBarButton()}
      ${patientInfoCard()}
      <section class="dcard allergy">
        <h3 class="dcard-title">${icon.allergy}<span>약물이상반응</span><small>(Allergy)</small></h3>
        <div class="pills">${pills(PATIENT.allergies, ALLERGY_KO)}</div>
      </section>
      <section class="dcard infection">
        <h3 class="dcard-title">${icon.infection}<span>감염정보</span><small>(Infection)</small></h3>
        <div class="pills">${pills(PATIENT.infections, INFECTION_KO)}</div>
      </section>
      ${prnCard()}
      <section class="dcard vitals">
        <div class="dcard-head"><h3 class="dcard-title">활력징후</h3>${abnormal ? `<span class="gchip green"><span>이상징후 ${abnormal}건</span></span>` : ''}</div>
        <div class="vrow-list">${state.vitals.items.map(vitalRow).join('')}</div>
        <p class="dcard-meta vmeta">${icon.alarmOutline}<b>${measuredAt()}</b><i></i>${state.vitals.who}</p>
        ${state.vhistOpen ? trendCard() : ''}
        <button class="vhist-toggle" data-act="vitals-more" aria-expanded="${state.vhistOpen}">${
          state.vhistOpen ? '트렌드 접기' : '트렌드 보기'
        }<span class="chev">${state.vhistOpen ? icon.arrowUp : icon.arrowDown}</span></button>
      </section>
      ${mediaCard()}
      ${memoLinkRow()}
      ${planLinkRow()}
    </div>`;
  },
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => confirmReset('menu'),
    voice: () => {
      state.voice.origin = 'detail';
      go('voice', { step: 'record' });
    },
    // 임상관찰기록: 기본 = 최종 측정 · 트렌드 보기 = 항목별 과거 3일 그래프
    'vitals-more': () => {
      state.vhistOpen = !state.vhistOpen;
      rerender();
    },
    // 멀티미디어: 카드 머리 → 상세화면(mlist, 전체 목록 + 추가) · 항목 보기 / 메모 수정 / 삭제는 그대로 여기서도 가능
    'media-list': () => openMediaList(),
    'media-open': (t) => openMediaViewer(t.dataset.id),
    // 음성간호메모 · 금일 처방 플랜: 카드 머리 → 전체화면(탭 포함, 2026-11-30 Figma 반영)
    'open-memo': () => go('vpatient'),
    'open-plan': () => go('plan'),
  },
});
