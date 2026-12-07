// 채혈하기 (neo-bld) · 수혈하기 (neo-trf) · 활력징후 (neo-vital) — SSol design, phase 2.
// 채혈하기 runs in a fixed order: 환자 바코드 → 채혈관 바코드 (one per 채혈 오더; with 2+ orders the button asks for
// '다른 채혈관 바코드 스캔') → 채혈 확인 → 채혈 완료 → 종료 (환자허브).
// 수혈하기: common-scan-01 → 환자 팔찌 → 수혈하기 목록 at once (every 출고된 수혈 오더, no 처방 스캔 step). A blood bag carries
// two barcodes — 혈액번호 and 혈액제제 — scanned in either order; once they pair up, that 혈액번호 is '확인' (a wrong pair is
// 불일치). Every 혈액팩 has its own card (2026-11-23: 대기 · 제제 스캔 · 확인 · 수혈 시작 · 15분 체크 · 중단); only confirmed
// bags are given, one at a time: 수행하기 → 1차 · 2차 인증 (once per 항목) → 수혈 시작 기록 (transfuse.js; 종료 시각 없음,
// 15분 뒤 체크 알람). The same 항목's later bags need only their 혈액번호 and no new 이중 인증; another 항목 starts over with
// two barcodes and its own check. A bag scanned before the wristband still shows the list with the '환자 스캔' warning.
// 활력징후 needs only the patient scan; its task edits SBP·DBP·PR·RR·BT·SpO2 (직접 · 음성 · 모니터 사진 입력, 빈 칸이
// 있어도 저장) and saves them to the 임상관찰기록.
// 업무 완료 → 확인 (2026-11-23): 환자허브에서 환자를 골라 시작한 업무는 환자허브로, 업무 메뉴 · 퀵메뉴 · 스캔으로 시작한
// 업무는 그 업무의 바코드 스캔 화면으로 돌아갑니다 (state.origin).
// 환자허브 (긴급 카드 · MY환자 업무 선택 · AI 커맨드바에 환자 이름) opens the chosen patient's work at once, like 투약
// (2026-11-23): 환자정보 비활성 + 업무 내용 흐리게 → 환자 팔찌 스캔 → 환자정보 활성 (✓ 환자 확인) → 업무 수행.
// Without a chosen patient (메뉴 · 퀵메뉴 · AI 커맨드바 '채혈') the 바코드 스캔 screen comes first, as before.
// Every flow works for the six sample patients: a wristband selects that patient, 채혈관/혈액 barcodes belong to one
// patient (another patient's label is 불일치), and a patient without that order gets '수행할 오더 없음'.
import { register, go, replace, backTo, rerender } from '../router.js';
import {
  header, button, aiButton, aiBarButton, AI_BAR_ACTIONS, statusBlock, doneCards, donePatientCard, doneTaskCard, patientCard, patientLine, badge, esc, toast, openSheet, closeSheet, openDialog, asset3d, resetBar, medList,
} from '../ui.js';
import { icon } from '../icons.js';
import { patientTitle, PATIENT, NURSE, DEMO_DATE, VITAL_STEP, bloodType, doneAt, doneWho } from '../data.js';
import { PATIENTS, DEFAULT_PID, patientByCode } from '../patients.js';
import {
  state, resetWork, resetPatient, selectPatient, completeTask, taskStatus, trfUnits, unitStatus, trfNext, trfLeft, recordVitals, pendingOrders, commitAdministration,
  careChainStart,
} from '../state.js';
import {
  openMedDialog, confirmReset, confirmMedScanReset, startCheck, openNoOrders, openScanSim, patientSims, FAIL_SIM, handleMedScan, medBody, administerMed, hamPending,
  openTimeSheet, openStatusSheet, openExcludeSheet, undoExclude, firstOrder, drugSim, otherDrugSim,
} from './med.js';
import { flagOf, startCamera, openPhotoSheet } from './vitals.js';
import { startBag, openCheck } from './transfuse.js';
import { voiceButton, openVoiceInput, flashVoiced } from '../vvoice.js';
import { feedback } from '../feedback.js';
import { closeSwipes } from '../swipe.js';

export const KINDS = {
  bld: { title: '채혈하기', list: '채혈하기', action: '채혈수행' },
  trf: { title: '수혈하기', list: '수혈하기', action: '수행하기' },
  vital: { title: '활력징후', green: true, patientOnly: true },
};
const themeBg = (kind) => (KINDS[kind]?.green ? 'green' : 'screen');

/* ---------------- scan handling ---------------- */
/** Which patient a 채혈관 (code · 검체번호) or 혈액 제제 (code · 혈액번호) barcode belongs to. */
const workOwner = (kind, c) =>
  PATIENTS.find((p) => state.pt[p.id].work[kind].orders.some((o) => o.code === c || o.specimen === c || o.units?.includes(c)))?.id;

/** Applies a scan to 채혈 · 수혈 · 활력징후. */
export function handleWorkScan(kind, code) {
  const c = String(code).trim().toUpperCase();
  if (!c || c === '#FAIL') return openMedDialog('fail');
  const p = patientByCode(c);
  if (kind === 'bld') return handleBloodScan(c, p);
  if (/9999$/.test(c)) return openMedDialog('mismatch');
  if (KINDS[kind].patientOnly) {
    // any badge on the wristband identifies the patient (an unknown label stands for the selected one)
    const id = p?.id || state.pid;
    if (state.work.vital.scan.patient && id === state.pid && document.querySelector('.scr-vital')) return toast('이미 확인된 환자입니다.');
    selectPatient(id);
    state.work.vital.scan.patient = true;
    state.work.vital.values = null;
    // 측정 시간 = 지금 (분 단위까지 바꿀 수 있음); screenshots keep the design's 17:00
    if (!document.documentElement.classList.contains('shot')) state.work.vital.time = nowHHMM();
    return replace('vital', {}, 'fade');
  }
  if (p) return workPatient(kind, p.id);
  // 수혈: a 혈액번호 or 혈액제제 label; any other label fills the next missing step so the demo always moves forward
  const owner = workOwner(kind, c);
  if (owner || state.work[kind].scan.patient || /^T\d+/.test(c)) return trfScan(c, owner || state.pid);
  return workPatient(kind, state.pid);
}

function workPatient(kind, id) {
  // 처방 우선 스캔: the wristband must be the prescription's patient
  const w = state.work[kind];
  if (w.scan.drug && !w.scan.patient && id !== state.pid) return openMedDialog('mismatch');
  selectPatient(id); // 다른 환자 스캔 → (안내 없이) 덮어쓰기
  if (!taskStatus(kind).ok) return openNoOrders(kind);
  state.work[kind].scan.patient = true;
  showWork(kind);
}

/* ---------------- 수혈: 혈액백 = 혈액번호 + 혈액제제 바코드 ---------------- */
const orderOfUnit = (unit) => state.work.trf.orders.find((o) => o.units.includes(unit));
const bagName = (o) => (/red/i.test(o.name) ? 'Red Cell' : /white/i.test(o.name) ? 'White Cell' : o.name);

/** A 혈액번호 or 혈액제제 barcode of `owner`'s blood (unknown labels stand for the barcode the bag still needs). */
function trfScan(c, owner) {
  const w0 = state.work.trf;
  if (w0.scan.patient && owner !== state.pid) return openMedDialog('mismatch');
  selectPatient(owner); // a bag scanned first names its patient
  if (!taskStatus('trf').ok) return openNoOrders('trf');
  const w = state.work.trf;
  let unit = trfUnits().some((x) => x.unit === c) ? c : null;
  let code = w.orders.some((o) => o.code === c) ? c : null;
  if (!unit && !code) {
    if (w.pend?.unit) code = orderOfUnit(w.pend.unit).code;
    else unit = nextWaiting(w.pend?.code)?.unit || null;
    if (!unit && !code) return toast('확인할 혈액백이 없습니다.');
  }
  if (unit) {
    const st = w.bags[unit];
    if (st === 'start') return toast('이미 수혈을 시작한 혈액입니다.');
    if (st === 'stop') return toast('수혈을 중단한 혈액입니다.');
    if (st === 'ok') return toast('이미 확인된 혈액백입니다.');
    if (w.pend?.code) return w.pend.code === orderOfUnit(unit).code ? confirmBag(unit) : pairMismatch();
    // the 항목 is already double-checked (its first bag): a later bag needs only its 혈액번호
    if (w.checked[orderOfUnit(unit).id]) return confirmBag(unit);
    w.pend = { unit }; // (a 혈액번호 read again replaces the earlier one)
    return scanned('혈액번호를 확인했습니다. 같은 혈액백의 혈액제제 바코드를 스캔해 주세요.');
  }
  if (w.pend?.unit) return orderOfUnit(w.pend.unit).code === code ? confirmBag(w.pend.unit) : pairMismatch();
  if (!nextWaiting(code)) return toast('이 혈액제제의 혈액백은 모두 확인되었습니다.');
  w.pend = { code };
  scanned('혈액제제를 확인했습니다. 같은 혈액백의 혈액번호를 스캔해 주세요.');
}

/** The next 대기 bag (of the 혈액제제 `code`, else the focused order first). */
function nextWaiting(code) {
  const waiting = trfUnits().filter(({ unit }) => unitStatus(unit) === 'wait' || unitStatus(unit) === 'half');
  if (code) return waiting.find((x) => x.o.code === code);
  return waiting.find((x) => x.o.focus) || waiting[0];
}

function scanned(msg) {
  state.work.trf.scan.drug = true;
  showWork('trf');
  toast(msg);
}

