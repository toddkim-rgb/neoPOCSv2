// 산모아기확인 · 모유수유 (v2.7.0, 2026-12-11) — 프로세스 문서 '산모-아기 확인 · 모유수유 환자안전 지침과 업무 프로세스' 기준.
// 산모아기확인: 바코드 스캔 → 산모 팔찌 → 신생아 팔찌 (쌍둥이는 아기마다) → 짝 번호 일치 판정 → 확인 시점 선택 → 확인 완료.
//   짝 번호가 다르면 건너뛰기 없이 막히고 '다시 스캔' 또는 '책임간호사 보고' (근접오류 기록). 산모보다 신생아를 먼저 찍으면 안내.
// 모유수유: 바코드 스캔 → 신생아 팔찌 → 유축모유 라벨 → 판단 ① 엄마-아기 일치 (다른 산모의 모유 차단, 담당자 알림)
//   → 판단 ② 유효기간 (만료 차단, 폐기 처리) → 수유 방법 · 수유량 → 수유 기록. 같은 산모의 모유는 쌍둥이 형제 공용(병원 설정).
// 숏컷/스캔 (quick.js): 산모 팔찌 → 산모아기확인, 유축모유 라벨 → 모유수유, 신생아 팔찌 → 두 업무 중 선택.
import { register, go, pop, backTo, backToOr, inStack, rerender, currentScreen } from '../router.js';
import { header, button, statusBlock, badge, esc, toast, openDialog, closeSheet, resetBar, asset3d } from '../ui.js';
import { icon } from '../icons.js';
import { NURSE, doneAt, doneWho } from '../data.js';
import { state } from '../state.js';
import { feedback } from '../feedback.js';
import { closeSwipes } from '../swipe.js';
import { MOTHERS, MILK_RULES, MILK_NOW, mb, motherByCode, babyByCode, milkByCode, milkCode, milkValid } from '../mothers.js';
import { openMedDialog, openScanSim, FAIL_SIM } from './med.js';

const norm = (c) => String(c ?? '').trim().toUpperCase();
const pad2 = (n) => String(n).padStart(2, '0');
const nowHHMM = () => {
  if (document.documentElement.classList.contains('shot')) return '17:00';
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};
export const POINTS = ['분만 직후', '신생아실 이동', '모자동실/수유 인계', '퇴원'];
const HOWS = ['병수유', '컵수유', '튜브수유'];

const mom = () => (mb.mb.mom == null ? null : MOTHERS[mb.mb.mom]);
const curBaby = () => babyByCode(mb.bm.baby);
const report = (kind, detail) => mb.reports.push({ kind, detail, at: nowHHMM(), who: NURSE.label });

/* ---------------- 공통 카드 ---------------- */
/** 산모 카드 (환자카드와 같은 모양, 2026-12-11 통일): 이름(등록번호) · 병상 | 상세 · 항목 줄은 주진단 줄과 같은 스타일. */
const momCard = (m, { confirmed = false } = {}) => `
  <div class="pcard mbcard${confirmed ? ' ok' : ''}">
    <div class="pcard-name"><span class="pn">${esc(m.name)}</span><span class="pid">(${m.id})</span>
      ${confirmed ? `<button class="pcard-ok" data-act="reset-scan" aria-label="산모정보 초기화">${icon.refresh}</button>` : ''}
      <span class="mini">${m.babies.length > 1 ? badge(`다태아 ${m.babies.length}`, 'mb-twin') : ''}</span>
    </div>
    <div class="pcard-row"><span>${m.bed}</span><i></i><span>${esc(m.detail)}</span></div>
    <div class="pcard-row dx">주진단 : ${esc(m.dx)}</div>
    <div class="pcard-row dx mb-pair">짝 번호 : ${m.pair}</div>
  </div>`;

