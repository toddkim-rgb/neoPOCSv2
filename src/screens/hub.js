// Home hub (neo-hub-welcome-01): three swipeable pages MY환자 ← 환자허브 (default) → 메뉴,
// page dots and the AI 커맨드바 at the bottom (+ → 음성메모 · 사진 촬영 · 스캔 · 사진첨부, text or voice command).
// 긴급 처리 업무 card → that patient's task (환자정보 비활성 → 팔찌 스캔) · MY환자 row → 업무 선택 시트 (투약/채혈/수혈/활력 ·
// 환자상세). 수혈 15분 체크 (알람 '나중에' 포함) also waits here as a card until it is recorded.
import { register, go } from '../router.js';
import { header, asset3d, esc, toast, openSheet, closeSheet } from '../ui.js';
import { icon, sparkles } from '../icons.js';
import { NURSE, MENU, MENU_ITEM } from '../data.js';
import { PATIENTS, patientById, fullName } from '../patients.js';
import { state, urgentItems, taskStatus, selectPatient, TASK_LABEL, trfDue } from '../state.js';
import { aiBar, mountAiBar, AI_ACTIONS, aiBack, startMenu, onHubTab, TODO } from '../aibar.js';
import { openCheck } from './transfuse.js';
import { MOTHERS } from '../mothers.js';
import { startMother, startMilk } from './mother.js';

const TABS = ['my', 'urgent', 'menu'];
const PAGE_W = 412; // design px
const tabIndex = (id) => Math.max(0, TABS.indexOf(id));

const meta = (m) => `<span class="meta">${esc(m[0])}<i class="sep">|</i>${esc(m[1])}</span>`;
const chip = (text, tone) => `<span class="gchip ${tone}"><span>${esc(text)}</span></span>`;

/* ---------------- 환자허브: 긴급처리업무 + 퀵메뉴 ---------------- */
const UC_TASK = { med: '투약', bld: '채혈', trf: '수혈', vital: 'V/S' }; // 업무명 under the card icon

/** 긴급 처리 업무 카드: 업무마다 한 장 (v2.6, 통합 전처럼) → 그 환자의 그 업무 화면. */
function urgentCard(u) {
  const p = patientById(u.pid);
  return `
        <button class="ucard" data-act="urgent" data-go="${u.menu}" data-pid="${p.id}">
          <span class="ucard-task"><img class="ucard-ico" src="${asset3d(u.icon)}" alt=""><span class="ucard-tname">${UC_TASK[u.menu]}</span></span>
          <span class="ucard-body">
            <span class="ucard-name">${esc(fullName(p))}</span>
            ${meta([p.bed, p.detail])}
            <span class="ucard-dx">${esc(p.dx)}</span>
          </span>
          ${chip(u.chip(state.settings.alarms[u.menu].min), u.tone)}
        </button>`;
}

const CARE_KINDS = ['med', 'bld', 'trf'];

/** 수혈 15분 체크 to do: first in 긴급 처리 업무 (the alarm's '나중에' leaves it here). */
function checkCard({ pid, unit, run }) {
  const p = patientById(pid);
  return `
        <button class="ucard due" data-act="trf-check" data-pid="${pid}" data-unit="${unit}">
          <span class="ucard-task"><img class="ucard-ico" src="${asset3d('uc-blood')}" alt=""><span class="ucard-tname">수혈</span></span>
          <span class="ucard-body">
            <span class="ucard-name">${esc(fullName(p))}</span>
            ${meta([p.bed, `혈액번호 ${unit}`])}
            <span class="ucard-dx">수혈 시작 ${run.at} · 15분 체크 ${run.chkAt}</span>
          </span>
          ${chip('15분 체크 필요', 'orange')}
        </button>`;
}