function confirmBag(unit) {
  const w = state.work.trf;
  w.bags[unit] = 'ok';
  w.pend = null;
  w.scan.drug = true;
  showWork('trf');
  feedback('ok');
  toast(`혈액백(${unit})이 확인되었습니다.`);
}

function pairMismatch() {
  state.work.trf.pend = null;
  showWork('trf');
  openDialog(
    { title: '혈액번호/혈액제제 불일치', desc: '혈액번호와 혈액제제가 같은 혈액백이 아닙니다.\n같은 혈액백의 두 바코드를 다시 스캔해 주세요.' },
    { ok: () => closeSheet() },
  );
}

/** The barcode the PDA scan button reads next: the half-scanned bag's other label, else the next 대기 bag's 혈액번호. */
function nextBagCode() {
  const w = state.work.trf;
  if (w.pend?.unit) return orderOfUnit(w.pend.unit).code;
  return nextWaiting(w.pend?.code)?.unit;
}

function showWork(kind) {
  // care3(투약/채혈/수혈 통합)에 채혈·수혈 목록이 끼워져 있을 때는 그 화면을 다시 그린다(별도 'wtask' 화면으로 가지 않음).
  if (document.querySelector('.scr-wtask') || document.querySelector('.scr-care3')) return rerender();
  replace('wtask', { kind }, 'fade');
}

/* ---------------- 채혈하기: 환자 → 채혈관 (×오더 수) → 채혈 확인 ---------------- */
const bloodDone = () => state.work.bld.tubes.length;
const bloodLeft = () => state.work.bld.orders.filter((o) => !state.work.bld.tubes.includes(o.id));

function handleBloodScan(c, p) {
  if (p) {
    if (state.work.bld.scan.patient && p.id === state.pid) return toast('환자 바코드가 이미 확인되었습니다.');
    selectPatient(p.id); // 다른 환자 → (안내 없이) 덮어쓰기, 확인한 채혈관도 초기화
    if (!taskStatus('bld').ok) return openNoOrders('bld');
    state.work.bld.scan.patient = true;
    state.work.bld.tubes = [];
    return showWork('bld');
  }
  const w = state.work.bld;
  if (!w.scan.patient) {
    return openDialog(
      { title: '환자 스캔 필요', desc: '채혈관보다 환자 바코드를 먼저 스캔해 주세요.\n환자 확인 후 채혈관 바코드를 스캔합니다.' },
      { ok: () => closeSheet() },
    );
  }
  const owner = workOwner('bld', c);
  if (/9999$/.test(c) || (owner && owner !== state.pid)) {
    return openDialog(
      { title: '환자/채혈관 불일치', desc: '환자와 채혈관이 일치하지 않습니다.\n환자 및 채혈관 바코드를 다시 확인해 주세요.' },
      { ok: () => closeSheet() },
    );
  }
  // a known 채혈관 (or its 검체번호); any other label stands for the next tube in the demo
  const o = w.orders.find((x) => x.code === c || x.specimen === c) || bloodLeft()[0];
  if (!o || w.tubes.includes(o.id)) return toast('이미 확인된 채혈관입니다.');
  w.tubes.push(o.id);
  rerender();
  const left = bloodLeft().length;
  toast(left ? `${o.name} 채혈관이 확인되었습니다. 다른 채혈관을 스캔해 주세요.` : '모든 채혈관이 확인되었습니다.');
}

function bloodCard(o) {
  const ok = state.work.bld.tubes.includes(o.id);
  return `
    <div class="wcard tube${ok ? ' ok' : ''}">
      <p class="wcard-name">${esc(o.name)}<span class="tube-st">${ok ? `${icon.check}확인` : '스캔 대기'}</span></p>
      <p class="wcard-line">검체번호 : ${o.specimen}<i></i>검체상세 : ${esc(o.detail)}</p>
      <p class="wcard-sub">발행처 : ${o.issuer}<i></i>발행시간 : ${o.issued}</p>
      <div class="trow now"><span class="l"><span class="alarm-pill">${icon.alarmFill}<span>${o.now.time} </span></span></span><span class="who">${esc(o.now.who)}</span></div>
    </div>`;
}

/** 채혈관 목록 (medlist-head + wcards) — 'wtask'(bld) 화면과 care3(투약/채혈/수혈 통합)가 함께 쓴다. */
function bldList(interactive) {
  const w = state.work.bld;
  const n = w.orders.length;
  const done = bloodDone();
  const hint =
    done === 0 ? '채혈관 바코드를 스캔해 주세요.' : done < n ? '다른 채혈관 바코드를 스캔해 주세요.' : '모든 채혈관이 확인되었습니다. 채혈 확인을 눌러 주세요.';
  return `
    <div class="medlist wlist">
      <div class="medlist-head"><span class="l"><span class="medlist-title gtext">채혈하기</span></span>${badge(`채혈관 ${done}/${n}`, 'count-grad')}</div>
      ${interactive ? `<p class="tube-hint${done === n ? ' all' : ''}">${done === n ? icon.checkCircle : icon.error}<span>${hint}</span></p>` : ''}
      <div class="wcards">${w.orders.map(bloodCard).join('')}</div>
    </div>`;
}

/**
 * 채혈 확인 버튼 옆에도 스캔 버튼을 항상 함께 둔다(스마트폰은 하드웨어 스캔 버튼이 없음, 2026-11-27 요청).
 * 수행 버튼과 나란히 놓일 땐 다른 화면(수혈하기 '혈액 스캔')과 같은 짧은 이름 + 같은 배경색(다른 수행 버튼과 통일)을 쓴다.
 * `hideScan`(care3에 투약/채혈/수혈이 2개 이상 함께 열렸을 때, 2026-11-30 요청): 업무마다 스캔 버튼을 두지 않고
 * 공용 스캔 버튼 하나만 쓰므로, 이 스캔 버튼은 빼고 수행 가능한 액션 버튼만 남긴다.
 * `hidePerform`(2026-12-01 요청): 투약·수혈도 함께 준비돼 하나의 '일괄 수행' 버튼으로 합쳐질 때, 이 버튼도 뺀다.
 */
function bldFoot(hideScan = false, hidePerform = false) {
  const n = state.work.bld.orders.length;
  const done = bloodDone();
  const scanBtn = (paired) => (hideScan ? '' : button(paired ? '채혈관 스캔' : done === 0 ? '채혈관 바코드 스캔' : '다른 채혈관 바코드 스캔', 'scan-tube', { long: 'scan-sim-tube' }));
  if (done === n) {
    const scan = scanBtn(true);
    const perform = hidePerform ? '' : button('채혈 확인', 'blood-confirm', { cta: true });
    const foot = scan + perform;
    return foot ? `<div class="sticky-foot${scan && perform ? ' two-btns' : ''}">${foot}</div>` : '';
  }
  const scan = scanBtn(false);
  return scan ? `<div class="sticky-foot">${scan}</div>` : '';
}

function bloodTask() {
  const w = state.work.bld;
  const prn = state.orders.some((o) => o.prn);
  if (!w.scan.patient) {
    // a chosen patient: 환자정보 비활성 and the 채혈관 dim until the wristband is scanned
    return `${header({ title: KINDS.bld.title, left: 'back', right: 'menu' })}${resetBar()}
      <div class="screen-body scroll task-w task-lock">
        <div class="task-top">${aiButton()}${lockHint('이어서 채혈관 바코드를 스캔합니다.')}${patientCard({ prn, locked: true })}</div>
        ${bldList(false)}
        ${scanPatientButton()}
      </div>`;
  }
  return `${header({ title: KINDS.bld.title, left: 'back', right: 'menu' })}${resetBar()}
    <div class="screen-body scroll task-w">
      <div class="task-top">${aiBarButton()}${patientCard({ prn, confirmed: true })}</div>
      ${bldList(true)}
      ${bldFoot()}
    </div>`;
}

/* ---------------- scan simulation (long-press) ---------------- */
const tubeSims = (id = state.pid) => state.pt[id].work.bld.orders.map((o) => ({ label: `채혈관 · ${o.name}`, code: o.code }));
function productSim(id = state.pid) {
  const os = state.pt[id].work.trf.orders;
  const o = os.find((x) => x.focus) || os[0];
  return o && { label: `혈액 제제 · ${o.name}`, code: o.code };
}
const otherPatient = (has) => PATIENTS.find((p) => p.id !== state.pid && has(state.pt[p.id]));

/** Barcodes the PDA could read at this step: wristbands of every sample patient, this patient's labels, another patient's label. */
function simItems(kind, step) {
  if (KINDS[kind].patientOnly) return [...patientSims(), FAIL_SIM];
  if (kind === 'bld') {
    if (step !== 'tube') return [...patientSims(), tubeSims()[0], FAIL_SIM].filter(Boolean);
    const other = otherPatient((s) => s.work.bld.orders.length);
    return [...tubeSims(), other && { label: `다른 환자의 채혈관 · ${other.name}`, code: tubeSims(other.id)[0].code }, FAIL_SIM].filter(Boolean);
  }
  if (step === 'bag') return bagSims();
  const unit = trfUnits()[0];
  return [...patientSims(), unit && { label: `혈액번호 · ${unit.unit}`, code: unit.unit }, productSim(), FAIL_SIM].filter(Boolean);
}
const openSim = (kind, step) => openScanSim(simItems(kind, step), (code) => handleWorkScan(kind, code));

