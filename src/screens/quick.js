// 숏컷/스캔 (AI 커맨드바 + → 스캔, 또는 스캔 처리가 없는 화면에서 PDA 스캔 버튼) — 2026-12-10 순서도 반영.
// 앱은 간호사가 무슨 업무를 할지 모른다: 처음 찍은 바코드 종류로 다음 업무가 정해진다.
//   A. 환자 팔찌 → 오더 정보 확인 (qorder: 환자카드 + 오늘 남은 투약 · 채혈 · 수혈 오더) → 다음에 찍은 약봉투 · 채혈관 ·
//      혈액팩이 업무를 정함 → 그 업무의 단독 화면 (팔찌 · 라벨 둘 다 확인된 상태) → 수행 완료.
//      활력징후 · 환자상세는 오더 정보 화면 아래 버튼으로 남겨 둠 (예전 업무 선택 시트 대신).
//   B. 약봉투 · 채혈관 · 혈액팩 → 그 업무의 단독 화면 (라벨의 환자 · 오더 확인, 팔찌 스캔 요청) → 환자 팔찌 → 수행 완료.
//      채혈관 먼저는 이 흐름에서만 허용 ('채혈하기' 메뉴는 지금처럼 환자 먼저).
// 업무를 마치거나 (완료 → 확인) 환자정보를 초기화하면 늘 이 스캔 화면으로 돌아온다 (state.origin = 'scan').
import { register, go, pop, rerender, currentScreen } from '../router.js';
import { header, button, statusBlock, patientCard, medList, resetBar, toast, openDialog, closeSheet } from '../ui.js';
import { icon } from '../icons.js';
import { PATIENTS, DEFAULT_PID, patientByCode, patientById, fullName } from '../patients.js';
import { state, resetPatient, resetWork, selectPatient, taskStatus, trfUnits, unitStatus } from '../state.js';
import { handleMedScan, openMedDialog, openScanSim, patientSims, firstOrder, otherDrugSim, confirmReset, openNoOrders, FAIL_SIM } from './med.js';
import { handleWorkScan, tubeFirst, tubeMismatch, bldList, trfList } from './work.js';
import { quickMotherScan } from './mother.js';

const norm = (code) => String(code ?? '').trim().toUpperCase();

/** Which work a non-wristband barcode belongs to: { kind: med | bld | trf, pid }. */
function labelOwner(c) {
  for (const p of PATIENTS) {
    const s = state.pt[p.id];
    if (s.orders.some((o) => o.code === c)) return { kind: 'med', pid: p.id };
    if (s.work.bld.orders.some((o) => o.code === c || o.specimen === c)) return { kind: 'bld', pid: p.id };
    if (s.work.trf.orders.some((o) => o.code === c || o.units.includes(c))) return { kind: 'trf', pid: p.id };
  }
  return null;
}

/** 숏컷/스캔 화면이 받은 첫 바코드. */
export function quickScan(code) {
  const c = norm(code);
  if (!c || c === '#FAIL') return openMedDialog('fail');
  resetPatient();
  resetWork();
  state.origin = 'scan'; // 스캔으로 시작한 업무: 완료 후 · 초기화 후 이 스캔 화면
  if (quickMotherScan(c)) return; // v2.7.0: 산모 팔찌 · 신생아 팔찌 · 모유 라벨
  const p = patientByCode(c);
  const label = p ? null : labelOwner(c);
  // a wristband (any other label stands for the selected patient, so the demo always moves on)
  if (p || !label) return openOrders(p?.id || state.pid);
  if (label.kind === 'med') return handleMedScan(c); // 약봉투 먼저 → 투약하기 (팔찌 스캔 요청)
  if (label.kind === 'trf') return handleWorkScan('trf', c); // 혈액팩 먼저 → 수혈하기 (팔찌 스캔 요청)
  tubeFirst(c); // 채혈관 먼저 → 채혈하기 (팔찌 스캔 요청)
}