function urgentTab() {
  const items = urgentItems();
  const checks = trfDue();
  const quick = state.settings.quick.map((k) => MENU_ITEM[k]).filter(Boolean);
  return `
    <div class="hub-hello">
      <span class="hub-spark">${sparkles('hub-spark-u')}</span><span class="night-badge">${icon.moon}야간모드</span>
      <p class="hub-headline"><span class="gtext">긴급 처리 업무</span>가<br><span class="gtext">${items.length + checks.length}건</span> 기다리고 있습니다.</p>
    </div>
    <div class="ucards-scroll scroll">
      <div class="ucards">
        ${checks.map(checkCard).join('')}
        ${items.map(urgentCard).join('')}
      </div>
    </div>
    <div class="shortcuts">
      ${quick
        .map(
          (m) => `
        <button class="shortcut" data-act="start" data-go="${m.key}">
          <img class="${m.icon.startsWith('sc-') ? '' : 'tile'}" src="${asset3d(m.icon)}" alt="">
          <span>${esc(m.short || m.label)}</span>
        </button>`,
        )
        .join('')}
    </div>`;
}

/* ---------------- MY환자: 이름 / 위치 / 업무 정렬 ---------------- */
// one row per sample patient; `last`(마지막 처리 업무)의 `task`는 '업무' 정렬에만 쓰고, 칩 자체는 남은 오더
// 업무 수로 바꿔 보여준다(2026-12-02 요청: 완료 표시 대신 '남은 업무 N건', 없으면 칩 자체를 안 보여줌).
// v2.7.0 (2026-12-11 요청): 모유수유 유형 산모(김영희 · 이희정)도 같은 목록에 — 칩 '모유수유', 누르면 산모 업무 시트
const MY_MOTHERS = MOTHERS.filter((m) => m.my);
const myPatients = () => [
  ...PATIENTS.map((p) => ({ id: p.id, name: fullName(p), meta: [p.bed, p.detail], sex: p.sex, ...state.pt[p.id].last })),
  ...MY_MOTHERS.map((m) => ({ id: m.id, name: `${m.name}(${m.id})`, meta: [m.bed, m.detail], sex: 'f', task: 4, mother: true })),
];
/** 남은 오더 업무 수: 투약·채혈·수혈 중 실제로 대기 중인 것만 센다(투약 PRN만 남은 건 제외, 활력징후는 오더가 아니라 제외). */
const ordersLeft = (pid) => CARE_KINDS.filter((k) => taskStatus(k, pid).tone === 'wait').length;

const SORTS = [
  ['name', '이름'],
  ['ward', '위치'],
  ['task', '업무'],
];

function sortedPatients() {
  const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
  const cmp = {
    name: byName,
    ward: (a, b) => a.meta[0].localeCompare(b.meta[0]) || byName(a, b), // 병상 코드 = 병동-병실-병상
    task: (a, b) => a.task - b.task || byName(a, b),
  }[state.mySort.key];
  return myPatients().sort(cmp);
}

const sortRow = () =>
  `<div class="sort-row" role="group" aria-label="정렬">${SORTS.map(
    ([id, label]) =>
      `<button class="sort-chip${id === state.mySort.key ? ' on' : ''}" data-act="sort" data-sort="${id}" aria-pressed="${id === state.mySort.key}">${label}</button>`,
  ).join('')}</div>`;

const myRows = () =>
  sortedPatients()
    .map((p) => {
      if (p.mother) {
        return `
        <button class="myrow" data-key="${esc(p.name)}" data-act="my-mother" data-mid="${p.id}">
          <img class="myrow-ava" src="${asset3d('avatar-female')}" alt="">
          <span class="myrow-body"><span class="myrow-name">${esc(p.name)}</span>${meta(p.meta)}</span>
          ${chip('모유수유', 'pink')}
        </button>`;
      }
      const left = ordersLeft(p.id);
      return `
        <button class="myrow" data-key="${esc(p.name)}" data-act="my-patient" data-pid="${p.id}">
          <img class="myrow-ava" src="${asset3d(p.sex === 'f' ? 'avatar-female' : 'avatar-male')}" alt="">
          <span class="myrow-body"><span class="myrow-name">${esc(p.name)}</span>${meta(p.meta)}</span>
          ${left ? chip(`${left}건`, 'blue') : ''}
        </button>`;
    })
    .join('');