/** 혈액 스캔 (long-press): this bag's other label, the next bags, a 혈액제제 of another product, another patient's blood. */
function bagSims() {
  const w = state.work.trf;
  const waiting = trfUnits().filter(({ unit }) => !w.bags[unit] && w.pend?.unit !== unit);
  const items = [];
  if (w.pend?.unit) {
    const o = orderOfUnit(w.pend.unit);
    items.push({ label: `혈액제제 · ${bagName(o)} (같은 혈액백)`, code: o.code });
    const diff = w.orders.find((x) => x.code !== o.code);
    if (diff) items.push({ label: `혈액제제 · ${bagName(diff)} (다른 제제)`, code: diff.code });
  } else if (w.pend?.code) {
    waiting.filter((x) => x.o.code === w.pend.code).slice(0, 3).forEach((x) => items.push({ label: `혈액번호 · ${x.unit} (같은 제제)`, code: x.unit }));
    const diff = waiting.find((x) => x.o.code !== w.pend.code);
    if (diff) items.push({ label: `혈액번호 · ${diff.unit} (다른 제제)`, code: diff.unit });
  } else {
    waiting.slice(0, 4).forEach((x) => items.push({ label: `혈액번호 · ${x.unit} · ${bagName(x.o)}`, code: x.unit }));
    w.orders.forEach((o) => items.push({ label: `혈액제제 · ${bagName(o)}`, code: o.code }));
  }
  const other = otherPatient((s) => s.work.trf.orders.length);
  if (other) items.push({ label: `다른 환자의 혈액 · ${other.name}`, code: state.pt[other.id].work.trf.orders[0].units[0] });
  return [...items, FAIL_SIM];
}

/* ---------------- common-scan-01 ---------------- */
register('wscan', {
  bg: ({ kind }) => themeBg(kind),
  render: ({ kind }) => `
    ${header({ title: KINDS[kind].title, left: 'back', right: 'menu' })}
    <div class="screen-body center-status">
      <span class="spacer" style="flex-grow: 206"></span>
      ${statusBlock({
        img: KINDS[kind].green ? 'scan-green' : 'scan',
        title: '바코드 스캔',
        // 채혈하기 always starts with the patient's wristband
        desc: kind === 'bld' ? '채혈할 환자의 팔찌 바코드를\nPDA 레이저로 스캔하세요.' : '환자 또는 처방 정보의 RFID 바코드를\nPDA 레이저로 스캔하세요.',
      })}
      <span class="spacer" style="flex-grow: 261"></span>
    </div>
    <div class="screen-foot">${button('스캔하기', 'scan', { long: 'scan-sim' })}</div>`,
  actions: {
    'hdr-back': () => confirmReset('hub'),
    'hdr-menu': () => confirmReset('menu'),
    // the selected patient's wristband (긴급 처리 업무 · MY환자 에서 고른 환자, 메뉴에서 시작하면 김철수)
    scan: (t, { kind }) => handleWorkScan(kind, PATIENT.barcode),
    'scan-sim': (t, { kind }) => openSim(kind),
  },
  onBack: () => {
    confirmReset('hub');
    return true;
  },
  onScan: (code, { kind }) => handleWorkScan(kind, code),
});

/**
 * Opens a work flow. `pid` = a patient chosen on the 환자허브 (or named in the AI 커맨드바): their 업무 화면 at once with
 * 환자정보 비활성, activated by the wristband scan. Without one (메뉴 · 퀵메뉴) the 바코드 스캔 screen comes first.
 */
export function startWork(kind, pid) {
  selectPatient(pid || DEFAULT_PID);
  resetWork();
  state.origin = pid ? 'hub' : 'menu'; // 완료 후 돌아갈 곳
  if (!pid) return go('wscan', { kind });
  if (!taskStatus(kind).ok) return openNoOrders(kind);
  go(kind === 'vital' ? 'vital' : 'wtask', { kind });
}

/** 팔찌 스캔 전 안내 (투약과 같은 문구) and the button that scans the chosen patient's wristband. */
const lockHint = (next) =>
  `<p class="tube-hint lock-hint">${icon.error}<span>환자 팔찌를 스캔하면 환자정보가 활성화됩니다. ${next}</span></p>`;
const scanPatientButton = () => `<div class="sticky-foot">${button('환자 팔찌 스캔', 'scan-patient', { long: 'scan-sim-patient' })}</div>`;

/* ---------------- 채혈하기 · 수혈하기 task (no 플랜 / 실시간: removed on request) ---------------- */

/**
 * A 혈액팩's state on its card: [class, tag, line]. 대기 · 제제 스캔 · 확인 → 수혈 시작 (15분 체크 예정 · 필요 · 완료) · 중단.
 * The end of a bag is not recorded (2026-11-23), so a started bag stays '수혈 시작'.
 */
function bagState(unit) {
  const w = state.work.trf;
  const st = unitStatus(unit);
  if (st === 'wait') return ['wait', '대기', w.checked[orderOfUnit(unit).id] ? '혈액번호를 스캔해 주세요.' : '혈액번호와 혈액제제 바코드를 스캔해 주세요.'];
  if (st === 'half') return ['half', '제제 스캔', '같은 혈액백의 혈액제제 바코드를 스캔해 주세요.'];
  if (st === 'ok') return ['ok', '확인', '수행하기를 누르면 수혈을 시작합니다.'];
  const r = w.runs[unit] || { at: '--:--', chkAt: '--:--', due: Infinity };
  if (st === 'stop') return ['stop', '중단', `시작 ${r.at} · 중단 ${r.stop?.at || r.chkAt} · ${r.stop?.reason || ''}`];
  if (r.chk) return ['start', '수혈 시작', `시작 ${r.at} · 15분 체크 ${r.chk.at} 이상 없음`];
  if (r.due <= Date.now()) return ['due', '수혈 시작', `시작 ${r.at} · 15분 체크 필요`];
  return ['start', '수혈 시작', `시작 ${r.at} · 15분 체크 ${r.chkAt} 예정`];
}

/** One card per 혈액팩 (혈액번호): product · n/m 단위 · 혈액번호 · 혈액형 · 용량, and its state. */
function bagCard({ unit, o }, i, n) {
  const [cls, tag, line] = bagState(unit);
  const mark = ['ok', 'start', 'due'].includes(cls) ? icon.check : cls === 'stop' ? icon.error : '';
  return `
    <div class="wcard trf bag ${cls}" data-unit="${unit}">
      <p class="wcard-name">${esc(o.name)}<img class="warn" src="${asset3d('warning-red')}" alt="고위험">${badge(`${i + 1}/${n} 단위`, 'count-grad')}</p>
      <p class="wcard-line">혈액번호 <b>${unit}</b><i></i><b class="abo">혈액형 : ${bloodType(o)}</b><i></i>${o.volume}ml</p>
      <p class="wcard-sub">발행처 : ${o.issuer}<i></i>발행시간 : ${o.issued}</p>
      <div class="bag-st"><span class="tag">${mark}${tag}</span><span class="txt">${esc(line)}</span>${
        cls === 'due' ? `<button class="bag-chk" data-act="trf-check" data-unit="${unit}">체크하기</button>` : ''
      }</div>
    </div>`;
}

/** What the nurse scans next. */
function trfHint() {
  const w = state.work.trf;
  if (!trfLeft().length) return [true, '남은 혈액팩이 없습니다.'];
  if (w.pend?.unit) return [false, `혈액번호 ${w.pend.unit} 확인 · 같은 혈액백의 혈액제제 바코드를 스캔해 주세요.`];
  if (w.pend?.code) return [false, `혈액제제(${bagName(w.orders.find((o) => o.code === w.pend.code))}) 확인 · 같은 혈액백의 혈액번호를 스캔해 주세요.`];
  const ok = trfUnits().filter(({ unit }) => w.bags[unit] === 'ok').length;
  if (ok) return [true, `확인된 혈액백 ${ok}개 · 수행하기를 누르면 수혈을 시작합니다.`];
  const given = trfUnits().length - trfLeft().length;
  if (w.checked[nextWaiting()?.o.id]) return [false, `${given ? `${given}단위 수혈 시작 · ` : ''}다음 혈액백의 혈액번호를 스캔해 주세요.`];
  return [false, `${given ? `${given}단위 수혈 시작 · 다음 ` : ''}혈액백의 혈액번호와 혈액제제 바코드를 모두 스캔해 주세요.`];
}

function trfList(interactive) {
  const units = trfUnits();
  const [all, hint] = trfHint();
  return `
    <div class="medlist wlist">
      <div class="medlist-head">
        <span class="l"><span class="medlist-title gtext">${KINDS.trf.list}</span></span>
        ${badge(`혈액팩 ${units.length}개`, 'count-grad')}
      </div>
      ${interactive ? `<p class="tube-hint${all ? ' all' : ''}">${all ? icon.checkCircle : icon.error}<span>${hint}</span></p>` : ''}
      <div class="wcards">${units.map((x, i) => bagCard(x, i, units.length)).join('')}</div>
    </div>`;
}

/**
 * 혈액 스캔 버튼은 수행하기 · 확인 옆에 항상 함께 둔다(스마트폰은 하드웨어 스캔 버튼이 없음, 2026-11-27 요청).
 * 다른 수행 버튼과 배경색을 통일(흰 테두리 line 스타일 제거, 2026-11-27 요청).
 * `hideScan`(care3에 투약/채혈/수혈이 2개 이상 함께 열렸을 때, 2026-11-30 요청): 업무마다 스캔 버튼을 두지 않고
 * 공용 스캔 버튼 하나만 쓰므로, 이 스캔 버튼은 빼고 수행 가능한 액션 버튼만 남긴다.
 * `hidePerform`(2026-12-01 요청): 투약·채혈도 함께 준비돼 하나의 '일괄 수행' 버튼으로 합쳐질 때, 이 버튼도 뺀다.
 */