/** 신생아 카드 (모유수유 상단, 환자카드와 같은 모양): 이름(신생아 등록번호, 발급 후) · 병상 | 성별/체중 · 산모 정보 + 짝 번호로 식별. */
const babyCard = ({ m, b }) => `
  <div class="pcard mbcard ok">
    <div class="pcard-name"><span class="pn">${esc(b.name)}</span>${b.nid ? `<span class="pid">(${b.nid})</span>` : ''}
      <button class="pcard-ok" data-act="reset-scan" aria-label="신생아정보 초기화">${icon.refresh}</button>
      <span class="mini">${b.twin ? badge(`다태아 ${b.seq}`, 'mb-twin') : ''}</span>
    </div>
    <div class="pcard-row"><span>${esc(b.loc)}</span><i></i><span>${b.sex}/${b.weight}</span></div>
    <div class="pcard-row dx">산모 : ${esc(m.name)}(${m.id}) · ${m.bed}</div>
    <div class="pcard-row dx mb-pair">짝 번호 : ${m.pair}</div>
    ${m.feed ? `<div class="pcard-row dx mb-feedline">수유 오더 : ${esc(m.feed.how)} ${m.feed.ml}ml · ${esc(m.feed.plan.replace(/^3시간마다 \d+ml\s*/, '3시간마다 '))}</div>` : ''}
  </div>`;

const scanScreen = ({ title, desc, img }) => `
  ${header({ title, left: 'back', right: 'menu' })}
  <div class="screen-body center-status">
    <span class="spacer" style="flex-grow: 206"></span>
    ${statusBlock({ img, title: '바코드 스캔', desc })}
    <span class="spacer" style="flex-grow: 261"></span>
  </div>
  <div class="screen-foot">${button('스캔하기', 'scan', { long: 'scan-sim' })}</div>`;

/** 완료 → 확인: 숏컷/스캔으로 시작했으면 스캔 화면, 환자허브에서 골랐으면 환자허브, 아니면 그 업무의 바코드 스캔 화면. */
function finish(scanName) {
  if (state.origin === 'scan') return backToOr('qscan', 'hub');
  if (state.origin === 'hub') return backTo('hub'); // 환자허브(MY환자)에서 고른 산모 · 신생아 (v2.7.0)
  if (inStack(scanName)) return backTo(scanName);
  backTo('hub');
  go(scanName);
}