function myTab() {
  return `
    <div class="hub-hello">
      <span class="hub-spark">${sparkles('hub-spark-m')}</span>
      <p class="hub-headline">나의 환자리스트는<br><span class="gtext">${PATIENTS.length + MY_MOTHERS.length}명</span> 입니다.</p>
    </div>
    ${sortRow()}
    <div class="mylist">${myRows()}</div>`;
}

/** Re-sorts the list in place and slides each row from its old slot to the new one. */
function applySort(id) {
  if (state.mySort.key === id) return;
  state.mySort = { key: id, dir: 1 };
  const page = document.querySelector('.scr-hub .tab-my');
  if (!page) return;
  const list = page.querySelector('.mylist');
  const before = new Map([...list.children].map((r) => [r.dataset.key, r.getBoundingClientRect().top]));
  page.querySelector('.sort-row').outerHTML = sortRow();
  list.innerHTML = myRows();
  const r = stageRatio();
  for (const row of list.children) {
    const dy = (before.get(row.dataset.key) - row.getBoundingClientRect().top) / r;
    if (!dy) continue;
    row.style.transition = 'none';
    row.style.transform = `translateY(${dy}px)`;
    void row.offsetWidth;
    row.style.transition = 'transform 0.32s cubic-bezier(0.2, 0.8, 0.2, 1)';
    row.style.transform = '';
  }
}

/* ---------------- MY환자 → 산모 업무 시트 (v2.7.0): 산모아기확인 · 신생아별 모유수유 ---------------- */
function openMotherSheet(mid) {
  const m = MOTHERS.find((x) => x.id === mid);
  const row = (act, img, label, st, extra = '') => `
      <button class="opt task-opt" data-sheet-act="${act}"${extra}>
        <img class="ico3d tile" src="${asset3d(img)}" alt="">
        <span class="lbl">${esc(label)}</span>
        <span class="task-st wait">${esc(st)}</span>
        <span class="chev">${icon.chevronRight}</span>
      </button>`;
  openSheet(
    `<div class="sheet-head"><p class="sheet-title">${esc(m.name)}(${m.id})</p>${chip('모유수유', 'pink')}</div>
     <div class="sheet-sub task-sub">${meta([m.bed, m.detail])}<span class="task-dx">${esc(m.dx)}</span></div>
     <div class="sheet-list task-list">
       ${row('mb', 'mb-check', '산모아기확인', `신생아 ${m.babies.length}명`)}
       ${m.babies.map((b) => row('bm', 'mother-baby', `모유수유 · ${b.name}`, m.feed ? `${m.feed.how} ${m.feed.ml}ml` : '', ` data-code="${b.code}"`)).join('')}
     </div>`,
    {
      mb: () => {
        closeSheet();
        startMother('hub', m.barcode);
        toast(`${m.name} 산모의 팔찌를 스캔해 주세요.`);
      },
      bm: (t) => {
        closeSheet();
        startMilk('hub', t.dataset.code);
        toast('신생아 팔찌를 스캔해 주세요.');
      },
    },
  );
}

/* ---------------- MY환자 → 업무 선택 시트 ---------------- */
const TASKS = ['med', 'bld', 'trf', 'vital'];

/**
 * The patient's 투약 · 채혈 · 수혈 · 활력징후 with what is left today, plus 환자상세 보기.
 * `onTask(kind)`: what a picked task does (default: that task's 바코드 스캔; 스캔 passes the already-read wristband on).
 */