function trfFoot(hideScan = false, hidePerform = false) {
  const scan = (label) => (hideScan ? '' : `<button class="btn" data-act="scan-bag" data-long="scan-sim-bag">${label}</button>`);
  if (!trfLeft().length) {
    const s = scan('혈액 바코드 스캔');
    const perform = hidePerform ? '' : button('확인', 'trf-finish', { cta: true });
    const foot = s + perform;
    return foot ? `<div class="sticky-foot${s && perform ? ' two-btns' : ''}">${foot}</div>` : '';
  }
  if (!trfNext()) {
    const s = scan('혈액 바코드 스캔');
    return s ? `<div class="sticky-foot">${s}</div>` : '';
  }
  const s = scan('혈액 스캔');
  const perform = hidePerform ? '' : button(KINDS.trf.action, 'perform', { cta: true });
  const foot = s + perform;
  return foot ? `<div class="sticky-foot${s && perform ? ' two-btns' : ''}">${foot}</div>` : '';
}

/** The action button follows the list (design) and sticks to the bottom once the list is taller than the screen. */
const stickyButton = (label, act, { cta = false } = {}) => `<div class="sticky-foot">${button(label, act, { cta })}</div>`;

register('wtask', {
  bg: 'screen',
  render: ({ kind }) => {
    if (kind === 'bld') return bloodTask();
    const w = state.work[kind];
    const { patient, drug } = w.scan;
    const hdr = header({ title: KINDS[kind].title, left: 'back', right: 'menu' });
    const prn = state.orders.some((o) => o.prn);
    // a chosen patient: 환자정보 비활성 and the 수혈 오더 dim until the wristband is scanned
    if (!patient && !drug) {
      return `${hdr}${resetBar()}
        <div class="screen-body scroll task-w task-lock">
          <div class="task-top">${aiButton()}${lockHint('이어서 혈액백의 혈액번호와 혈액제제 바코드를 스캔합니다.')}${patientCard({ prn, locked: true })}</div>
          ${trfList(false)}
          ${scanPatientButton()}
        </div>`;
    }
    // blood bag first: the wristband is still missing
    if (drug && !patient) {
      return `${hdr}${resetBar()}
        <div class="screen-body scroll task-w">
          <div class="task-top">${aiButton()}${patientCard({ prn, scanWarn: true })}</div>
          ${trfList(false)}
          ${stickyButton('환자정보 스캔하기', 'scan-patient')}
        </div>`;
    }
    // wristband scanned: the patient's 수혈 오더 straight away; each bag is confirmed by its two barcodes
    return `${hdr}${resetBar()}
      <div class="screen-body scroll task-w">
        <div class="task-top">${aiBarButton()}${patientCard({ prn, confirmed: true })}</div>
        ${trfList(true)}
        ${trfFoot()}
      </div>`;
  },
  actions: {
    ...AI_BAR_ACTIONS,
    'hdr-back': () => confirmReset('hub'),
    'hdr-menu': () => confirmReset('menu'),
    'reset-scan': () => confirmReset('hub'),
    voice: (t, { kind }) => {
      if (!state.work[kind].scan.patient) return toast('환자 스캔 후 음성간호메모를 진행할 수 있습니다.');
      state.voice.origin = kind; // bld | trf
      go('voice', { step: 'record' });
    },
    'ai-scan': () => go('qscan'),
    'ai-photo': () => openPhotoSheet(),
    'patient-detail': () => go('detail'),
    'prn-info': () => openMedDialog('prn'),
    'scan-patient': (t, { kind }) => handleWorkScan(kind, PATIENT.barcode),
    'scan-sim-patient': (t, { kind }) => openSim(kind),
    // 수혈: the PDA scan button reads the barcode the bag needs next; long-press picks a specific label
    'scan-bag': () => {
      const c = nextBagCode();
      if (!c) return toast('확인할 혈액백이 없습니다.');
      handleWorkScan('trf', c);
    },
    'scan-sim-bag': () => openSim('trf', 'bag'),
    // 15분 체크 필요 (혈액팩 카드) · 남은 혈액팩 없음 → 확인
    'trf-check': (t) => openCheck(state.pid, t.dataset.unit),
    'trf-finish': () => toWorkScan('trf'),
    // 채혈관: the PDA scan button reads the next tube; long-press picks a specific label
    'scan-tube': () => handleBloodScan((bloodLeft()[0] || state.work.bld.orders[0]).code, null),
    'scan-sim-tube': () => openSim('bld', 'tube'),
    'blood-confirm': () => {
      if (bloodLeft().length) return toast('모든 채혈관 바코드를 먼저 스캔해 주세요.');
      completeTask('bld', state.work.bld.orders[0].now.time);
      go('wdone', { kind: 'bld' });
    },
    perform: (t, { kind }) => {
      // 수혈은 고위험수행: 수행하기 → 1차 인증 → 2차 인증 → 이중 확인 완료 → 수혈 시작 기록 (transfuse.js)
      if (kind === 'trf') {
        const next = trfNext();
        if (!next) return toast('혈액백의 혈액번호와 혈액제제 바코드를 먼저 스캔해 주세요.');
        // the 이중 인증 is once per 항목: a later bag of a checked 항목 starts at once
        return state.work.trf.checked[next.o.id] ? startBag(true) : startCheck('trf');
      }
      completeTask(kind, state.work[kind].orders[0].now.time);
      go('wdone', { kind });
    },
  },
  onBack: () => {
    confirmReset('hub');
    return true;
  },
  onScan: (code, { kind }) => handleWorkScan(kind, code),
});

/* ---------------- 활력징후 (neo-vital-task-01; 플랜 / 실시간 removed, 측정 시간 시·분) ---------------- */
// The cells start empty — the previous record is shown under each one ('이전 118 · 15:30'), so an old value is never
// saved as a new measurement by accident. −/+ on an empty cell starts from the previous value.
const vitalValues = () => {
  const v = state.work.vital;
  if (!v.values) v.values = Object.fromEntries(state.vitals.items.map((i) => [i.k, '']));
  return v.values;
};
/** The patient's previous record of item `k` (임상관찰기록): { v, flag, time } — an item left empty last time comes from the record before.
 * `time` is the full 'MM/DD HH:MM' (날짜 포함, 2026-11-24 요청 — 시각만으로는 언제 잰 값인지 알기 어려움). */
export function prevVital(k) {
  const i = state.vitals.items.find((x) => x.k === k);
  if (!i) return null;
  if (String(i.v ?? '').trim()) return { v: i.v, flag: i.flag || flagOf(k, i.v), time: i.at || `${DEMO_DATE.slice(5).replace('-', '/')} ${state.vitals.time}` };
  const row = state.pt[state.pid].vhist.find((r) => String(r.values[k] ?? '').trim());
  return row ? { v: row.values[k], flag: flagOf(k, row.values[k]), time: row.at } : null;
}
export const prevValues = () => Object.fromEntries(state.vitals.items.map((i) => [i.k, prevVital(i.k)?.v ?? '']));

/** 사진 입력: the values read from the monitor photo fill their cells (unread items keep what was typed). */
export function fillVital(vals) {
  Object.assign(vitalValues(), vals);
}
const photoButton = () =>
  `<button class="vvoice-btn vphoto-btn" data-act="vphoto" aria-label="모니터 사진으로 활력징후 입력">${icon.camera}<span>사진</span></button>`;
export const prevLine = (k) => {
  const p = prevVital(k);
  return p ? `<span class="vt-prev">이전 <b class="${p.flag || ''}">${esc(p.v)}</b> · ${p.time}</span>` : '';
};
/** 항목 행 하단: 직전 측정 대비 변화량 배지(▲ 상승 · ▼ 하강 · 변화 없음/단위만) + '직전 값 · 측정 시각' 메타
 * (2026-12-07 Figma neo-vital-task-01 반영). `showPrev`가 false면(vitals.js, 환자 미확인) 단위만 보여준다. */
function vitalDelta(item, value, showPrev) {
  const p = showPrev ? prevVital(item.k) : null;
  const val = String(value).trim();
  let dir = 'flat';
  let text = item.unit;
  if (p && val) {
    const diff = Math.round((parseFloat(val) - parseFloat(p.v)) * 10) / 10;
    if (diff) {
      dir = diff > 0 ? 'up' : 'down';
      text = `${dir === 'up' ? '▲' : '▼'} ${fmt(item.k, Math.abs(diff))}${item.unit}`;
    } else {
      text = `0${item.unit}`;
    }
  }
  const meta = p ? `<span class="vt-meta"><span class="vt-ts">${p.time}</span><span class="vt-prevval">직전 <b class="${p.flag || ''}">${esc(p.v)}</b></span></span>` : '';
  return `<div class="vt-bot"><span class="vdelta ${dir}">${text}</span>${meta}</div>`;
}
/** −/+ : from the value in the cell, or from the previous record when the cell is still empty. */
export function stepValue(k, cur, d) {
  const base = parseFloat(cur);
  const from = Number.isNaN(base) ? parseFloat(prevVital(k)?.v) : base;
  const next = (Number.isNaN(from) ? 0 : from) + d * VITAL_STEP[k];
  return fmt(k, Math.max(0, k === 'SpO2' ? Math.min(100, next) : next));
}
const FLAG_LABEL = { danger: '경고', warn: '주의' };
const fmt = (k, n) => (VITAL_STEP[k] < 1 ? n.toFixed(1) : String(Math.round(n)));
const nowHHMM = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 정상 · 주의 · 경고, or 미입력 while the cell is empty. */
export const flagTag = (k, value) => {
  if (!String(value).trim()) return ['미입력', 'none'];
  const flag = flagOf(k, value);
  return [FLAG_LABEL[flag] || '정상', flag || 'ok'];
};