/** 진행 중 뒤로가기 · 초기화: 스캔한 산모/신생아 정보를 지우고 바코드 스캔 화면으로. */
function confirmClear(what, clear, scanName) {
  openDialog(
    {
      title: `${what}정보 초기화`,
      desc: `스캔한 ${what}정보가 초기화됩니다.\n계속 진행하시겠습니까?`,
      buttons: [{ label: '취소', act: 'cancel', line: true }, { label: '확인', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        clear();
        finish(scanName);
      },
    },
  );
}

/* ======================= 산모아기확인 ======================= */
export function startMother(origin = 'menu', hint = null) {
  state.origin = origin;
  mb.hint = hint;
  mb.mb = { mom: null, ok: {}, point: mb.mb.point };
  go('mbscan');
}

/** 산모아기확인 화면의 스캔. */
export function handleMbScan(code) {
  const c = norm(code);
  if (!c || c === '#FAIL') return openMedDialog('fail');
  const m = motherByCode(c);
  if (m) {
    const i = MOTHERS.indexOf(m);
    if (mb.mb.mom === i) return toast('이미 확인된 산모입니다.');
    mb.mb.mom = i;
    mb.mb.ok = {};
    feedback('ok');
    if (currentScreen()?.name === 'mbtask') {
      rerender();
      return toast(`${m.name} 산모로 변경되었습니다. 신생아 팔찌를 스캔해 주세요.`);
    }
    return go('mbtask');
  }
  const hit = babyByCode(c);
  if (hit) {
    if (!mom()) {
      return openDialog(
        { title: '산모 스캔 필요', desc: '신생아보다 산모 팔찌를 먼저 스캔해 주세요.\n산모 확인 후 신생아 팔찌를 스캔합니다.' },
        { ok: () => closeSheet() },
      );
    }
    if (hit.m !== mom()) return mbMismatch(hit);
    if (mb.mb.ok[hit.b.code]) return toast('이미 확인된 신생아입니다.');
    mb.mb.ok[hit.b.code] = nowHHMM();
    feedback('ok');
    rerender();
    const left = mom().babies.filter((b) => !mb.mb.ok[b.code]);
    return toast(left.length ? `${hit.b.name} 짝 번호가 일치합니다. ${left.map((b) => b.name).join(', ')}도 스캔해 주세요.` : `${hit.b.name} 짝 번호가 일치합니다.`);
  }
  if (milkByCode(c)) return toast('모유 라벨은 모유수유 메뉴에서 스캔해 주세요.');
  // 그 밖의 바코드: 시연이 멈추지 않도록 다음 단계를 채운다 (산모 → 남은 신생아)
  if (!mom()) return handleMbScan(MOTHERS[0].barcode);
  const next = mom().babies.find((b) => !mb.mb.ok[b.code]);
  if (next) return handleMbScan(next.code);
  toast('모든 신생아가 확인되었습니다.');
}

/** 짝 번호 불일치: 건너뛰기 없음 — 다시 스캔 또는 책임간호사 보고 (근접오류 기록). */
function mbMismatch({ m, b }) {
  openDialog(
    {
      title: '산모/신생아 불일치',
      desc: `스캔한 신생아(${b.name})는\n${mom().name} 산모의 아기가 아닙니다.\n산모 짝 번호 ${mom().pair}\n신생아 짝 번호 ${m.pair}\n일치할 때까지 진행할 수 없습니다.`,
      buttons: [{ label: '다시 스캔', act: 'cancel', line: true }, { label: '책임간호사 보고', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        report('산모/신생아 불일치', `${mom().name}(${mom().pair}) ↔ ${b.name}(${m.pair})`);
        toast('책임간호사에게 보고했습니다. 근접오류로 기록되었습니다.');
      },
    },
  );
}

const mbSims = () => {
  const m = mom();
  const items = [];
  if (!m) MOTHERS.forEach((x) => items.push({ label: `산모 팔찌 · ${x.name}`, code: x.barcode }));
  const mine = m ? m.babies : MOTHERS[0].babies;
  mine.forEach((b) => items.push({ label: `신생아 팔찌 · ${b.name}`, code: b.code }));
  const other = MOTHERS.find((x) => x !== (m || MOTHERS[0]));
  items.push({ label: `다른 산모의 신생아 팔찌 · ${other.babies[0].name}`, code: other.babies[0].code });
  if (m) MOTHERS.filter((x) => x !== m).forEach((x) => items.push({ label: `다른 산모 팔찌 · ${x.name}`, code: x.barcode }));
  items.push(FAIL_SIM);
  return items;
};

register('mbscan', {
  bg: 'screen',
  render: () => scanScreen({ title: '산모아기확인', img: 'scan', desc: '산모 팔찌 바코드를 먼저 스캔한 뒤\n신생아 팔찌 바코드를 스캔하세요.' }),
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => go('navmenu'),
    scan: () => handleMbScan(mb.hint || MOTHERS[0].barcode),
    'scan-sim': () => openScanSim(mbSims(), handleMbScan),
  },
  onScan: handleMbScan,
});

function babyRow(b) {
  const at = mb.mb.ok[b.code];
  return `
    <div class="wcard tube mbbaby${at ? ' ok' : ''}">
      <p class="wcard-name">${esc(b.name)}${b.twin ? badge(b.seq, 'mb-seq') : ''}<span class="tube-st">${at ? `${icon.check}일치` : '스캔 대기'}</span></p>
      <p class="wcard-line">짝 번호 : ${b.code.replace(/-[A-Z]$/, '')}<i></i>성별 : ${b.sex}<i></i>${b.weight}</p>
      <p class="wcard-sub">출생 : ${b.born}<i></i>신생아 등록번호 : ${b.nid || '발급 전'}</p>
      ${at ? `<p class="mb-at">${icon.checkCircle}<span>${at} 확인 · ${esc(NURSE.label)}</span></p>` : ''}
    </div>`;
}

register('mbtask', {
  bg: 'screen',
  render: () => {
    const m = mom();
    const n = m.babies.length;
    const done = m.babies.filter((b) => mb.mb.ok[b.code]).length;
    const hint =
      done === 0 ? '신생아 팔찌 바코드를 스캔해 주세요.' : done < n ? '다른 신생아 팔찌도 스캔해 주세요.' : '짝 번호가 모두 일치합니다. 확인 완료를 눌러 주세요.';
    const scanBtn = (paired) => button(paired ? '신생아 스캔' : done === 0 ? '신생아 팔찌 스캔' : '다른 신생아 팔찌 스캔', 'scan-baby', { long: 'scan-sim' });
    const foot = done
      ? `<div class="sticky-foot two-btns">${scanBtn(true)}${button('확인 완료', 'mb-done', { cta: true })}</div>`
      : `<div class="sticky-foot">${scanBtn(false)}</div>`;
    return `${header({ title: '산모아기확인', left: 'back', right: 'menu' })}${resetBar()}
      <div class="screen-body scroll task-w mb-w">
        <div class="task-top">${momCard(m, { confirmed: true })}</div>
        <div class="mb-points">
          <p class="mb-label">확인 시점</p>
          <div class="mb-chips">${POINTS.map((p) => `<button class="chip${mb.mb.point === p ? ' on' : ''}" data-act="point" data-v="${p}"><span>${p}</span></button>`).join('')}</div>
        </div>
        <div class="medlist wlist">
          <div class="medlist-head"><span class="l"><span class="medlist-title gtext">신생아 확인</span></span>${badge(`신생아 ${done}/${n}`, 'count-grad')}</div>
          <p class="tube-hint${done === n ? ' all' : ''}">${done === n ? icon.checkCircle : icon.error}<span>${hint}</span></p>
          <div class="wcards">${m.babies.map(babyRow).join('')}</div>
        </div>
        ${foot}
      </div>`;
  },
  actions: {
    'hdr-back': () => confirmClear('산모', () => (mb.mb.mom = null), 'mbscan'),
    'hdr-menu': () => confirmClear('산모', () => (mb.mb.mom = null), 'mbscan'),
    'reset-scan': () => confirmClear('산모', () => (mb.mb.mom = null), 'mbscan'),
    point: (t) => {
      mb.mb.point = t.dataset.v;
      rerender();
    },
    // PDA 스캔 버튼: 다음 신생아 팔찌 · 길게 누르기: 고르기
    'scan-baby': () => {
      const next = mom().babies.find((b) => !mb.mb.ok[b.code]);
      if (!next) return toast('모든 신생아가 확인되었습니다.');
      handleMbScan(next.code);
    },
    'scan-sim': () => openScanSim(mbSims(), handleMbScan),
    'mb-done': () => {
      const m = mom();
      const left = m.babies.filter((b) => !mb.mb.ok[b.code]);
      if (!left.length) return mbComplete();
      openDialog(
        {
          title: '확인하지 않은 신생아',
          tone: 'plain',
          desc: `${left.map((b) => b.name).join(', ')}는 아직 확인하지 않았습니다.\n확인한 신생아만 기록할까요?`,
          buttons: [{ label: '취소', act: 'cancel', line: true }, { label: '기록', act: 'ok' }],
        },
        { cancel: () => closeSheet(), ok: () => (closeSheet(), mbComplete()) },
      );
    },
  },
  onBack: () => {
    confirmClear('산모', () => (mb.mb.mom = null), 'mbscan');
    return true;
  },
  onScan: handleMbScan,
});

function mbComplete() {
  const m = mom();
  const got = m.babies.filter((b) => mb.mb.ok[b.code]);
  mb.done = {
    kind: 'mb',
    m,
    rows: [
      ['확인 시점', mb.mb.point],
      ['확인 신생아', got.map((b) => b.name).join(', ')],
      ['짝 번호', m.pair],
      ['수행일시', doneAt(mb.mb.ok[got[got.length - 1].code])],
      ['담당자', doneWho(NURSE.label)],
    ],
  };
  go('mbdone');
}

/* ======================= 모유수유 ======================= */
export function startMilk(origin = 'menu', hint = null) {
  state.origin = origin;
  mb.hint = hint;
  mb.bm = { baby: null, pick: null, how: mb.bm.how, ml: 40 };
  go('bmscan');
}

/** 모유수유 화면의 스캔: 신생아 팔찌 → 모유 라벨 (판단 ① 엄마-아기 일치 · ② 유효기간). */
export function handleBmScan(code) {
  const c = norm(code);
  if (!c || c === '#FAIL') return openMedDialog('fail');
  const hit = babyByCode(c);
  if (hit) {
    if (mb.bm.baby === hit.b.code) return toast('이미 확인된 신생아입니다.');
    const switched = !!mb.bm.baby;
    mb.bm.baby = hit.b.code;
    mb.bm.pick = null;
    // 수유 오더가 있으면 그 수유 방법 · 수유량을 기본값으로
    if (hit.m.feed) Object.assign(mb.bm, { how: hit.m.feed.how, ml: hit.m.feed.ml });
    feedback('ok');
    if (currentScreen()?.name === 'bmtask') {
      rerender();
      return toast(`${hit.b.name}(으)로 변경되었습니다.${switched ? ' 모유 라벨을 다시 스캔해 주세요.' : ''}`);
    }
    return go('bmtask');
  }
  const milk = milkByCode(c);
  if (milk) {
    if (!mb.bm.baby) {
      return openDialog(
        { title: '신생아 스캔 필요', desc: '모유 라벨보다 신생아 팔찌를 먼저 스캔해 주세요.\n신생아 확인 후 모유 라벨을 스캔합니다.' },
        { ok: () => closeSheet() },
      );
    }
    const { m, b } = curBaby();
    // 판단 ①: 엄마-아기 일치
    if (milk.m !== m) return bmMismatch(milk, b);
    const { c: box } = milk;
    if (box.st === 'used') return toast('이미 수유에 사용한 모유입니다.');
    if (box.st === 'gone' || box.st === 'del') return toast('폐기 처리된 모유입니다.');
    // 냉동 모유: 해동 시작 스캔이 먼저 (해동 시각부터 유효기간을 다시 계산)
    if (milkValid(box).frozen) return bmFrozen(m, box);
    // 판단 ②: 유효기간 (병원 설정값)
    if (!milkValid(box).ok) return bmExpired(m, box);
    if (mb.bm.pick === box.no) return toast('이미 확인된 모유입니다.');
    mb.bm.pick = box.no;
    mb.bm.ml = Math.min(box.ml, m.feed?.ml ?? 40);
    feedback('ok');
    rerender();
    return toast(`모유(${milkCode(m, box)})가 확인되었습니다. 수유량을 확인해 주세요.`);
  }
  if (motherByCode(c)) return toast('모유수유는 신생아 팔찌와 모유 라벨을 스캔합니다.');
  // 그 밖의 바코드: 다음 단계 (신생아 → 유효한 모유)
  if (!mb.bm.baby) return handleBmScan(MOTHERS[0].babies[0].code);
  const { m } = curBaby();
  const next = m.milk.find((x) => !x.st && milkValid(x).ok);
  if (next) return handleBmScan(milkCode(m, next));
  toast('사용할 수 있는 모유가 없습니다.');
}

/** 판단 ① 실패: 다른 산모의 모유 — 투여 차단, 담당자 알림 (CDC 대응 절차는 이미 투여된 경우). */
function bmMismatch({ m, c }, b) {
  openDialog(
    {
      title: '산모/모유 불일치',
      desc: `이 모유는 ${m.name} 산모의 모유입니다.\n(${milkCode(m, c)})\n${b.name}에게 투여할 수 없습니다.\n모유 라벨을 다시 확인해 주세요.`,
      buttons: [{ label: '다시 스캔', act: 'cancel', line: true }, { label: '담당자 알림', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        report('산모/모유 불일치', `${b.name} ↔ ${milkCode(m, c)}(${m.name})`);
        toast('책임간호사에게 알렸습니다. 근접오류로 기록되었습니다.');
      },
    },
  );
}

/** 판단 ② 실패: 유효기간 만료 — 투여 차단, 폐기 처리. */
function bmExpired(m, c) {
  openDialog(
    {
      title: '유효기간 만료',
      desc: `모유(${milkCode(m, c)})가\n${c.expires}에 만료되었습니다.\n기준 : ${MILK_RULES.label} (병원 설정)\n투여할 수 없습니다.`,
      buttons: [{ label: '다시 스캔', act: 'cancel', line: true }, { label: '폐기 처리', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        c.st = 'gone';
        report('모유 유효기간 만료', `${milkCode(m, c)} 폐기`);
        rerender();
        toast('폐기 처리로 기록되었습니다.');
      },
    },
  );
}

/** 냉동 모유: 투여 차단 — 해동 시작을 기록하면 해동 모유가 되고 유효기간(해동 후 24시간)을 다시 계산. */
function bmFrozen(m, c) {
  openDialog(
    {
      title: '해동 전 모유',
      desc: `모유(${milkCode(m, c)})는 냉동 상태입니다.\n해동 시작을 기록한 뒤 사용할 수 있습니다.\n(해동 후 ${MILK_RULES.thawH}시간 안에 사용, 재냉동 금지)`,
      buttons: [{ label: '다시 스캔', act: 'cancel', line: true }, { label: '해동 시작', act: 'ok' }],
    },
    {
      cancel: () => closeSheet(),
      ok: () => {
        closeSheet();
        const now = MILK_NOW.slice(5).replace('-', '/'); // 시연 기준 시각 09/17 17:00
        const [d, t] = now.split(' ');
        const [mo, da] = d.split('/').map(Number);
        c.store = '해동';
        c.thawAt = now;
        c.expires = `${String(mo).padStart(2, '0')}/${String(da + 1).padStart(2, '0')} ${t}`;
        rerender();
        toast(`해동 시작을 기록했습니다. ${c.expires}까지 사용할 수 있습니다.`);
      },
    },
  );
}

const bmSims = () => {
  const hit = curBaby();
  const items = [];
  if (!hit) {
    MOTHERS.forEach((m) => m.babies.forEach((b) => items.push({ label: `신생아 팔찌 · ${b.name}`, code: b.code })));
    items.push({ label: `모유 라벨 · ${milkCode(MOTHERS[0], MOTHERS[0].milk[0])}`, code: milkCode(MOTHERS[0], MOTHERS[0].milk[0]) });
  } else {
    hit.m.milk.filter((c) => c.st !== 'del').forEach((c) => {
      const v = milkValid(c);
      items.push({ label: `모유 라벨 · ${milkCode(hit.m, c)} · ${c.store} ${c.ml}ml${v.ok ? '' : v.frozen ? ' (해동 전)' : ' (만료)'}`, code: milkCode(hit.m, c) });
    });
    const other = MOTHERS.find((m) => m !== hit.m);
    items.push({ label: `다른 산모의 모유 라벨 · ${milkCode(other, other.milk[0])} (${other.name})`, code: milkCode(other, other.milk[0]) });
    hit.m.babies.filter((b) => b !== hit.b).forEach((b) => items.push({ label: `신생아 팔찌 · ${b.name}`, code: b.code }));
  }
  items.push(FAIL_SIM);
  return items;
};

register('bmscan', {
  bg: 'screen',
  render: () => scanScreen({ title: '모유수유', img: 'scan', desc: '신생아 팔찌 바코드를 먼저 스캔한 뒤\n모유 용기 라벨을 스캔하세요.' }),
  actions: {
    'hdr-back': () => pop(),
    'hdr-menu': () => go('navmenu'),
    scan: () => handleBmScan(mb.hint || MOTHERS[0].babies[0].code),
    'scan-sim': () => openScanSim(bmSims(), handleBmScan),
  },
  onScan: handleBmScan,
});

// 수유 방법 · 수유량 — 스캔해서 확인된 모유 카드 안에 넣는다 (2026-12-11 요청)
const feedForm = (box) => `
  <div class="mb-feed">
    <p class="mb-label">수유 방법</p>
    <div class="mb-chips">${HOWS.map((h) => `<button class="chip${mb.bm.how === h ? ' on' : ''}" data-act="how" data-v="${h}"><span>${h}</span></button>`).join('')}</div>
    <p class="mb-label">수유량</p>
    <div class="mb-step">
      <button class="mb-stepbtn" data-act="ml" data-d="-5" aria-label="5ml 줄이기">${icon.minus}</button>
      <span class="mb-ml"><b>${mb.bm.ml}</b> ml</span>
      <button class="mb-stepbtn" data-act="ml" data-d="5" aria-label="5ml 늘리기">${icon.add}</button>
      <span class="mb-of">용기 ${box.ml}ml</span>
    </div>
  </div>`;

function milkRow(m, c) {
  const v = milkValid(c);
  const pick = mb.bm.pick === c.no;
  const st = c.st === 'used' ? ['used', '사용 완료'] : c.st === 'gone' ? ['gone', '폐기'] : v.frozen ? ['frozen', '해동 전'] : !v.ok ? ['bad', '만료'] : pick ? ['ok', '확인'] : ['', '스캔 대기'];
  const card = `
    <div class="wcard tube mbmilk${pick ? ' ok' : ''}${st[0] && st[0] !== 'ok' ? ` ${st[0]}` : ''}">
      <p class="wcard-name">${milkCode(m, c)}<span class="mb-store">${c.store} ${c.ml}ml</span><span class="tube-st">${pick ? icon.check : ''}${st[1]}</span></p>
      <p class="wcard-line">유축 : ${c.at}${c.thawAt ? `<i></i>해동 : ${c.thawAt}` : ''}</p>
      <p class="wcard-sub">${v.frozen ? `냉동 보관 기한 : ${c.expires}<i></i><span class="mb-left soon">해동 후 ${MILK_RULES.thawH}시간</span>` : `만료 : ${c.expires}<i></i><span class="mb-left${v.ok ? (v.soon ? ' soon' : '') : ' bad'}">${v.left}</span>`}</p>
      ${pick ? feedForm(c) : ''}
    </div>`;
  // 만료 · 폐기 모유는 왼쪽 스와이프(또는 길게 누르기) → 삭제 · 취소 (2026-12-11 요청, 투약 목록과 같은 방식)
  if (st[0] !== 'bad' && st[0] !== 'gone') return card;
  return `
    <div class="mswipe mbswipe" data-no="${c.no}">
      <div class="mswipe-acts"><button class="mswipe-btn del" data-act="bm-del" data-no="${c.no}">삭제</button><button class="mswipe-btn cancel" data-act="swipe-close">취소</button></div>
      ${card}
    </div>`;
}

register('bmtask', {
  bg: 'screen',
  render: () => {
    const hit = curBaby();
    const { m } = hit;
    const box = m.milk.find((c) => c.no === mb.bm.pick);
    const hint = box
      ? '엄마-아기 일치 · 유효기간 확인이 끝났습니다. 수유 방법 · 수유량을 확인해 주세요.'
      : '모유 용기 라벨을 스캔해 주세요. 엄마-아기 일치와 유효기간을 함께 확인합니다.';
    const foot = box
      ? `<div class="sticky-foot two-btns">${button('모유 스캔', 'scan-milk', { long: 'scan-sim' })}${button('수유 기록', 'bm-done', { cta: true })}</div>`
      : `<div class="sticky-foot">${button('모유 라벨 스캔', 'scan-milk', { long: 'scan-sim' })}</div>`;
    const usable = m.milk.filter((c) => !c.st && milkValid(c).ok).length;
    return `${header({ title: '모유수유', left: 'back', right: 'menu' })}${resetBar()}
      <div class="screen-body scroll task-w mb-w">
        <div class="task-top">${babyCard(hit)}</div>
        <div class="medlist wlist">
          <div class="medlist-head"><span class="l"><span class="medlist-title gtext">${esc(m.name)} 산모 유축모유</span></span>${badge(`사용 가능 ${usable}`, 'count-grad')}</div>
          <p class="tube-hint${box ? ' all' : ''}">${box ? icon.checkCircle : icon.error}<span>${hint}</span></p>
          <div class="wcards">${m.milk
            .filter((c) => c.st !== 'del')
            .map((c) => milkRow(m, c))
            .join('')}</div>
          <p class="mb-note">유효기간 기준 : ${MILK_RULES.label} (병원 설정)${hit.b.twin ? ' · 같은 산모의 모유는 쌍둥이 형제 공용' : ''}</p>
        </div>
        ${foot}
      </div>`;
  },
  actions: {
    'hdr-back': () => confirmClear('신생아', () => (mb.bm.baby = null), 'bmscan'),
    'hdr-menu': () => confirmClear('신생아', () => (mb.bm.baby = null), 'bmscan'),
    'reset-scan': () => confirmClear('신생아', () => (mb.bm.baby = null), 'bmscan'),
    how: (t) => {
      mb.bm.how = t.dataset.v;
      rerender();
    },
    ml: (t) => {
      const box = curBaby().m.milk.find((c) => c.no === mb.bm.pick);
      mb.bm.ml = Math.max(5, Math.min(box.ml, mb.bm.ml + Number(t.dataset.d)));
      rerender();
    },
    'scan-milk': () => {
      const { m } = curBaby();
      const next = m.milk.find((c) => !c.st && milkValid(c).ok && c.no !== mb.bm.pick);
      if (!next) return toast(mb.bm.pick ? '다른 사용 가능한 모유가 없습니다.' : '사용할 수 있는 모유가 없습니다.');
      handleBmScan(milkCode(m, next));
    },
    'scan-sim': () => openScanSim(bmSims(), handleBmScan),
    'swipe-close': () => closeSwipes(),
    // 만료 · 폐기 모유 삭제: 아직 폐기 기록이 없으면 폐기로 남기고 목록에서 뺀다
    'bm-del': (t) => {
      const { m } = curBaby();
      const box = m.milk.find((c) => c.no === t.dataset.no);
      if (!box) return;
      if (box.st !== 'gone') report('모유 유효기간 만료', `${milkCode(m, box)} 폐기`);
      box.st = 'del';
      rerender();
      toast(`${milkCode(m, box)} 폐기 처리 · 목록에서 삭제했습니다.`);
    },
    'bm-done': () => {
      const { m, b } = curBaby();
      const box = m.milk.find((c) => c.no === mb.bm.pick);
      if (!box) return toast('모유 라벨을 먼저 스캔해 주세요.');
      box.st = 'used';
      const at = nowHHMM();
      mb.done = {
        kind: 'bm',
        m,
        b,
        rows: [
          ['신생아', `${b.name} (${m.pair})`],
          ['모유', `${milkCode(m, box)} · ${box.store} · 유축 ${box.at}`],
          ['수유', `${mb.bm.how} · ${mb.bm.ml}ml`],
          ['수행일시', doneAt(at)],
          ['담당자', doneWho(NURSE.label)],
        ],
      };
      go('bmdone');
    },
  },
  onBack: () => {
    confirmClear('신생아', () => (mb.bm.baby = null), 'bmscan');
    return true;
  },
  onScan: handleBmScan,
});

/* ======================= 완료 (common-done-01과 같은 모양) ======================= */
const doneMomCard = (m, b) => `
  <section class="dcard done-pcard">
    <h3 class="dcard-title">${b ? `${esc(b.name)}` : `${esc(m.name)}(${m.id})`}</h3>
    <p class="done-meta"><span>${b ? esc(b.loc) : m.bed}</span><i></i><span>${b ? `성별 ${b.sex} · ${b.weight}` : esc(m.detail)}</span></p>
    <div class="drow"><span class="k">${b ? '산모' : '주진단'}</span><span>${b ? `${esc(m.name)}(${m.id})` : esc(m.dx)}</span></div>
  </section>`;
const doneRowsCard = (rows) => `
  <section class="dcard done-tcard">
    ${rows.map(([k, v]) => `<div class="drow"><span class="k">${esc(k)}</span><span>${esc(v)}</span></div>`).join('')}
  </section>`;

function doneScreen(kind) {
  const d = mb.done;
  const [title, head, desc] =
    kind === 'mb'
      ? ['산모아기확인', '산모-아기 확인 완료', '산모와 신생아 팔찌의 짝 번호가 일치하여\nEMR 시스템에 실시간 전송되었습니다.']
      : ['모유수유', '수유 완료', '신생아 팔찌와 모유 라벨 일치 · 유효기간 확인 후\nEMR 시스템에 실시간 전송되었습니다.'];
  return `
    ${header({ title })}
    <div class="screen-body scroll done-body">
      ${statusBlock({ title: head, desc, noIcon: true })}
      ${doneMomCard(d.m, d.b)}${doneRowsCard(d.rows)}
    </div>
    <div class="screen-foot">${button('확인', 'ok')}</div>`;
}

register('mbdone', {
  bg: 'screen',
  render: () => doneScreen('mb'),
  actions: {
    ok: () => {
      mb.mb.mom = null;
      mb.mb.ok = {};
      finish('mbscan');
    },
  },
  onBack: () => {
    mb.mb.mom = null;
    finish('mbscan');
    return true;
  },
});

register('bmdone', {
  bg: 'screen',
  render: () => doneScreen('bm'),
  actions: {
    ok: () => {
      mb.bm.baby = null;
      mb.bm.pick = null;
      finish('bmscan');
    },
  },
  onBack: () => {
    mb.bm.baby = null;
    finish('bmscan');
    return true;
  },
});

/* ======================= 숏컷/스캔 (quick.js) ======================= */
/** 숏컷/스캔의 첫 바코드가 산모 팔찌 · 신생아 팔찌 · 모유 라벨이면 그 업무를 연다 (처리했으면 true). */
export function quickMotherScan(code) {
  const c = norm(code);
  if (motherByCode(c)) {
    startMother('scan');
    handleMbScan(c);
    return true;
  }
  if (milkByCode(c)) {
    startMilk('scan');
    handleBmScan(c);
    return true;
  }
  const hit = babyByCode(c);
  if (!hit) return false;
  openDialog(
    {
      title: '업무 선택',
      tone: 'plain',
      desc: `${hit.b.name}의 팔찌입니다.\n진행할 업무를 선택해 주세요.`,
      buttons: [{ label: '산모아기확인', act: 'mb', line: true }, { label: '모유수유', act: 'bm' }],
    },
    {
      mb: () => {
        closeSheet();
        startMother('scan');
        toast('산모 팔찌를 먼저 스캔해 주세요.');
      },
      bm: () => {
        closeSheet();
        startMilk('scan');
        handleBmScan(c);
      },
    },
  );
  return true;
}