export function openTaskSheet(pid, { onTask = (k) => startMenu(k, pid) } = {}) {
  const p = patientById(pid);
  const last = state.pt[pid].last;
  const row = (k) => {
    const m = MENU_ITEM[k];
    const st = taskStatus(k, pid);
    return `
      <button class="opt task-opt${st.ok ? '' : ' off'}" data-sheet-act="${st.ok ? 'task' : 'none'}" data-k="${k}"${st.ok ? '' : ' aria-disabled="true"'}>
        <img class="ico3d${m.icon.startsWith('sc-') ? '' : ' tile'}" src="${asset3d(m.icon)}" alt="">
        <span class="lbl">${esc(m.label)}</span>
        <span class="task-st ${st.tone}">${esc(st.label)}</span>
        <span class="chev">${st.ok ? icon.chevronRight : ''}</span>
      </button>`;
  };
  openSheet(
    `<div class="sheet-head"><p class="sheet-title">${esc(fullName(p))}</p>${chip(last.chip, last.tone)}</div>
     <div class="sheet-sub task-sub">${meta([p.bed, p.detail])}<span class="task-dx">${esc(p.dx)}</span></div>
     <div class="sheet-list task-list">${TASKS.map(row).join('')}</div>
     <button class="opt task-detail" data-sheet-act="detail"><span class="ico">${icon.person}</span><span class="lbl">환자상세 보기</span><span class="chev">${icon.chevronRight}</span></button>`,
    {
      task: (t) => {
        closeSheet();
        onTask(t.dataset.k);
      },
      none: (t) => {
        const k = t.dataset.k;
        const st = taskStatus(k, pid);
        toast(st.tone === 'done' ? `금일 ${TASK_LABEL[k]}을 모두 완료했습니다.` : `${p.name} 환자의 ${TASK_LABEL[k]} 오더가 없습니다.`);
      },
      detail: () => {
        closeSheet();
        selectPatient(pid);
        go('detail');
      },
    },
  );
}

/* ---------------- 메뉴 6종 (v2.7.1: 전체 메뉴와 같은 목록) ---------------- */
function menuTab() {
  return `
    <div class="menu-grid">
      ${MENU.map(
        ([ico, label, goTo]) => `
        <button class="menu-tile" data-act="${goTo ? 'start' : 'todo'}" data-go="${goTo || ''}">
          <img src="${asset3d(ico)}" alt=""><span>${esc(label)}</span>
        </button>`,
      ).join('')}
    </div>`;
}

/* ---------------- paging: dots + horizontal swipe ---------------- */
const stageRatio = () => document.getElementById('stage').getBoundingClientRect().width / PAGE_W;

/**
 * AI 커맨드바(`.hub-foot`)가 퀵메뉴·탭 내용을 가리지 않도록, 설계값(150px/16px)이 아니라 실제 렌더된 위치로
 * 매번 다시 잰다(2026-12-02 요청) — 실제 기기(APK, WebView)에서는 `#stage`의 `zoom` 처리가 웹 미리보기와 달라
 * AI 커맨드바가 퀵메뉴 위에 겹쳐 보이는 문제가 있었다. `stageRatio()`와 같은 방식으로 실제 렌더 비율을 구해
 * 디자인 px로 바꿔 `--foot-clear`에 저장하면, `.hub-body`/`.tab-urgent`의 padding-bottom이 이를 그대로 쓴다.
 */
function syncFootGap() {
  const foot = document.querySelector('.scr-hub .hub-foot');
  if (!foot) return;
  const r = stageRatio();
  const gap = window.innerHeight - foot.getBoundingClientRect().top + 8; // +8px 여유
  document.documentElement.style.setProperty('--foot-clear', `${(gap / r).toFixed(2)}px`);
}
window.addEventListener('resize', syncFootGap);

function goTab(id) {
  state.hubTab = id;
  const el = document.querySelector('.scr-hub');
  if (!el) return;
  el.querySelector('.hub-track').style.transform = `translate3d(${-tabIndex(id) * PAGE_W}px, 0, 0)`;
  el.querySelectorAll('.hub-dots i').forEach((d, i) => d.classList.toggle('on', TABS[i] === id));
}