/** `extra`: more markup appended after the 변화량 배지 행 (e.g. vitals.js's AI 인식 상태 tag).
 * `prev`: false hides the 직전 값 비교(vitals.js, before its patient is known — prevVital would show the wrong patient's record);
 * the 단위만 있는 배지는 그래도 보여준다. (2026-12-07 Figma neo-vital-task-01: 행 전체가 카드, 상단 배지 대신 값 색상으로 정상/주의/경고 표시) */
export function vitalCell(item, value, { extra = '', prev = true } = {}) {
  const flag = flagOf(item.k, value);
  return `
    <div class="vt-row" data-k="${item.k}">
      <div class="vt-top">
        <span class="vt-k">${item.k}</span>
        <div class="vt-mid">
          <button class="vstep" data-act="vstep" data-k="${item.k}" data-d="-1" aria-label="${item.k} 감소">${icon.minus}</button>
          <input class="vval ${flag || ''}" data-k="${item.k}" type="text" inputmode="decimal" value="${esc(value)}" placeholder="입력" aria-label="${item.k}" autocomplete="off">
          <button class="vstep" data-act="vstep" data-k="${item.k}" data-d="1" aria-label="${item.k} 증가">${icon.add}</button>
        </div>
      </div>
      ${vitalDelta(item, value, prev)}
      ${extra}
    </div>`;
}

/** Updates one cell's colour and 변화량 배지를 제자리에서 갱신 (keeps the keyboard open). */
function refreshCell(k) {
  const cell = document.querySelector(`.vt-row[data-k="${k}"]`);
  if (!cell) return;
  const value = vitalValues()[k];
  const flag = flagOf(k, value);
  const input = cell.querySelector('.vval');
  if (input.value !== value) input.value = value;
  input.className = `vval ${flag || ''}`;
  const item = state.vitals.items.find((i) => i.k === k);
  const bot = cell.querySelector('.vt-bot');
  if (item && bot) bot.outerHTML = vitalDelta(item, value, true);
}

/* 측정 시간 변경: 가운데 다이얼로그, 10분 단위 −/+ (길게 누르면 빠르게) · '실시간' 배지로 지금 시각 적용 (2026-11-30 Figma neo-vital-time-01 반영) */
const pad2 = (n) => String(n).padStart(2, '0');
const VTIME_STEP = 10;
function openVitalTime() {
  const v = state.work.vital;
  let total = (([h, m]) => h * 60 + m)(v.time.split(':').map(Number));
  const fmt = () => `${pad2(Math.floor(total / 60) % 24)}:${pad2(total % 60)}`;
  openDialog(
    {
      title: '측정 시간 변경',
      tone: 'info',
      cls: 'vtime',
      body: `
        <p class="vtime-tag"><button type="button" class="chip on" data-sheet-act="now"><span>실시간</span></button></p>
        <p class="dlg-desc">측정 시간을 ${VTIME_STEP}분 단위로 변경합니다.\n입력한 항목들에 공통 적용됩니다.</p>
        <div class="vtime-row">
          <button class="vtp-btn" data-sheet-act="step" data-d="-1" aria-label="시간 줄이기">−</button>
          <div class="vtime-val" data-v>${fmt()}</div>
          <button class="vtp-btn" data-sheet-act="step" data-d="1" aria-label="시간 늘리기">+</button>
        </div>`,
      buttons: [{ label: '취소', act: 'cancel', line: true }, { label: '확인', act: 'ok' }],
    },
    {
      step: (t) => !t.dataset.held && step(Number(t.dataset.d) * VTIME_STEP),
      now: () => {
        total = (([h, m]) => h * 60 + m)(nowHHMM().split(':').map(Number));
        paint();
      },
      cancel: () => closeSheet(),
      ok: () => {
        v.time = fmt();
        closeSheet();
        rerender();
        toast(`측정 시간을 ${v.time}(으)로 바꿨습니다.`);
      },
    },
  );
  const dlg = document.querySelector('#sheet-layer .dlg.vtime');
  function paint() {
    dlg.querySelector('[data-v]').textContent = fmt();
  }
  function step(dm) {
    total = (((total + dm) % 1440) + 1440) % 1440;
    paint();
  }
  // long-press repeats
  dlg.querySelectorAll('.vtp-btn').forEach((b) => {
    let timer = null;
    const end = () => {
      clearTimeout(timer);
      clearInterval(timer);
      timer = null;
      setTimeout(() => delete b.dataset.held, 0);
    };
    b.addEventListener('pointerdown', () => {
      delete b.dataset.held;
      timer = setTimeout(() => {
        b.dataset.held = '1';
        timer = setInterval(() => step(Number(b.dataset.d) * VTIME_STEP), 90);
      }, 400);
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, end));
  });
}

/** 저장 전 확인 팝업: 전체 6항목을 보여주고(미입력은 '-'), 빈 칸이 있으면 함께 알려준 뒤 저장을 확인받는다
    (2026-11-27 요청, 2026-11-30 Figma neo-vital-check-01 반영: 전체 항목 표시 · 경고색 유지 · 하단 시각/담당자). */