/** PDA 스캔 버튼을 스캔 처리가 없는 화면 (환자허브 · 메뉴 · 환자상세 …)에서 누름 = 숏컷/스캔 (main.js). */
export function startQuickScan(code) {
  go('qscan');
  quickScan(code);
}

function quickSims() {
  const at = (id) => state.pt[id];
  const kim = DEFAULT_PID;
  return [
    ...patientSims(),
    { label: `약봉투 · 김철수 · ${at(kim).orders[0].name}`, code: at(kim).orders[0].code },
    { label: `채혈관 · 문가은 · ${at('21033456').work.bld.orders[0].name}`, code: at('21033456').work.bld.orders[0].code },
    { label: `혈액팩 · 정민호 · ${at('20812233').work.trf.orders[0].name}`, code: at('20812233').work.trf.orders[0].code },
    FAIL_SIM,
  ];
}

register('qscan', {
  bg: 'screen',
  render: () => `
    ${header({ title: '스캔', left: 'back', right: 'menu' })}
    <div class="screen-body center-status">
      <span class="spacer" style="flex-grow: 206"></span>
      ${statusBlock({ img: 'scan', title: '바코드 스캔', desc: '환자 팔찌 또는 약봉투·채혈관·혈액팩 바코드를\nPDA 레이저로 스캔하세요.' })}
      <span class="spacer" style="flex-grow: 261"></span>
    </div>
    <div class="screen-foot">${button('스캔하기', 'scan', { long: 'scan-sim' })}</div>`,
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => go('navmenu'),
    // the PDA scan button reads the demo patient's wristband (long press: any sample barcode)
    scan: () => quickScan(patientById(DEFAULT_PID).barcode),
    'scan-sim': () => openScanSim(quickSims(), quickScan),
  },
  onScan: (code) => quickScan(code),
});

/* ---------------- 오더 정보 확인 (경로 A: 환자 팔찌 먼저) ---------------- */
const ORDER_KINDS = ['med', 'bld', 'trf'];
/** 오늘 수행할 오더가 남은 업무 (순서도 순서: 투약 · 채혈 · 수혈). */
const openKinds = (pid = state.pid) => ORDER_KINDS.filter((k) => taskStatus(k, pid).ok);

/** 팔찌로 확인한 환자의 오더 정보 화면 (다른 환자 팔찌면 그 환자로 덮어씀). */
function openOrders(pid) {
  const switched = selectPatient(pid);
  if (!openKinds().length) {
    return openDialog(
      { title: '수행할 오더 없음', desc: `${patientById(pid).name} 환자에게 오늘 수행할\n투약 · 채혈 · 수혈 오더가 없습니다.\n환자를 다시 확인해 주세요.` },
      { ok: () => closeSheet() },
    );
  }
  if (currentScreen()?.name === 'qorder') {
    rerender();
    if (switched) toast(`${fullName(patientById(pid))} 환자가 확인되었습니다.`);
    return;
  }
  go('qorder');
}

/** 업무별 오더 목록 (조회 전용 — 수행 화면과 같은 카드). */
function orderSection(k) {
  if (k === 'med') return medList({ chips: false, orders: state.orders.filter((o) => o.now) });
  return k === 'bld' ? bldList(false) : trfList(false);
}

/** 스캔하기 버튼 (PDA가 읽을 다음 라벨): 순서도 순서로 첫 업무의 라벨. */
function defaultLabel() {
  const k = openKinds()[0];
  if (k === 'med') return firstOrder().code;
  if (k === 'bld') return state.work.bld.orders[0].code;
  if (k === 'trf') return trfUnits().find(({ unit }) => unitStatus(unit) === 'wait')?.unit || state.work.trf.orders[0].code;
  return null;
}