function attachSwipe(el) {
  const pager = el.querySelector('.hub-pager');
  const track = el.querySelector('.hub-track');
  let g = null; // current gesture
  let swallowClick = false;

  pager.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    g = { x: e.clientX, y: e.clientY, t: performance.now(), i: tabIndex(state.hubTab), dx: 0, axis: null };
    swallowClick = false;
  });
  pager.addEventListener('pointermove', (e) => {
    if (!g) return;
    const r = stageRatio();
    const mx = (e.clientX - g.x) / r;
    const my = (e.clientY - g.y) / r;
    if (!g.axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      g.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (g.axis === 'x') {
        pager.setPointerCapture(e.pointerId);
        track.classList.add('dragging');
        swallowClick = true;
      }
    }
    if (g.axis !== 'x') return;
    // rubber-band at the first/last page
    const atEdge = (g.i === 0 && mx > 0) || (g.i === TABS.length - 1 && mx < 0);
    g.dx = atEdge ? mx * 0.3 : mx;
    track.style.transform = `translate3d(${-g.i * PAGE_W + g.dx}px, 0, 0)`;
  });
  const end = () => {
    if (!g) return;
    if (g.axis === 'x') {
      track.classList.remove('dragging');
      const v = g.dx / Math.max(1, performance.now() - g.t); // design px per ms
      let i = g.i;
      if (g.dx < -PAGE_W * 0.18 || v < -0.35) i = Math.min(TABS.length - 1, i + 1);
      else if (g.dx > PAGE_W * 0.18 || v > 0.35) i = Math.max(0, i - 1);
      goTab(TABS[i]);
    }
    g = null;
  };
  pager.addEventListener('pointerup', end);
  pager.addEventListener('pointercancel', end);
  // a swipe must not also count as a tap on the card under the finger
  pager.addEventListener(
    'click',
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true,
  );
}

register('hub', {
  bg: 'screen',
  render: () => {
    const x = -tabIndex(state.hubTab) * PAGE_W;
    return `
      ${header({ title: `${NURSE.name}(${esc(state.room || '근무위치 미설정')})`, right: 'menu', titleAct: 'open-setting' })}
      <div class="hub-pager">
        <div class="hub-track" style="transform: translate3d(${x}px, 0, 0)">
          <div class="screen-body scroll hub-body tab-my">${myTab()}</div>
          <div class="screen-body hub-body tab-urgent">${urgentTab()}</div>
          <div class="screen-body scroll hub-body tab-menu">${menuTab()}</div>
        </div>
      </div>
      ${aiBar({ dots: `<div class="hub-dots" aria-hidden="true">${TABS.map((t) => `<i class="${t === state.hubTab ? 'on' : ''}"></i>`).join('')}</div>` })}`;
  },
  mount(el, params = {}) {
    attachSwipe(el);
    mountAiBar(el, params);
    onHubTab(goTab);
    syncFootGap();
  },
  actions: {
    ...AI_ACTIONS,
    sort: (t) => applySort(t.dataset.sort),
    // 사용자명 클릭 → 사용자설정 · 햄버거 아이콘 → 햄버거메뉴
    'open-setting': () => go('setting'),
    'hdr-menu': () => go('navmenu'),
    start: (t) => startMenu(t.dataset.go),
    // 긴급 처리 업무 → that task's 바코드 스캔 for the card's patient (the wristband is still scanned)
    urgent: (t) => startMenu(t.dataset.go, t.dataset.pid),
    // 수혈 15분 체크 → 체크 화면 (활력징후 · 이상반응)
    'trf-check': (t) => openCheck(t.dataset.pid, t.dataset.unit),
    'my-patient': (t) => openTaskSheet(t.dataset.pid),
    'my-mother': (t) => openMotherSheet(t.dataset.mid),
    todo: () => toast(TODO),
  },
  onBack: () => {
    if (aiBack()) return true;
    if (state.hubTab !== 'urgent') {
      goTab('urgent');
      return true;
    }
    return false;
  },
});

/** A 15분 체크 alarm fired while the hub is shown: 긴급 처리 업무 gets its card at once. */
export function refreshHub() {
  const page = document.querySelector('.scr-hub .tab-urgent');
  if (page) page.innerHTML = urgentTab();
}