function openVitalConfirm(filled, empty) {
  const values = vitalValues();
  const emptyKeys = new Set(empty.map((i) => i.k));
  // 가독성 위해 글자 키우고 수치 · 단위를 분리 (2026-11-27 요청) — .dlg.vconfirm 전용 스타일 (screens.css)
  const rows = state.vitals.items
    .map((i) => {
      const has = !emptyKeys.has(i.k);
      const flag = has ? flagOf(i.k, values[i.k]) : '';
      return `<div class="prn-row"><span class="k">${i.k}</span><span class="vu"><span class="v${flag ? ` ${flag}` : ''}">${has ? esc(values[i.k]) : '-'}</span><span class="u">${esc(i.unit)}</span></span></div>`;
    })
    .join('');
  // 미입력 항목은 안내 문구 안에 묻히지 않게 따로 강조 표시 (2026-11-27 요청, .tube-hint 재사용)
  const emptyNote = empty.length
    ? `<p class="tube-hint">${icon.error}<span>미입력 : ${esc(empty.map((i) => i.k).join(', '))}</span></p>`
    : '';
  openDialog(
    {
      title: '활력징후',
      tone: 'info',
      cls: 'vconfirm',
      desc: '측정값이 정확한 지 확인해주세요.\n입력한 값은 EMR에 즉시 저장됩니다.',
      body: `<div class="prn-box">${rows}</div>${emptyNote}<p class="vconfirm-foot"><span>${DEMO_DATE} ${state.work.vital.time}</span><span>${NURSE.label} (${NURSE.no})</span></p>`,
      buttons: [{ label: '취소', act: 'cancel', line: true }, { label: '확인', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        commitVitalSave();
      },
    },
  );
}

/** 측정값을 임상관찰기록에 실제로 저장 (openVitalConfirm의 '저장' 확인 이후). */
function commitVitalSave() {
  const v = state.work.vital;
  const values = vitalValues();
  const has = (k) => String(values[k] ?? '').trim();
  // the detail screen's 임상관찰기록 now shows these values (the previous record moves to its history)
  recordVitals({
    time: v.time,
    who: NURSE.label,
    items: state.vitals.items.map((i) => ({
      ...i,
      v: has(i.k) ? values[i.k] : '',
      at: `${DEMO_DATE.slice(5).replace('-', '/')} ${v.time}`,
      flag: flagOf(i.k, values[i.k]),
    })),
  });
  completeTask('vital', v.time);
  go('wdone', { kind: 'vital' });
}

register('vital', {
  bg: 'green',
  render: () => {
    const v = state.work.vital;
    const values = vitalValues();
    // a chosen patient: 환자정보 비활성 and the 입력 칸 dim until the wristband is scanned
    const locked = !v.scan.patient;
    return `
      ${header({ title: KINDS.vital.title, left: 'back', right: 'menu' })}
      <div class="screen-body scroll task-w vital-body${locked ? ' task-lock' : ''}">
        <div class="task-top">${locked ? aiButton() : aiBarButton({ photoAct: 'vphoto', photoLabel: '환자모니터' })}${locked ? lockHint('이어서 활력징후를 입력합니다.') : ''}${patientCard({ prn: state.orders.some((o) => o.prn), locked, confirmed: !locked })}</div>
        <section class="vcard">
          <div class="vcard-head">
            <span class="l"><span class="vcard-title">활력징후</span>${voiceButton()}${photoButton()}</span>
            <button class="vreset" data-act="vreset">초기화</button>
          </div>
          <div class="vlist">${state.vitals.items.map((i) => vitalCell(i, values[i.k])).join('')}</div>
          <div class="vcard-foot"><span class="vfoot-time">${DEMO_DATE.replace(/-/g, '.')}<button class="vtime-btn" data-act="time-sheet" aria-label="측정 시간 변경">${icon.alarmFill}<b>${v.time}</b></button></span><span>${NURSE.label} (${NURSE.no})</span></div>
        </section>
        ${locked ? scanPatientButton() : stickyButton('저장하기', 'save')}
      </div>`;
  },
  mount(el) {
    if (!state.work.vital.scan.patient) {
      el.querySelectorAll('.vcard input, .vcard button').forEach((b) => (b.disabled = true));
      return;
    }
    el.querySelectorAll('.vval').forEach((input) => {
      // 입력 칸을 누르면 직전 값이 채워지고 선택됨 (바로 치면 바뀜)
      input.addEventListener('focus', () => {
        const k = input.dataset.k;
        if (!input.value && prevVital(k)) {
          vitalValues()[k] = prevVital(k).v;
          refreshCell(k);
        }
        input.select();
        input.dataset.focused = '1';
      });
      // the click that focused the cell must not undo the selection on mouseup
      input.addEventListener('mouseup', (e) => {
        if (!input.dataset.focused) return;
        delete input.dataset.focused;
        e.preventDefault();
      });
      input.addEventListener('input', () => {
        input.value = input.value.replace(/[^0-9.]/g, '');
        vitalValues()[input.dataset.k] = input.value;
        refreshCell(input.dataset.k);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
      });
    });
  },
  actions: {
    ...AI_BAR_ACTIONS,
    'hdr-back': () => confirmReset('hub'),
    'hdr-menu': () => confirmReset('menu'),
    'reset-scan': () => confirmReset('hub'),
    voice: () => {
      if (!state.work.vital.scan.patient) return toast('환자 팔찌 스캔 후 음성간호메모를 진행할 수 있습니다.');
      state.voice.origin = 'vital';
      go('voice', { step: 'record' });
    },
    'patient-detail': () => go('detail'),
    'prn-info': () => openMedDialog('prn'),
    'scan-patient': () => handleWorkScan('vital', PATIENT.barcode),
    'scan-sim-patient': () => openSim('vital'),
    'time-sheet': () => openVitalTime(),
    'ai-scan': () => go('qscan'),
    // 사진 입력: 환자 모니터를 찍으면 인식한 값이 입력 칸에 채워짐 (팔찌 스캔 없이, 이 환자)
    vphoto: () => startCamera({ pid: state.pid, shoot: 'fill' }),
    vstep: (t) => {
      const k = t.dataset.k;
      const values = vitalValues();
      values[k] = stepValue(k, values[k], Number(t.dataset.d));
      refreshCell(k);
    },
    vreset: () => {
      state.work.vital.values = null;
      rerender();
      toast('측정값을 비웠습니다.');
    },
    // 음성 입력: the recognised items fill their cells
    vvoice: () =>
      openVoiceInput({
        prev: prevValues(),
        onApply: (vals) => {
          Object.assign(vitalValues(), vals);
          rerender();
          flashVoiced('.vt-row', Object.keys(vals));
        },
      }),
    // 빈 칸이 있어도 저장 (2026-11-23): 입력한 항목만 기록, 하나도 없으면 안내.
    // 저장 전 입력값 확인 팝업 (2026-11-27 요청): 빈 칸이 있으면 안내 문구를 더해 한 번 확인받고 저장.
    save: () => {
      const values = vitalValues();
      const has = (k) => String(values[k] ?? '').trim();
      const filled = state.vitals.items.filter((i) => has(i.k));
      const empty = state.vitals.items.filter((i) => !has(i.k));
      if (!filled.length) return toast('측정값을 1개 이상 입력해 주세요.');
      openVitalConfirm(filled, empty);
    },
  },
  onBack: () => {
    confirmReset('hub');
    return true;
  },
  onScan: (code) => handleWorkScan('vital', code),
});

/** 'wdone'의 '수행 요약' 카드 행 (2026-12-01 Figma 반영) — 채혈·활력징후는 저장된 state에서 바로 읽는다(지우는 쪽이 없음). */
function doneRows(kind) {
  if (kind === 'bld') {
    const got = state.work.bld.tubes.length ? state.work.bld.orders.filter((o) => state.work.bld.tubes.includes(o.id)) : state.work.bld.orders;
    return [
      ['입력값', got.map((o) => o.name).join(', ') || '-'],
      ['수행일시', got[0]?.now?.time ? doneAt(got[0].now.time) : '-'],
      ['담당자', got[0]?.now?.who ? doneWho(got[0].now.who) : '-'],
    ];
  }
  if (kind === 'vital') {
    const filled = state.vitals.items.filter((i) => String(i.v ?? '').trim());
    return [
      ['입력값', filled.map((i) => i.k).join(', ') || '-'],
      ['수행일시', doneAt(state.vitals.time)],
      ['담당자', doneWho(state.vitals.who)],
    ];
  }
  const o = state.work[kind]?.orders?.[0];
  return [
    ['입력값', o?.name || '-'],
    ['수행일시', o?.now?.time ? doneAt(o.now.time) : '-'],
    ['담당자', o?.now?.who ? doneWho(o.now.who) : '-'],
  ];
}

/* ---------------- common-done-01 ---------------- */
register('wdone', {
  bg: ({ kind }) => themeBg(kind),
  render: ({ kind }) => `
    ${header({ title: KINDS[kind].title })}
    <div class="screen-body scroll done-body">
      ${statusBlock(
        kind === 'bld'
          ? { title: '채혈 완료', desc: `채혈관 ${state.work.bld.tubes.length}개가 환자와 교차 검증되어\nEMR 시스템에 실시간 전송되었습니다.`, noIcon: true }
          : { title: '수행 완료', desc: '환자 및 처방 바코드 교차 검증 후\nEMR 시스템에 실시간 전송되었습니다.', noIcon: true },
      )}
      ${doneCards(doneRows(kind))}
    </div>
    <div class="screen-foot">${button('확인', 'ok')}</div>`,
  actions: {
    ok: (t, { kind }) => toWorkScan(kind),
    'patient-detail': () => go('detail'),
  },
  onBack: ({ kind }) => {
    toWorkScan(kind);
    return true;
  },
});

/**
 * 확인 → 환자허브에서 환자를 골라 시작한 업무는 환자허브 (그때의 페이지), 업무 메뉴 · 퀵메뉴 · 스캔으로 시작한 업무는
 * 그 업무의 바코드 스캔 안내 화면.
 */
export function toWorkScan(kind) {
  resetWork();
  if (state.origin === 'hub') return backTo('hub');
  // 투약/채혈/수혈 통합 업무: 한 건을 마치면(남은 업무가 있어도) 환자허브·MY환자는 그 탭으로, 업무메뉴 등은
  // 팔찌 스캔 화면으로 바로 나간다 — careRestart()와 같은 정책 (2026-12-02 요청, 재요청으로 수정).
  if (state.origin === 'care3') return state.careEntry === 'hub' ? backTo('hub') : careRestart();
  backTo(kind === 'vital' ? 'vital' : 'wtask', { kind });
  replace('wscan', { kind }, 'fade');
}

/* ---------------- 투약/채혈/수혈 통합 업무 (업무 메뉴 '투약/채혈/수혈' → 환자 팔찌 → 오더가 있는 업무만 한 화면에) ---------------- */
const CARE_TASKS = ['med', 'bld', 'trf'];

/**
 * '임박순' 정렬 기준 (2026-11-27 요청: 업무선택 카드 없이 바로 오더 정보를 이어붙여 보여주고, 그중 다음 수행
 * 시각이 가까운 순으로 배치): 투약은 다음 대기 중인(PRN 제외) 복용 시각, 채혈·수혈은 예정 시각이 따로 없어
 * 늘 '지금' 할 수 있는 일로 보고 가장 앞에 둔다.
 */
function careDueScore(k) {
  if (k !== 'med') return -1;
  const toMin = (t) => t.split(':').reduce((h, m) => h * 60 + Number(m), 0);
  const times = pendingOrders().filter((o) => o.now?.time && o.now.time !== '실시간').map((o) => toMin(o.now.time));
  return times.length ? Math.min(...times) : 0; // PRN뿐이면 '지금' 취급
}

/** 오더가 있는 업무만, 임박순으로 (2026-11-27 요청: 오더 없는 업무는 아예 보여주지 않는다). */
const careSections = () => CARE_TASKS.filter((k) => taskStatus(k).ok).sort((a, b) => careDueScore(a) - careDueScore(b));

/** 업무선택 카드 없이 이어붙일 그 업무의 실제 내용 — med는 환자 확인만으로는 아직 한 단계(약봉투 스캔)가 남아
 * medBody()가 알아서 보여주고, 채혈·수혈은 care3에서 이미 환자가 확인되므로 곧장 활성 목록이 나온다.
 * `data-care`는 디자인상 의미는 없고, 어느 업무 블록인지 구분하기 위한 표식(테스트 선택자용).
 * `shared`(2개 이상의 업무가 함께 열렸을 때, 2026-11-30 요청): 업무마다 스캔 버튼을 두지 않고 공용 스캔 버튼
 * 하나만 쓰므로, 각 함수에 그대로 넘겨 자기 스캔 버튼을 빼게 한다. */
const CARE_SECTION = {
  // 약봉투 스캔 전에는 이 섹션만 흐리게(다른 섹션은 그대로 활성) — 기존 'task' 화면의 .task-lock 패턴 재사용.
  med: (shared, hidePerform) => `<div data-care="med" class="${state.scan.drug ? '' : 'task-lock'}">${medBody({ hideScan: shared, hidePerform })}</div>`,
  bld: (shared, hidePerform) => `<div data-care="bld">${bldList(true)}${bldFoot(shared, hidePerform)}</div>`,
  trf: (shared, hidePerform) => `<div data-care="trf">${trfList(true)}${trfFoot(shared, hidePerform)}</div>`,
};
/** 팔찌 스캔 전: 오더 내용만 흐리게 미리 보여준다(업무마다 따로 '환자 팔찌 스캔'을 다시 묻지 않음). */
const CARE_PREVIEW = {
  med: () => `<div data-care="med">${medList()}</div>`,
  bld: () => `<div data-care="bld">${bldList(false)}</div>`,
  trf: () => `<div data-care="trf">${trfList(false)}</div>`,
};

/**
 * 공용 스캔 버튼 (2026-11-30 요청): 환자 바코드가 확인된 상태에서 투약/채혈/수혈 중 2개 이상이 함께 열려 있으면,
 * 업무마다 스캔 버튼을 두지 않고 하나만 두고 스캔된 바코드(처방 · 채혈관 · 혈액)로 그 업무가 바로 진행된다.
 */
function careNeedsScan(k) {
  if (k === 'med') return !state.scan.drug;
  if (k === 'bld') return bloodLeft().length > 0;
  if (k === 'trf') return trfLeft().length > 0;
  return false;
}
/**
 * 공용 스캔 버튼이 지금 우선 채워야 할 업무인지 — 수혈은 혈액팩이 많아(최대 8개) '스캔이 남음'이 한참
 * 유지되는데, 바로 수행할 혈액팩(ok)이 이미 하나 생겼으면 더 이상 급하지 않다. 그 상태에서도 계속 수혈만
 * 채워 아직 한 번도 스캔 안 한 투약이 영영 공용 버튼 차례를 못 받는 문제를 막는다(2026-12-02 요청) — 채혈은
 * 금방 끝나는 업무라 그대로(시작했으면 끝까지) 우선한다.
 */
function careScanPriority(k) {
  if (k === 'med') return !state.scan.drug;
  if (k === 'trf') return !trfUnits().some(({ unit }) => unitStatus(unit) === 'ok');
  return true; // bld: 짧게 끝나는 업무라 시작했으면 끝까지 그대로 우선한다
}
/** 그 업무에서 다음에 스캔할 기본 바코드 (업무별 '스캔' 버튼이 평소 읽는 것과 같다). */
function careScanCode(k) {
  if (k === 'med') return firstOrder().code;
  if (k === 'bld') return (bloodLeft()[0] || state.work.bld.orders[0]).code;
  return nextBagCode();
}
/** 길게 누르기 시뮬레이션: 아직 스캔이 남은 업무들의 바코드를 모두 모은다. */
function careScanSims(kinds) {
  const items = [];
  if (kinds.includes('med') && careNeedsScan('med')) items.push(drugSim(), otherDrugSim());
  if (kinds.includes('bld') && careNeedsScan('bld')) items.push(...tubeSims());
  if (kinds.includes('trf') && careNeedsScan('trf')) items.push(...bagSims().filter((it) => it !== FAIL_SIM));
  items.push(FAIL_SIM);
  return items;
}
/**
 * 공용 수행 버튼 (2026-12-01 요청, 2026-12-02 요청으로 두 차례 범위 확장): 지금 뭔가 할 수 있는 업무가 하나라도
 * 있으면("준비됨") 몇 개든 '수행하기' 버튼 하나로 받는다. 그중 "지금 바로"(별도 화면 없이) 끝낼 수 있는 것은
 * 한 번에 조용히 처리하고, 고위험약물 2차 인증·수혈 다음 혈액팩 수행하기처럼 별도 화면이 필요한 것은 순서대로
 * (임박순) 하나씩 이어서 처리한다 — 전부 끝나면 한 완료 화면(caredone)에 모아 보여준다(순서도 반영).
 */
function careBatchReady(k) {
  if (k === 'med') return state.scan.drug && pendingOrders().length > 0 && !hamPending();
  if (k === 'bld') return state.work.bld.orders.length > 0 && bloodLeft().length === 0;
  // 수혈: 더 수행할 혈액팩이 없어 '확인'만 누르면 되는 경우만 — 이중 확인이 필요한 수행하기는 따로(careReady) 다룬다.
  if (k === 'trf') return state.work.trf.orders.length > 0 && !trfLeft().length;
  return false;
}
/** "준비됨" 전체 — 지금 바로 끝나는 것(careBatchReady)과 별도 화면이 필요한 것(2차 인증·수행하기)을 합친 범위. */
function careReady(k) {
  if (k === 'med') return state.scan.drug && pendingOrders().length > 0;
  if (k === 'trf') return state.work.trf.orders.length > 0 && (!trfLeft().length || !!trfNext());
  return careBatchReady(k);
}
/** care3 하단 공용 영역: 스캔 버튼과 수행 버튼, 최대 둘만 둔다(2026-12-02 요청). */
function careFoot(kinds) {
  const scanBtn = kinds.some(careNeedsScan) ? button('바코드 스캔', 'care-scan', { long: 'care-scan-sim' }) : '';
  const performBtn = kinds.some(careReady) ? button('수행하기', 'care-perform', { cta: true }) : '';
  const pieces = [scanBtn, performBtn].filter(Boolean);
  if (!pieces.length) return '';
  return `<div class="sticky-foot${pieces.length === 2 ? ' two-btns' : ''}">${pieces.join('')}</div>`;
}
/** 공용 수행 버튼으로 "지금 바로" 끝낼 수 있는 업무들을 조용히 마치고(완료 화면으로 튀지 않고), 결과를 모은다. */
function carePerformBatch(batch) {
  const tasks = [];
  for (const k of batch) {
    if (k === 'med') {
      const given = pendingOrders();
      const rows = [
        ['입력값', given.map((o) => o.name).join(', ')],
        ['수행일시', doneAt(given[0]?.now?.time)],
        ['담당자', doneWho(given[0]?.now?.who)],
      ];
      commitAdministration();
      tasks.push({ label: '투약', rows });
    } else if (k === 'bld') {
      const rows = doneRows('bld');
      completeTask('bld', state.work.bld.orders[0].now.time);
      tasks.push({ label: '채혈', rows });
    } else if (k === 'trf') {
      tasks.push({ label: '수혈', rows: [['입력값', '수혈 종료'], ['수행일시', doneAt(nowHHMM())], ['담당자', doneWho(NURSE.label)]] });
    }
  }
  return tasks;
}

/**
 * 지금 환자의 처방 · 채혈관 · 혈액(번호/제제) 중 어느 라벨인지 — 이 환자의 실제 오더뿐 아니라, 접두사(D·B·T)나
 * 다른 환자의 오더로도 알아본다(그래야 바코드를 해당 업무 핸들러로 넘겨 '환자/처방(채혈관·혈액) 불일치'를
 * 정확히 띄울 수 있다 — 지금 환자 오더만 보면 다른 환자의 바코드는 그냥 '인식할 수 없음'으로 끝나버린다).
 */
function careOwnKind(c) {
  if (state.orders.some((o) => o.code === c) || /^D\d+/.test(c)) return 'med';
  if (workOwner('bld', c) || /^B\d+/.test(c)) return 'bld';
  if (workOwner('trf', c) || trfUnits().some((x) => x.unit === c) || /^T\d+/.test(c)) return 'trf';
  return null;
}

/**
 * 환자 팔찌로 이 환자를 확인(업무 카드별 목록이 함께 열림), 또는 환자 확인 후라면
 * 처방 · 채혈관 · 혈액 바코드로 그 업무 목록을 바로 조작한다 (2026-11-27 요청).
 */
function handleCareScan(code) {
  const c = String(code).trim().toUpperCase();
  if (!c || c === '#FAIL') return openMedDialog('fail');
  const p = patientByCode(c);
  if (p) {
    if (state.care3Scanned && p.id === state.pid) return toast('이미 확인된 환자입니다.');
    selectPatient(p.id);
    careUnlock();
    return rerender();
  }
  if (!state.care3Scanned) {
    // 팔찌가 아닌 라벨: 지금 환자로 보고 잠금 해제 (다른 화면들처럼 데모가 항상 진행되도록)
    selectPatient(state.pid);
    careUnlock();
    return rerender();
  }
  const kind = careOwnKind(c);
  if (!kind) return toast('인식할 수 있는 처방·채혈관·혈액 바코드가 아닙니다.');
  if (!taskStatus(kind).ok) return openNoOrders(kind);
  state.origin = 'care3';
  if (kind === 'med') return handleMedScan(c);
  return handleWorkScan(kind, c);
}

/** care3 환자 팔찌 확인: 투약/채혈/수혈 목록이 카드 선택 없이 한 화면에 함께 활성화된다(2026-11-27 요청). */
function careUnlock() {
  state.care3Scanned = true;
  state.scan.patient = true;
  state.work.bld.scan.patient = true;
  state.work.trf.scan.patient = true;
}

/**
 * '투약/채혈/수혈' 진입점. `pid` 없이(메뉴·AI 커맨드바) 들어오면 팔찌 스캔부터, 끝나면 다음 환자의 팔찌 스캔
 * 화면으로 돌아간다. `pid`로(환자허브 긴급 카드·MY환자 업무 선택 시트) 들어오면 그 환자가 미리 선택된 채(여전히
 * 팔찌 스캔은 다시 거침) 시작하고, 끝나면 환자허브(원래 있던 탭)로 돌아간다.
 * `scanned: true`(스캔 화면에서 팔찌를 이미 읽고 들어온 경우, quick.js)면 팔찌를 다시 묻지 않고 바로 열린다 —
 * 이 경우도 '그 업무의 바코드 스캔 화면'으로 돌아가는 쪽이라 `entry`로 'menu'를 명시해 넘겨받는다.
 */
export function startCare3(pid, { scanned = false, entry } = {}) {
  if (pid) selectPatient(pid);
  if (scanned) careUnlock();
  else state.care3Scanned = false;
  state.origin = 'care3';
  state.careEntry = entry || (pid ? 'hub' : 'menu');
  go('care3', { pid: pid || null });
}

/**
 * 업무메뉴·AI 커맨드바·스캔으로 시작한(환자허브를 거치지 않은) 투약/채혈/수혈에서 업무를 하나 마쳤을 때: 환자허브로
 * 가지 않고 다음 환자의 팔찌 스캔 화면(이 화면 자체의 잠금 상태)으로 돌아간다 — 투약·채혈·수혈 단독 화면의
 * toScan()·toWorkScan()과 같은 동작. **그 환자에게 다른 업무가 남아 있어도 통합화면에 계속 머물지 않고 매번
 * 나간다** — 더 할 일이 있으면 환자허브·환자리스트(또는 다시 팔찌 스캔)에서 그 환자를 다시 선택해 들어온다
 * (2026-12-02 요청, 재요청으로 "일부만 수행해도 매번 나간다"로 수정).
 */
export function careRestart() {
  resetPatient();
  resetWork();
  state.care3Scanned = false;
  replace('care3', { pid: null }, 'fade');
}

/**
 * 공용 수행 버튼으로 2개 이상의 업무를 한 번에 마쳤을 때의 완료 화면 (2026-12-01 요청): 업무마다 따로
 * '수행 완료' 화면을 거치지 않고, 환자 요약 카드 하나 + 업무별 수행 요약 카드를 한 화면에 모아 보여준다.
 */
register('caredone', {
  bg: 'screen',
  render: ({ tasks = [] }) => `
    ${header({ title: '투약/채혈/수혈' })}
    <div class="screen-body scroll done-body">
      ${statusBlock({ title: '수행 완료', desc: '환자 및 처방 바코드 교차 검증 후\nEMR 시스템에 실시간 전송되었습니다.', noIcon: true })}
      ${donePatientCard()}
      ${tasks.map((t) => doneTaskCard(t.rows, t.label)).join('')}
    </div>
    <div class="screen-foot">${button('확인', 'ok')}</div>`,
  actions: {
    'patient-detail': () => go('detail'),
    // 이 환자에게 다른 업무가 남아 있어도 통합화면에 계속 머물지 않고 바로 원래 복귀처로 — 환자허브·MY환자는
    // 있던 탭, 업무메뉴·AI 커맨드바·스캔은 다음 환자의 팔찌 스캔 화면. 남은 업무는 환자를 다시 선택해 들어와
    // 처리한다 (2026-12-02 요청, 재요청으로 "일부만 수행해도 매번 나간다"로 수정).
    ok: () => (state.careEntry === 'hub' ? backTo('hub') : careRestart()),
  },
});

register('care3', {
  bg: 'screen',
  render: () => {
    const hdr = header({ title: '투약/채혈/수혈', left: 'back', right: 'menu' });
    const prn = state.orders.some((o) => o.prn);
    const kinds = careSections();
    if (!state.care3Scanned) {
      const body = kinds.map((k) => CARE_PREVIEW[k]()).join('');
      return `${hdr}${resetBar()}
        <div class="screen-body scroll task-w task-lock">
          <div class="task-top">${aiButton()}${lockHint('이어서 투약·채혈·수혈 오더를 확인합니다.')}${patientCard({ prn, locked: true })}</div>
          ${body}
          ${scanPatientButton()}
        </div>`;
    }
    if (!kinds.length) {
      return `${hdr}
        <div class="screen-body center-status">
          ${patientLine()}
          <span class="spacer" style="flex-grow: 204"></span>
          ${statusBlock({ img: 'check-blue', title: '업무 완료', desc: '투약·채혈·수혈 업무가 모두 처리되었습니다.' })}
          <span class="spacer" style="flex-grow: 263"></span>
        </div>
        <div class="screen-foot">${button('확인', 'care-done')}</div>`;
    }
    // 업무가 2개 이상 함께 열려 있으면 업무마다 스캔·수행 버튼을 두지 않고 하단 공용 영역 하나로 모은다
    // (2026-11-30·2026-12-02 요청) — 1개뿐이면 지금처럼 그 업무 혼자 자기 버튼을 그대로 쓴다.
    const shared = kinds.length > 1;
    const body = kinds.map((k) => CARE_SECTION[k](shared, shared)).join('');
    return `${hdr}${resetBar()}
      <div class="screen-body scroll task-w">
        <div class="task-top">${aiBarButton()}${patientCard({ prn, confirmed: true })}</div>
        ${body}
        ${shared ? careFoot(kinds) : ''}
      </div>`;
  },
  actions: {
    ...AI_BAR_ACTIONS,
    'hdr-back': () => confirmReset('hub'),
    'hdr-menu': () => confirmReset('menu'),
    'reset-scan': () => confirmReset('hub'),
    'reset-med-scan': () => confirmMedScanReset(),
    'ai-scan': () => go('qscan'),
    'ai-photo': () => openPhotoSheet(),
    'patient-detail': () => go('detail'),
    'prn-info': () => openMedDialog('prn'),
    'scan-patient': () => handleCareScan(PATIENT.barcode),
    'scan-sim-patient': () => openScanSim([...patientSims(), FAIL_SIM], handleCareScan),
    // 업무 2개 이상이 함께 열렸을 때 쓰는 공용 스캔 버튼 — 스캔된 바코드로 handleCareScan이 알맞은 업무로 넘긴다.
    'care-scan': () => {
      const needy = careSections().filter(careNeedsScan);
      const kind = needy.find(careScanPriority) || needy[0];
      if (!kind) return;
      const code = careScanCode(kind);
      if (!code) return toast('확인할 혈액백이 없습니다.');
      handleCareScan(code);
    },
    'care-scan-sim': () => openScanSim(careScanSims(careSections()), handleCareScan),
    // 공용 수행 버튼 (2026-12-01 요청, 2026-12-02 요청으로 1개뿐이어도 적용): "지금 바로" 수행 가능한 업무를
    // 한 번에 마치고, 결과를 한 완료 화면에 모아 보여준다.
    // 공용 수행 버튼 (2026-12-02 요청: 순서도 반영, 같은 날 재요청으로 2차 인증은 몇 건이든 한 번만 수행):
    // 지금 바로 끝나는 업무는 한 번에 조용히 처리하고, 별도 화면(2차 인증)이 필요한 업무가 있으면 임박순으로
    // 가장 먼저인 것 하나만 실제로 거치며, 나머지는 그 인증으로 같이 확인된 것으로 보고 화면 없이 바로 마친다.
    'care-perform': () => {
      const ready = careSections().filter(careReady);
      if (!ready.length) return;
      const instant = ready.filter(careBatchReady);
      const needsAuth = ready.filter((k) => !careBatchReady(k));
      const tasks = instant.length ? carePerformBatch(instant) : [];
      if (!needsAuth.length) return go('caredone', { tasks });
      careChainStart(tasks, needsAuth.slice(1));
      startCheck(needsAuth[0]);
    },
    voice: () => {
      if (!state.care3Scanned) return toast('환자 팔찌 스캔 후 음성간호메모를 진행할 수 있습니다.');
      state.voice.origin = 'care3';
      go('voice', { step: 'record' });
    },
    // 투약
    'scan-drug': () => handleMedScan(firstOrder().code),
    'scan-sim-drug': () => openScanSim([drugSim(), otherDrugSim(), FAIL_SIM], handleMedScan),
    mode: (t) => {
      state.planMode = t.dataset.mode;
      rerender();
    },
    'time-sheet': (t) => openTimeSheet(t.dataset.id),
    'status-sheet': (t) => openStatusSheet(t.dataset.id),
    excl: (t) => openExcludeSheet(t.dataset.id),
    'swipe-close': () => closeSwipes(),
    'excl-undo': (t) => undoExclude(t.dataset.id),
    administer: () => administerMed(),
    // 채혈
    'scan-tube': () => handleBloodScan((bloodLeft()[0] || state.work.bld.orders[0]).code, null),
    'scan-sim-tube': () => openSim('bld', 'tube'),
    'blood-confirm': () => {
      if (bloodLeft().length) return toast('모든 채혈관 바코드를 먼저 스캔해 주세요.');
      completeTask('bld', state.work.bld.orders[0].now.time);
      go('wdone', { kind: 'bld' });
    },
    // 수혈
    'scan-bag': () => {
      const c = nextBagCode();
      if (!c) return toast('확인할 혈액백이 없습니다.');
      handleWorkScan('trf', c);
    },
    'scan-sim-bag': () => openSim('trf', 'bag'),
    'trf-check': (t) => openCheck(state.pid, t.dataset.unit),
    'trf-finish': () => toWorkScan('trf'),
    perform: () => {
      const next = trfNext();
      if (!next) return toast('혈액백의 혈액번호와 혈액제제 바코드를 먼저 스캔해 주세요.');
      return state.work.trf.checked[next.o.id] ? startBag(true) : startCheck('trf');
    },
    // 환자허브(긴급 카드)·MY환자로 시작했으면 있던 탭 그대로 환자허브로, 업무메뉴·AI 커맨드바·스캔으로 시작했으면
    // 환자허브로 가지 않고 다음 환자의 팔찌 스캔 화면으로 (2026-12-02 요청, state.careEntry).
    'care-done': () => (state.careEntry === 'hub' ? backTo('hub') : careRestart()),
  },
  onBack: () => {
    confirmReset('hub');
    return true;
  },
  onScan: (code) => handleCareScan(code),
});