/** 길게 누르기: 이 환자의 약봉투 · 채혈관 · 혈액팩, 다른 환자의 라벨 (불일치), 다른 환자 팔찌, 인식 실패. */
function orderSims() {
  const kinds = openKinds();
  const items = [];
  if (kinds.includes('med')) items.push({ label: `약봉투 · ${firstOrder().name}`, code: firstOrder().code });
  if (kinds.includes('bld')) state.work.bld.orders.forEach((o) => items.push({ label: `채혈관 · ${o.name}`, code: o.code }));
  if (kinds.includes('trf')) {
    const bag = trfUnits().find(({ unit }) => unitStatus(unit) === 'wait');
    if (bag) items.push({ label: `혈액팩 (혈액번호) · ${bag.unit} · ${bag.o.name}`, code: bag.unit });
  }
  const other = otherDrugSim();
  items.push({ label: other.label.replace('처방 바코드', '약봉투'), code: other.code });
  return [...items, ...patientSims().filter((x) => x.code !== patientById(state.pid).barcode), FAIL_SIM];
}

/** 오더 정보 화면에서 찍은 바코드: 라벨이 업무를 정하고, 그 업무 화면은 팔찌 · 라벨 둘 다 확인된 상태로 열린다. */
function orderScan(code) {
  const c = norm(code);
  if (!c || c === '#FAIL') return openMedDialog('fail');
  const p = patientByCode(c);
  if (p) return p.id === state.pid ? toast('이미 확인된 환자입니다.') : openOrders(p.id);
  const label = labelOwner(c);
  if (!label) {
    if (/^[DBT]\d|9999$/.test(c)) return openMedDialog('mismatch');
    const next = defaultLabel(); // any other label stands for the next one, so the demo always moves on
    return next ? orderScan(next) : toast('약봉투 · 채혈관 · 혈액팩 바코드를 스캔해 주세요.');
  }
  if (label.pid !== state.pid) return label.kind === 'bld' ? tubeMismatch() : openMedDialog('mismatch');
  if (!taskStatus(label.kind).ok) return openNoOrders(label.kind);
  if (label.kind === 'med') {
    state.scan.patient = true;
    return handleMedScan(c);
  }
  state.work[label.kind].scan.patient = true;
  handleWorkScan(label.kind, c);
}

register('qorder', {
  bg: 'screen',
  render: () => `
    ${header({ title: '오더 정보 확인', left: 'back', right: 'menu' })}${resetBar()}
    <div class="screen-body scroll task-w qorder">
      <div class="task-top">${patientCard({ prn: state.orders.some((o) => o.prn), confirmed: true })}</div>
      <p class="tube-hint">${icon.error}<span>약봉투·채혈관·혈액팩을 스캔하면 업무가 시작됩니다.</span></p>
      ${openKinds().map(orderSection).join('')}
      <div class="qorder-links">
        ${button('활력징후', 'q-vital', { line: true })}
        ${button('환자상세', 'patient-detail', { line: true })}
      </div>
      <div class="sticky-foot">${button('스캔하기', 'scan', { long: 'scan-sim' })}</div>
    </div>`,
  actions: {
    // 뒤로가기 · 초기화 → 환자정보 초기화 팝업 → 스캔 화면 · 메뉴 → 햄버거메뉴
    'hdr-back': () => confirmReset('hub'),
    'hdr-menu': () => confirmReset('menu'),
    'reset-scan': () => confirmReset('hub'),
    'patient-detail': () => go('detail'),
    'prn-info': () => openMedDialog('prn'),
    // 활력징후: 팔찌는 이미 확인됨 → 측정 화면
    'q-vital': () => handleWorkScan('vital', patientById(state.pid).barcode),
    scan: () => {
      const next = defaultLabel();
      if (!next) return toast('수행할 오더가 없습니다.');
      orderScan(next);
    },
    'scan-sim': () => openScanSim(orderSims(), orderScan),
  },
  onBack: () => {
    confirmReset('hub');
    return true;
  },
  onScan: (code) => orderScan(code),
});
