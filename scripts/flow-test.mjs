// End-to-end click-through of the prototype in headless Chrome/Edge (SSol design flow).
// usage: node scripts/flow-test.mjs [outDir]   (dev server on :5173; ?device emulates the PDA layout)
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Chrome first (headless Edge stopped starting after its 2026-11 update), Edge as a fallback.
const EXE =
  process.env.CHROME ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: true,
  pipe: true,
  userDataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'neo-flow-')),
  args: ['--no-first-run', '--disable-gpu', '--no-sandbox', '--disable-crash-reporter', '--disable-breakpad', '--disable-lcd-text'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

// MF52e: 1080×2160 px panel; emulate a 411×822 dp viewport with insets like Android 15
await page.setViewport({ width: 411, height: 822, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true });
await page.goto(`${process.env.BASE || 'http://127.0.0.1:5173/'}?device`, { waitUntil: 'load' });
await page.waitForSelector('html.ready');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = 0;
const screen = () => page.evaluate(() => document.querySelector('#screens .screen')?.className.match(/scr-([\w-]+)/)?.[1]);
const dialog = () => page.evaluate(() => document.querySelector('.dlg-title')?.textContent || '');
const hubTab = () =>
  page.evaluate(() => ['my', 'urgent', 'menu'][[...document.querySelectorAll('.hub-dots i')].findIndex((d) => d.classList.contains('on'))]);
async function shot(label) {
  step += 1;
  if (out) await page.screenshot({ path: path.join(out, `${String(step).padStart(2, '0')}_${label}.png`) });
}
async function tap(selector, label) {
  await page.waitForSelector(selector, { visible: true, timeout: 4000 });
  // centre the target first: list buttons stick to the bottom and would cover an item scrolled to the edge
  await page.$eval(selector, (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(60);
  await page.click(selector);
  await sleep(380);
  const s = await screen();
  const d = await dialog();
  console.log(`tap ${label.padEnd(26)} -> ${s}${d ? ` [${d}]` : ''}`);
  await shot(label);
  return s;
}
async function expect(name) {
  const s = await screen();
  if (s !== name) throw new Error(`expected screen ${name}, got ${s}`);
}
async function expectDialog(title) {
  const d = await dialog();
  if (d !== title) throw new Error(`expected popup "${title}", got "${d}"`);
}
// 활력징후 음성 입력: the demo sentence (headless Chrome has no microphone) → 입력하기
async function voiceDemo(label) {
  await tap('[data-act="vvoice"]', `${label}-voice`);
  await page.waitForSelector('.sheet.vv [data-sheet-act="demo"]', { visible: true });
  await page.click('.sheet.vv [data-sheet-act="demo"]');
  await waitFor(() => document.querySelector('.sheet.vv [data-sheet-act="apply"]')?.disabled === false, `${label} voice result`, 8000);
  const heard = await page.$eval('.sheet.vv .vv-text', (e) => e.textContent);
  await page.click('.sheet.vv [data-sheet-act="apply"]');
  await sleep(450);
  return heard;
}
// 수혈 목록: one card per 혈액팩 with its state (wait · half · ok · start · due · stop), and the footer buttons
const BAG_ST = ['wait', 'half', 'ok', 'start', 'due', 'stop'];
const bagsNow = () =>
  page.$$eval('.wcard.bag', (els, st) => els.map((e) => `${e.dataset.unit}:${[...e.classList].find((c) => st.includes(c))}`).join(' '), BAG_ST);
const footBtns = () => page.$$eval('.sticky-foot .btn', (els) => els.map((e) => e.textContent).join('|'));
// 투약 리스트: drag a card to the left / hold it (swipe.js)
async function swipeLeft(sel) {
  await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(80);
  const b = await (await page.$(sel)).boundingBox();
  const y = b.y + b.height / 2;
  await page.mouse.move(b.x + b.width - 30, y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width - 30 - i * 22, y), await sleep(16);
  await page.mouse.up();
  await sleep(350);
}
async function longPress(sel) {
  await page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
  await sleep(80);
  const b = await (await page.$(sel)).boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + 20);
  await page.mouse.down();
  await sleep(750);
  await page.mouse.up();
  await sleep(300);
}
async function scanWedge(code) {
  await page.keyboard.type(code, { delay: 5 });
  await page.keyboard.press('Enter');
  await sleep(450);
  console.log(`scan ${code.padEnd(25)} -> ${await screen()}`);
}
async function waitFor(fn, label, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(fn)) return;
    await sleep(150);
  }
  throw new Error(`timed out waiting for ${label}`);
}
async function command(text) {
  await page.click('.ai-input');
  await page.type('.ai-input', text);
  await sleep(100);
  const typing = await page.$eval('.ai-bar', (e) => e.classList.contains('typing'));
  if (!typing) throw new Error('AI bar did not switch to the ✓ button while typing');
  await page.keyboard.press('Enter');
  await sleep(420);
  console.log(`cmd  ${text.padEnd(25)} -> ${await screen()} / ${await hubTab()}`);
}

try {
  await shot('splash');
  await tap('[data-act="login-id"]', 'login-id');
  await tap('[data-act="login"]', 'login-empty-error');
  const err = await page.$eval('.login-error', (e) => getComputedStyle(e).visibility);
  if (err !== 'visible') throw new Error('login error not shown');
  await page.type('#emp', '20251234');
  await page.type('#pw', 'pass');
  await tap('[data-act="login"]', 'hub');
  await expect('hub');
  if ((await hubTab()) !== 'urgent') throw new Error('hub should open on 환자허브');

  // AI 커맨드바: text commands move between the pages
  await command('내 환자');
  if ((await hubTab()) !== 'my') throw new Error('"내 환자" should open MY환자');
  await tap('.sort-chip[data-sort="ward"]', 'sort-ward');
  const first = await page.$eval('.myrow .myrow-name', (e) => e.textContent);
  if (!first.startsWith('문가은')) throw new Error(`위치 sort wrong: ${first}`);
  await command('메뉴');
  if ((await hubTab()) !== 'menu') throw new Error('"메뉴" should open the menu page');
  // v2.7.1 (2026-12-11 요청): 메뉴 탭은 6개 업무만 (준비 중 메뉴 없음)
  const menuTiles = await page.$$eval('.menu-tile', (els) => els.map((e) => e.textContent.trim()).join(' / '));
  if (menuTiles !== '투약하기 / 채혈하기 / 수혈하기 / 활력징후 / 산모아기확인 / 모유수유') throw new Error(`메뉴 탭: ${menuTiles}`);
  if (await page.$('.menu-tile[data-act="todo"]')) throw new Error('준비 중 메뉴가 남아 있음');
  await command('긴급 업무');
  if ((await hubTab()) !== 'urgent') throw new Error('"긴급" should open 환자허브');

  // + menu → 사진 (사진 촬영 + 사진첨부 → one chip) → 바텀시트: 사진 촬영 환자 · 장비 · 기타 / 갤러리 → 장비 camera
  await tap('[data-act="ai-more"]', 'ai-more');
  const open = await page.$eval('.ai-chips', (e) => e.classList.contains('open'));
  if (!open) throw new Error('AI chips did not open');
  const hubChips = await page.$$eval('.hub-foot .ai-chip', (els) => els.map((e) => e.textContent).join(' / '));
  if (hubChips !== '음성메모 / 사진 / 스캔') throw new Error(`+ menu: ${hubChips}`);
  await tap('[data-act="ai-photo"]', 'ai-photo');
  const photoOpts = await page.$$eval('.sheet .photo-opt .lbl', (els) => els.map((e) => e.firstChild.textContent.trim()).join(' / '));
  if (photoOpts !== '환자 / 장비 / 기타 / 갤러리에서 선택') throw new Error(`사진 sheet: ${photoOpts}`);
  await tap('.photo-opt[data-k="device"]', 'photo-device');
  await expect('vcam');
  // the 촬영 모드 was picked on the sheet: no 환자 · 장비 · 기타 chips on the camera
  if (await page.$('.cam-modes, .cam-mode')) throw new Error('the camera should have no 촬영 모드 chips');
  const camHint = await page.$eval('.cam-hint', (e) => e.textContent);
  if (!camHint.startsWith('장비')) throw new Error(`장비 camera hint: ${camHint}`);
  const camChip = await page.$eval('.cam-patient', (e) => e.textContent);
  if (!camChip.startsWith('환자 미확인')) throw new Error(`camera should start without a patient: ${camChip}`);
  await page.keyboard.press('Escape');
  await sleep(400);
  await expect('hub');

  // voice button → recognised text → ✓ → 투약하기
  await page.click('[data-act="ai-go"]');
  await sleep(1800);
  const heard = await page.$eval('.ai-input', (e) => e.value);
  if (!heard) throw new Error('voice simulation left the field empty');
  await tap('[data-act="ai-go"]', 'voice-command');
  // "김철수 환자 투약하기" names the patient → their 투약 list first, locked until the wristband
  await expect('task');
  if (!(await page.$('.task-lock'))) throw new Error('a named patient should open the locked 투약 list');
  if (!(await page.$('.pcard.locked .pcard-lock'))) throw new Error('before the wristband the patient box should be 비활성 (환자 미확인)');
  await tap('[data-act="hdr-back"]', 'voice-command-leave');
  await tap('.dlg [data-sheet-act="ok"]', 'voice-command-leave-ok');
  await expect('hub');
  await command('투약'); // no patient → 바코드 스캔 first
  await expect('scan');

  // 바코드 스캔 → 뒤로가기 asks before leaving
  await tap('[data-act="hdr-back"]', 'scan-back');
  await expectDialog('환자정보 초기화');
  await tap('.dlg [data-sheet-act="cancel"]', 'reset-cancel');
  await expect('scan');
  await scanWedge('#FAIL');
  await expectDialog('바코드 인식 불가');
  await tap('.dlg [data-sheet-act="ok"]', 'fail-ok');
  // 환자 팔찌 → 환자정보 확인 (투약 목록은 흐림) + '투약 바코드 스캔' → 투약 바코드 → 활성화; 고위험약물 → 1차 인증
  await tap('[data-act="scan"]', 'med-wristband');
  await expect('task');
  if (!(await page.$('.task-drug .tube-hint')) || !(await page.$('.pcard.ok .pcard-ok'))) throw new Error('after the wristband: 환자 확인 + 투약 바코드 스캔 안내');
  if (await page.$('.task-drug [data-act="status-sheet"], .task-drug .mswipe')) throw new Error('the 투약 list stays inactive until the 투약 바코드');
  if ((await footBtns()) !== '투약 바코드 스캔') throw new Error(`투약 바코드 button: ${await footBtns()}`);
  // 2026-12-08: 환자카드 'ok' 아이콘(.pcard-ok)을 누르면 '환자정보 초기화' 확인 팝업(기존 뒤로가기와 같은 다이얼로그)
  await tap('.pcard-ok', 'pcard-ok-open');
  await expectDialog('환자정보 초기화');
  await tap('.dlg [data-sheet-act="cancel"]', 'pcard-ok-cancel');
  await expect('task');
  // 투약 플로우 변경 (2026-11-27): 투약 바코드를 스캔하면 바로 2차 인증으로 넘어가지 않고 약정보가 활성화된 목록을 보여준다
  await tap('[data-act="scan-drug"]', 'drug-scan');
  await expect('task');
  if (!(await page.$('.task-b'))) throw new Error('the drug scan should activate the 투약 list');
  // 2026-12-08: '약물 투약하기' 머리의 처방 스캔 초기화(.medlist-reset)는 환자 확인은 그대로 두고 투약 바코드 스캔만 되돌림
  if (!(await page.$('.medlist-reset'))) throw new Error('투약 바코드 스캔 후 처방 스캔 초기화 아이콘이 보여야 함');
  await tap('.medlist-reset', 'medlist-reset-open');
  await expectDialog('처방 스캔 초기화');
  await tap('.dlg [data-sheet-act="ok"]', 'medlist-reset-ok');
  await expect('task');
  if (!(await page.$('.task-drug .tube-hint')) || !(await page.$('.pcard.ok .pcard-ok'))) throw new Error('처방 스캔 초기화 후에도 환자 확인은 그대로 유지되어야 함');
  if (await page.$('.medlist-reset')) throw new Error('처방 스캔 초기화 후에는 그 아이콘이 다시 숨어야 함 (투약 바코드 재스캔 전)');
  await tap('[data-act="scan-drug"]', 'drug-scan-again');
  await expect('task');
  if (!(await page.$('.task-b'))) throw new Error('재스캔 후 다시 투약 list가 활성화되어야 함');
  // AI 커맨드바 '동작 예시' (2026-12-01 Figma 반영): 기본은 그라데이션 알약 버튼, 누르면 흰 입력창 바 + 바로가기
  // 3종으로 바뀐다(바로 이동하지 않음). 다시 누르면 알약 버튼으로 되돌아간다.
  await tap('.ai-cta', 'ai-bar-open');
  if (!(await page.$('.ai-wrap.active'))) throw new Error('커맨드바를 눌렀는데 활성화 상태가 안 됨');
  const aiChipLabels = await page.$$eval('.vai-quick .vai-chip', (els) => els.map((e) => e.textContent));
  if (aiChipLabels.join('|') !== '음성간호메모|사진|스캔하기') throw new Error(`투약 화면 바로가기: ${aiChipLabels}`);
  if ((await screen()) !== 'task') throw new Error('커맨드바를 눌렀다고 바로 음성메모로 넘어가면 안 됨');
  await tap('.ai-bar-btn', 'ai-bar-close');
  if (await page.$('.ai-wrap.active')) throw new Error('다시 누르면 접혀야 함');
  if (!(await page.$('.med-card.alert'))) throw new Error('고위험약물 should be flagged in the active list (no auto 인증)');
  if ((await footBtns()) !== '투약 바코드 스캔|2차 인증') throw new Error(`active list buttons: ${await footBtns()}`); // 고위험약물이 있으면 버튼이 '2차 인증'
  await scanWedge('D9999');
  await expectDialog('환자/처방 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'mismatch-ok');
  await tap('[data-act="prn-info"]', 'prn-popup');
  await expectDialog('PRN 처방');
  await tap('.dlg [data-sheet-act="ok"]', 'prn-ok');
  // '2차 인증' 버튼을 누르면 1차 인증부터 시작된다
  await tap('[data-act="administer"]', 'ham-first');
  await expect('ham');
  await tap('[data-act="hdr-close"]', 'ham-close-first');
  await expect('task');

  // sheets on the list (2차 인증을 마치기 전, 목록이 아직 열려있을 때 편집)
  await tap('.alarm-pill[data-id="o1"]', 'time-sheet');
  await tap('.sheet .opt[data-v="21:00"]', 'time-picked');
  await sleep(300);
  const t = await page.$eval('.alarm-pill[data-id="o1"]', (e) => e.textContent.trim());
  if (t !== '21:00') throw new Error(`time not updated: ${t}`);
  await tap('.tag[data-id="o3"]', 'status-sheet');
  await tap('.sheet .opt[data-v="H"]', 'status-H');
  await sleep(300);
  const st = await page.$eval('.tag[data-id="o3"]', (e) => e.textContent.trim() + '|' + e.className);
  if (!st.startsWith('H') || !st.includes('no')) throw new Error(`status not updated: ${st}`);
  if (await page.$('.tag.off[data-act]')) throw new Error('PRN status should not be selectable');
  if (await page.$('.alarm-pill.off[data-act]')) throw new Error('PRN time should not be selectable');

  // 투약 리스트 삭제: 왼쪽 스와이프 → 삭제 · 취소 (길게 누르기도 같음) → 사유 → 이번 투약에서 제외 · 되돌리기
  if (await page.$('.mswipe[data-id="o4"]')) throw new Error('PRN cards should not swipe');
  await swipeLeft('.mswipe[data-id="o1"] > .med-card');
  if (!(await page.$('.mswipe[data-id="o1"].open'))) throw new Error('swipe left should show 삭제 · 취소');
  await tap('.mswipe[data-id="o1"] [data-act="swipe-close"]', 'swipe-cancel');
  if (await page.$('.mswipe.open')) throw new Error('취소 should close the row');
  await longPress('.mswipe[data-id="o1"] > .med-card');
  if (!(await page.$('.mswipe[data-id="o1"].open'))) throw new Error('long-press should show 삭제 · 취소');
  await tap('.mswipe[data-id="o1"] [data-act="excl"]', 'excl-sheet');
  await tap('.sheet .opt[data-i="1"]', 'excl-N');
  await sleep(400);
  const ex = await page.evaluate(() => ({
    n: document.querySelector('.medlist-head .badge').textContent,
    head: document.querySelector('.excl-head')?.textContent,
    why: document.querySelector('.excl-row')?.textContent.replace(/\s+/g, ' '),
  }));
  console.log('제외:', ex);
  if (ex.n !== '총 4건' || !ex.head?.includes('1건') || !ex.why?.includes('금식')) throw new Error(`exclusion: ${JSON.stringify(ex)}`);
  await tap('[data-act="excl-undo"]', 'excl-undo');
  if (await page.$('.excl-head')) throw new Error('되돌리기 should put it back');
  await swipeLeft('.mswipe[data-id="o1"] > .med-card');
  await tap('.mswipe[data-id="o1"] [data-act="excl"]', 'excl-sheet-2');
  await tap('.sheet .opt[data-i="1"]', 'excl-N-2');
  await sleep(400);

  await tap('.pcard[data-act="patient-detail"] .pcard-row', 'detail');
  await expect('detail');
  // 2026-12-08: '금일 처방 플랜' 카드 머리에도 투약 바코드가 스캔된 상태면 같은 처방 스캔 초기화 아이콘이 보임
  // (클릭해도 카드가 펼쳐지지 않아야 함 — toggle-plan과 별개의 버튼)
  if (!(await page.$('.plan-head .medlist-reset'))) throw new Error('환자상세 금일 처방 플랜에도 처방 스캔 초기화 아이콘이 있어야 함');
  await tap('.plan-head .medlist-reset', 'detail-plan-reset-open');
  await expectDialog('처방 스캔 초기화');
  if (await page.$('.sort-chip')) throw new Error('초기화 아이콘을 눌렀다고 플랜 카드가 펼쳐지면 안 됨');
  await tap('.dlg [data-sheet-act="cancel"]', 'detail-plan-reset-cancel');
  await expect('detail');
  await tap('[data-act="hdr-back"]', 'back-to-task');
  await expect('task');
  // 커맨드바를 누르면 바로가기가 펼쳐지고(2026-12-01 반영), '음성간호메모' 칩을 눌러야 녹음으로 들어간다
  await tap('.ai-cta', 'task-ai-bar-open');
  await tap('.vai-chip[data-act="voice"]', 'voice-record');
  await sleep(5200);
  await shot('voice-transcribed');
  await page.type('#note', '안색이 좋지않음..');
  await tap('[data-act="send-note"]', 'voice-note-sent');
  await tap('[data-act="finish-record"]', 'voice-review');
  // 2026-12-09 Figma common-voice-02: 환자카드 · '음성간호메모 + 유형' 카드 · 검토 체크(기본 켬) · 시각/작성자 · 하단 고정 저장
  const vr = await page.evaluate(() => ({
    card: !!document.querySelector('.voice-review .pcard'),
    type: document.querySelector('.vr-type')?.textContent.trim(),
    check: !!document.querySelector('.vr-check.on'),
    meta: document.querySelector('.vr-meta')?.textContent,
    foot: !!document.querySelector('.scr-voice .screen-foot [data-act="save"]'),
  }));
  if (!vr.card || vr.type !== '투약하기' || !vr.check || !vr.meta?.includes('N20240182') || !vr.foot) throw new Error(`음성간호메모 검토 화면: ${JSON.stringify(vr)}`);
  await tap('.vr-check', 'voice-review-uncheck');
  if (await page.$('.vr-check.on')) throw new Error('검토 체크가 꺼져야 함');
  await tap('.vr-check', 'voice-review-recheck');
  await tap('[data-act="toggle-script"]', 'voice-script-open');
  if (!(await page.$eval('.resum', (e) => e.disabled))) throw new Error('다시 요약하기 should wait for a script edit');
  await page.click('.vr-chat [data-line="1"]');
  await page.keyboard.press('End');
  await page.keyboard.type(' (통증 2점)');
  await sleep(100);
  if (await page.$eval('.resum', (e) => e.disabled)) throw new Error('editing the script should enable 다시 요약하기');
  await tap('[data-act="resummarize"]', 'voice-resummarize');
  await sleep(1400);
  const edited = await page.$eval('.vr-chat [data-line="1"]', (e) => e.textContent);
  if (!edited.includes('(통증 2점)')) throw new Error('script edit was lost after re-summarising');
  await tap('[data-act="save"]', 'voice-done');
  await tap('[data-act="finish"]', 'back-to-task-2');
  await expect('task');

  // 다시 '2차 인증' 버튼 → 처음부터 (닫았을 때는 아무것도 저장되지 않았으므로 1차 인증부터)
  await tap('[data-act="administer"]', 'ham-again');
  await expect('ham');
  await tap('[data-act="next"]', 'ham-incomplete');
  await expectDialog('');
  for (let i = 0; i < 5; i++) await page.click(`.ham-check[data-i="${i}"]`), await sleep(120);
  await tap('[data-act="next"]', 'ham-second-popup');
  await expectDialog('고위험약물 2차 인증');
  await scanWedge('NURSE-RFID-77');
  const second = await page.$eval('.ham-nurse .v', (e) => e.textContent.trim());
  if (second !== '김수아 간호사 N23240183') throw new Error(`2nd nurse not set by RFID: ${second}`);
  // 전체 확인: one tap checks all 5, a second tap clears them, a third checks them again
  await tap('[data-act="check-all"]', 'ham-check-all');
  if ((await page.$$('.ham-check.on')).length !== 5) throw new Error('전체 확인 should check every item');
  await tap('[data-act="check-all"]', 'ham-uncheck-all');
  if ((await page.$$('.ham-check.on')).length !== 0) throw new Error('전체 확인 again should clear them');
  await tap('[data-act="check-all"]', 'ham-check-all-2');
  const cnt = await page.$eval('.ham-count', (e) => e.textContent);
  if (cnt !== '확인 항목 5 / 5') throw new Error(`check count: ${cnt}`);
  await tap('[data-act="next"]', 'ham-done');
  const who = await page.$$eval('.ham-who .v', (els) => els.map((e) => e.textContent.trim()).join(' / '));
  console.log('이중점검:', who);
  // 2026-11-30 요청: 2차 인증 완료 → 바로 투약수행 → 완료 화면 (목록으로 돌아가지 않고 한 번에 끝남)
  await tap('[data-act="next"]', 'done-after-ham');
  await expect('done');
  const exToast = await page.$eval('#toast', (e) => e.textContent);
  if (!exToast.includes('제외한 1건')) throw new Error(`투약수행 should record the exclusion: ${exToast}`);
  // 투약 수행 완료 화면 재구성 (2026-12-01 Figma 반영): 아이콘 없이 환자 요약 · 수행 요약 카드
  if (await page.$('.status-ico')) throw new Error('수행 완료 화면에 아이콘이 남아있음');
  const medDoneRows = await page.$$eval('.done-tcard .drow', (els) => els.map((e) => [e.children[0].textContent, e.children[1].textContent]));
  if (medDoneRows.length !== 3 || medDoneRows[0][0] !== '입력값' || !medDoneRows[0][1] || medDoneRows[0][1] === '-') {
    throw new Error(`투약 수행 요약 카드: ${JSON.stringify(medDoneRows)}`);
  }
  await tap('[data-act="ok"]', 'scan-after-done');
  await expect('scan');

  // 처방 먼저: the patient card warns that the wristband is not scanned yet
  await scanWedge('D1003');
  await expect('task');
  if (!(await page.$('.scan-warn'))) throw new Error('patient-scan warning missing');
  await scanWedge('P21212457');
  if (await page.$('.scan-warn')) throw new Error('warning should go away after the patient scan');
  const hist = await page.$$eval('.med-card', (els) => els.map((e) => e.querySelectorAll('.trow:not(.now)').length).join(','));
  console.log('history rows per card after administration:', hist);
  await tap('[data-act="hdr-menu"]', 'reset-menu');
  await expectDialog('환자정보 초기화');
  await tap('.dlg [data-sheet-act="ok"]', 'navmenu');
  await expect('navmenu');

  // ---------- 채혈하기 (햄버거메뉴 → 채혈하기, v2.6: 투약/채혈/수혈 메뉴 다시 분리) ----------
  if (await page.$('.nav-item[data-k="care3"]')) throw new Error('v2.6: 통합 메뉴(투약/채혈/수혈)가 남아 있음');
  const navTasks = await page.$$eval('.nav-item[data-k="med"], .nav-item[data-k="bld"], .nav-item[data-k="trf"]', (els) => els.length);
  if (navTasks < 3) throw new Error(`햄버거메뉴에 투약하기·채혈하기·수혈하기가 따로 있어야 함: ${navTasks}`);
  // v2.7.1: 전체 메뉴는 분류 제목 없이 6개
  const navItems = await page.$$eval('.nav-item', (els) => els.map((e) => e.dataset.k).join(','));
  if (navItems !== 'med,bld,trf,vital,mother,milk') throw new Error(`전체 메뉴: ${navItems}`);
  if (await page.$('.nav-g')) throw new Error('전체 메뉴에 분류 제목이 남아 있음');
  await tap('.nav-item[data-k="bld"]', 'bld-scan');
  await expect('wscan');
  // 채혈관 before the patient → asks for the patient first
  await scanWedge('B1001');
  await expectDialog('환자 스캔 필요');
  await tap('.dlg [data-sheet-act="ok"]', 'bld-patient-first');
  await tap('[data-act="scan"]', 'bld-patient');
  await expect('wtask');
  if ((await footBtns()) !== '채혈관 바코드 스캔') throw new Error(`first tube button: ${await footBtns()}`);
  await scanWedge('B9999');
  await expectDialog('환자/채혈관 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'bld-mismatch-ok');
  await tap('[data-act="scan-tube"]', 'bld-tube-1');
  if ((await footBtns()) !== '다른 채혈관 바코드 스캔') throw new Error(`2nd tube button: ${await footBtns()}`);
  await scanWedge('B1001');
  const dup = await page.$eval('.badge.count-grad', (e) => e.textContent);
  if (dup !== '채혈관 1/2') throw new Error(`a repeated tube must not count twice: ${dup}`);
  await tap('[data-act="scan-tube"]', 'bld-tube-2');
  // 채혈 확인 옆에도 짧은 이름의 스캔 버튼이 항상 짝지어 있음 (2026-11-27 요청, v2.6에도 유지)
  if ((await footBtns()) !== '채혈관 스캔|채혈 확인') throw new Error(`confirm buttons: ${await footBtns()}`);
  const okCards = await page.$$eval('.wcard.tube.ok', (els) => els.length);
  if (okCards !== 2) throw new Error(`confirmed tubes: ${okCards}`);
  await tap('[data-act="blood-confirm"]', 'bld-done');
  await expect('wdone');
  const doneTitle = await page.$eval('.status-title', (e) => e.textContent);
  if (doneTitle !== '채혈 완료') throw new Error(`done title: ${doneTitle}`);
  // started from the 햄버거메뉴 (업무 메뉴): 확인 → 채혈하기 바코드 스캔
  await tap('[data-act="ok"]', 'bld-scan-again');
  await expect('wscan');
  await tap('[data-act="hdr-back"]', 'bld-leave');
  await tap('.dlg [data-sheet-act="ok"]', 'hub-from-bld');
  await expect('hub');

  // ---------- 수혈하기: 혈액팩마다 카드 · 혈액백 = 혈액번호 + 혈액제제 바코드 · 항목마다 이중확인 → 수혈 시작 기록 ----------
  await command('수혈');
  await expect('wscan');
  await scanWedge('T1002'); // Red Cell's 혈액제제 first: it names 김철수, the wristband is still missing
  await expect('wtask');
  if (!(await page.$('.scan-warn'))) throw new Error('수혈: patient-scan warning missing');
  await scanWedge('P21212457');
  await expect('wtask'); // no auto check: the list first
  if (await page.$('.scan-warn')) throw new Error('수혈: warning should go away after the wristband');
  if (await page.$('.wcard .alarm-pill')) throw new Error('수혈 list should not have the time / flag row');
  const hintNow = () => page.$eval('.tube-hint', (e) => e.textContent);
  if (!(await hintNow()).includes('혈액번호를 스캔')) throw new Error(`the 혈액제제 read first should ask for its 혈액번호: ${await hintNow()}`);
  // one card per 혈액팩 (White Cell 1 + Red Cell 7), each with its n/m 단위
  const kimCards = await page.$$eval('.wcard.bag .badge', (els) => els.map((e) => e.textContent));
  if (kimCards.length !== 8 || kimCards[0] !== '1/8 단위' || kimCards[7] !== '8/8 단위') throw new Error(`김철수 혈액팩 cards: ${kimCards}`);
  await scanWedge('0918039240'); // White Cell's 혈액번호 with Red Cell's 혈액제제
  await expectDialog('혈액번호/혈액제제 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'trf-pair-mismatch-ok');
  await scanWedge('0918039242'); // 혈액번호 first …
  if ((await bagsNow()).split(' ')[2] !== '0918039242:half') throw new Error(`half-scanned bag: ${await bagsNow()}`);
  await scanWedge('T1002'); // … then its 혈액제제
  const kimUnits = await bagsNow();
  console.log('김철수 혈액팩:', kimUnits);
  if (!kimUnits.includes('0918039242:ok') || !kimUnits.includes('0918039241:wait')) throw new Error(`bag not confirmed: ${kimUnits}`);
  if ((await footBtns()) !== '혈액 스캔|수행하기') throw new Error(`수혈 buttons: ${await footBtns()}`);
  await tap('[data-act="perform"]', 'trf-check-first');
  await expect('ham');
  const trfTitle = await page.$eval('.ham-hero .status-title', (e) => e.textContent);
  if (trfTitle !== '수혈하기 1차 인증') throw new Error(`trf check title: ${trfTitle}`);
  const kimBag = await page.$eval('.ham-card .ham-sub', (e) => e.textContent);
  if (!kimBag.includes('0918039242') || !kimBag.includes('3/8 단위')) throw new Error(`이중 인증 is for the confirmed bag: ${kimBag}`);
  for (let i = 0; i < 4; i++) await page.click(`.ham-check[data-i="${i}"]`), await sleep(120);
  await tap('[data-act="next"]', 'trf-second-popup');
  await expectDialog('고위험수행 이중 확인');
  await scanWedge('NURSE-RFID-77');
  const rows = await page.$$eval('.ham-nurse', (els) => els.map((e) => (e.classList.contains('filled') ? '■' : '□') + e.textContent.trim()).join(' / '));
  console.log('수혈 2차:', rows);
  if (!rows.startsWith('■1차') || !rows.includes('김수아 간호사 N23240183')) throw new Error('수혈 2차 rows wrong');
  for (let i = 0; i < 4; i++) await page.click(`.ham-check[data-i="${i}"]`), await sleep(120);
  await tap('[data-act="next"]', 'trf-check-done');
  await tap('[data-act="next"]', 'trf-started');
  await expect('trfdone'); // 이중 확인 완료 → 수혈 시작 기록 (수혈 진행 화면 없음, 종료 시각 없음)
  // 수행 완료 화면 재구성 (2026-12-01 Figma 반영): 아이콘·bagHead 대신 환자 요약 · 수행 요약 카드.
  const kimStart = await page.evaluate(() => ({
    title: document.querySelector('.status-title').textContent,
    rows: [...document.querySelectorAll('.done-tcard .drow')].map((e) => [e.children[0].textContent, e.children[1].textContent]),
    old: !!document.querySelector('svg.bag, [data-act="speed"], [data-act="stop"], [data-act="complete"], .tr-sub, .tr-name'),
  }));
  console.log('김철수 수혈 시작:', kimStart);
  if (
    kimStart.title !== '수혈 시작' ||
    kimStart.rows.length !== 4 ||
    kimStart.rows[0][0] !== '입력값' ||
    !kimStart.rows[0][1].includes('0918039242') ||
    !kimStart.rows[0][1].includes('3/8 단위') ||
    kimStart.rows[1][0] !== '수행일시' ||
    kimStart.rows[2][0] !== '15분 체크' ||
    kimStart.rows[3][0] !== '담당자' ||
    kimStart.old
  ) {
    throw new Error(`김철수 수혈 시작 record wrong: ${JSON.stringify(kimStart)}`);
  }
  if (!(await page.$('[data-act="patient-detail"]'))) throw new Error('수혈 시작 화면 카드는 환자상세로 이동해야 함');
  // started from the 업무 메뉴 (AI 커맨드바 '수혈'): 확인 → 수혈하기 바코드 스캔
  await tap('[data-act="ok"]', 'trf-scan-again');
  await expect('wscan');
  await scanWedge('P21212457');
  await expect('wtask');
  const kimStarted = await page.$eval('.wcard.bag[data-unit="0918039242"] .bag-st', (e) => e.textContent);
  if (!kimStarted.includes('수혈 시작') || !kimStarted.includes('예정')) throw new Error(`started bag card: ${kimStarted}`);
  // 15분 알람 (시연 15초): the open list marks the bag, a popup asks for the check
  await waitFor(() => document.querySelector('.dlg-title')?.textContent === '수혈 15분 체크', '15분 체크 알람', 25000);
  const alarm1 = await page.$eval('.tra-box', (e) => e.textContent.replace(/\s+/g, ' ').trim());
  console.log('15분 체크 알람:', alarm1);
  if (!alarm1.includes('김철수') || !alarm1.includes('0918039242')) throw new Error(`alarm: ${alarm1}`);
  if (!(await page.$('.wcard.bag.due [data-act="trf-check"]'))) throw new Error('the bag card should ask for the check');
  await tap('.dlg [data-sheet-act="ok"]', 'trf-check-15');
  await expect('trfcheck');
  if (!(await page.$('.pcard.ok .pcard-ok'))) throw new Error('15분 체크: 환자카드 + 환자정보 초기화 버튼');
  await tap('[data-act="react"][data-i="1"]', 'trf-react-chill');
  const stopBtn = await page.$eval('.screen-foot .btn', (e) => e.textContent);
  if (stopBtn !== '이상반응 · 수혈 중단') throw new Error(`reaction button: ${stopBtn}`);
  await tap('[data-act="check-stop"]', 'trf-react-stop');
  await expectDialog('수혈 중단');
  await tap('.dlg [data-sheet-act="ok"]', 'trf-stopped');
  await expect('trfdone');
  const kimStop = await page.evaluate(() => ({
    title: document.querySelector('.status-title').textContent,
    reason: document.querySelectorAll('.done-tcard .drow')[2]?.children[1].textContent || '',
  }));
  console.log('김철수 수혈 중단:', kimStop);
  if (kimStop.title !== '수혈 중단' || !kimStop.reason.includes('오한')) throw new Error('김철수 수혈 중단 record wrong');
  await tap('[data-act="ok"]', 'trf-back-to-list'); // back to the screen before the check
  await expect('wtask');
  if (!(await bagsNow()).includes('0918039242:stop')) throw new Error(`stopped bag: ${await bagsNow()}`);
  await tap('[data-act="hdr-menu"]', 'trf-leave');
  await tap('.dlg [data-sheet-act="ok"]', 'navmenu-from-trf');
  await expect('navmenu');

  // ---------- 활력징후 ----------
  await tap('.nav-item[data-k="vital"]', 'vital-scan');
  await expect('wscan');
  await tap('[data-act="scan"]', 'vital-task');
  await expect('vital');
  if ((await page.$eval('#root', (e) => e.dataset.bg)) !== 'green') throw new Error('활력징후 should use the green theme');
  if (await page.$('.scr-vital [data-act="mode"]')) throw new Error('활력징후 should not have 플랜 / 실시간');
  // AI 커맨드바가 상단에 활성 스타일로 (2026-11-30 Figma neo-vital-task-01 활성화). 누르면(2026-12-01 반영) 그 아래
  // 바로가기 3종(활력징후는 '환자모니터')이 초록 테마로 펼쳐지고, 바로 음성메모로 넘어가지는 않는다.
  if (!(await page.$('.task-top .ai-bar-btn'))) throw new Error('활성화 상태는 AI 커맨드바 스타일이어야 함');
  if (await page.$('.task-top > .btn-ai')) throw new Error('활성화 상태에 옛 AI 버튼(잠금 상태용)이 남아있음');
  await tap('.ai-cta', 'vital-ai-bar-open');
  const vitalQuick = await page.$$eval('.vai-quick .vai-chip', (els) => els.map((e) => e.textContent));
  if (vitalQuick.join(',') !== '음성간호메모,환자모니터,스캔하기') throw new Error(`활력징후 바로가기 3종: ${vitalQuick}`);
  if ((await screen()) !== 'vital') throw new Error('커맨드바를 눌렀다고 바로 음성메모로 넘어가면 안 됨');
  await tap('.ai-bar-btn', 'vital-ai-bar-close');
  // cells start empty, the previous record under each one
  const firstCells = await page.$$eval('.vval', (els) => els.map((e) => e.value).join(''));
  if (firstCells) throw new Error(`활력징후 cells should start empty: ${firstCells}`);
  const prevSbp = await page.$eval('.vt-row[data-k="SBP"] .vt-meta', (e) => e.textContent.replace(/\s+/g, ' ').trim());
  if (!prevSbp.includes('09/17 15:30') || !prevSbp.includes('직전') || !prevSbp.includes('118')) throw new Error(`previous SBP: ${prevSbp}`);
  if ((await page.$eval('.hdr-title', (e) => e.textContent)) !== '활력징후') throw new Error('활력징후 header should be the 업무명');
  // tapping an empty cell fills the previous value (selected, so typing replaces it)
  await page.click('.vval[data-k="DBP"]');
  await sleep(150);
  const dbpFilled = await page.$eval('.vval[data-k="DBP"]', (e) => [e.value, e.selectionStart, e.selectionEnd].join(','));
  if (dbpFilled !== '76,0,2') throw new Error(`tap should fill the previous DBP, selected: ${dbpFilled}`);
  if (!(await page.$('.vt-row[data-k="PR"] .vt-prevval b.danger'))) throw new Error('a previous 경고 value should be red');
  await tap('[data-act="vstep"][data-k="SBP"][data-d="1"]', 'vital-sbp-plus'); // from the previous 118
  const sbp = await page.$eval('.vval[data-k="SBP"]', (e) => e.value);
  if (sbp !== '119') throw new Error(`SBP stepper: ${sbp}`);
  // 변화량 배지: 118→119는 ▲ 상승(빨강), 아직 안 건드린 DBP는 '0mmHg'(직전과 동일, 2026-12-07 Figma neo-vital-task-01)
  const sbpDelta = await page.$eval('.vt-row[data-k="SBP"] .vdelta', (e) => e.textContent + '|' + e.className);
  if (!sbpDelta.startsWith('▲ 1mmHg') || !sbpDelta.includes('up')) throw new Error(`SBP 변화량 배지: ${sbpDelta}`);
  await page.click('.vval[data-k="BT"]', { clickCount: 3 });
  await page.type('.vval[data-k="BT"]', '39.2');
  await sleep(150);
  const bt = await page.$eval('.vt-row[data-k="BT"] .vval', (e) => e.className);
  if (!bt.includes('danger')) throw new Error(`BT flag: ${bt}`);
  // 측정 시간 변경: 가운데 다이얼로그, '실시간' 배지 + 10분 단위 −/+ (2026-11-30 Figma neo-vital-time-01)
  await tap('[data-act="time-sheet"]', 'vital-time-sheet');
  await expectDialog('측정 시간 변경');
  if (!(await page.$('.dlg.vtime .vtime-tag .chip.on'))) throw new Error('측정 시간 변경에 실시간 배지가 없음');
  await page.click('.dlg.vtime [data-sheet-act="step"][data-d="1"]');
  await page.click('.dlg.vtime [data-sheet-act="step"][data-d="1"]');
  await page.click('.dlg.vtime [data-sheet-act="step"][data-d="-1"]');
  const picked = await page.$eval('.dlg.vtime [data-v]', (e) => e.textContent);
  await tap('.dlg.vtime [data-sheet-act="ok"]', 'vital-time-ok');
  const foot = await page.$eval('.vtime-btn b', (e) => e.textContent);
  if (foot !== picked) throw new Error(`측정 시간 not applied: ${foot} (picked ${picked})`);
  // 초기화 empties the cells; 음성 입력 fills all six, then BT is corrected by hand and saved
  await tap('[data-act="vreset"]', 'vital-reset');
  if (await page.$$eval('.vval', (els) => els.some((e) => e.value))) throw new Error('초기화 should empty the cells');
  await tap('[data-act="save"]', 'vital-save-empty');
  if (!(await page.$eval('#toast', (e) => e.textContent)).includes('1개 이상')) throw new Error('a VS without any value must not be saved');
  const vHeard = await voiceDemo('vital');
  const voiced = await page.$$eval('.vval', (els) => els.map((e) => e.value).join(' '));
  console.log('음성 입력:', vHeard, '→', voiced);
  if (voiced.split(' ').filter(Boolean).length !== 6) throw new Error(`voice should fill all six: ${voiced}`);
  // 확인 팝업은 전체 6항목을 보여주고, 미입력은 '-'로 표시 (2026-11-30 Figma neo-vital-check-01)
  await page.click('.vval[data-k="RR"]', { clickCount: 3 });
  await page.keyboard.press('Backspace');
  await tap('[data-act="save"]', 'vital-save-missing');
  await expectDialog('활력징후');
  const vconfirmRows = await page.$$eval('.dlg.vconfirm .prn-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  if (vconfirmRows.length !== 6) throw new Error(`활력징후 확인 팝업은 6항목을 모두 보여줘야 함: ${vconfirmRows}`);
  if (!vconfirmRows.some((r) => r.startsWith('RR') && r.includes('-'))) throw new Error(`미입력 RR이 '-'로 보이지 않음: ${vconfirmRows}`);
  if (!(await page.$eval('.dlg.vconfirm .tube-hint', (e) => e.textContent)).includes('RR')) throw new Error('미입력 안내에 RR이 없음');
  await tap('.dlg [data-sheet-act="cancel"]', 'vital-save-missing-cancel');
  await page.click('.vval[data-k="RR"]', { clickCount: 3 });
  await page.type('.vval[data-k="RR"]', '18');
  await page.click('.vval[data-k="BT"]', { clickCount: 3 });
  await page.type('.vval[data-k="BT"]', '37.9');
  // 저장 전 확인 팝업 (2026-11-27): 입력값을 보여주고 저장을 한 번 더 확인받는다
  await tap('[data-act="save"]', 'vital-save-confirm');
  await expectDialog('활력징후');
  await tap('.dlg [data-sheet-act="ok"]', 'vital-done');
  await expect('wdone');
  await tap('[data-act="ok"]', 'vital-scan-again');
  await expect('wscan');
  await scanWedge('P21212457');
  await tap('.pcard[data-act="patient-detail"] .pcard-row', 'vital-detail');
  await expect('detail');
  // 환자상세 재구성 (2026-11-30 Figma 반영): 상단 AI 커맨드바 · 기본정보+진료상세 통합 카드 · PRN 카드 · 한글 표기 · 활력징후 한 줄 목록
  if (!(await page.$('.ai-bar-btn'))) throw new Error('환자상세 상단에 AI 커맨드바가 없음');
  const infoRows = await page.$$eval('.detail > .dcard:first-of-type .drow', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  if (infoRows.length !== 8 || !infoRows.join(' ').includes('진료과') || !infoRows.join(' ').includes('담당의')) throw new Error(`환자상세 통합 카드(8행 기대): ${infoRows}`);
  const allergyText = await page.$eval('.dcard.allergy .pills', (e) => e.textContent);
  if (!allergyText.includes('페니실린')) throw new Error(`약물이상반응 한글 표기 누락: ${allergyText}`);
  if (!(await page.$('.dcard.prn'))) throw new Error('처방오더(PRN) 카드가 없음');
  const saved = await page.$$eval('.vrow', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' | '));
  console.log('임상관찰기록:', saved);
  if (!saved.includes('37.9')) throw new Error('saved BT not shown on the detail screen');
  const savedAt = await page.$eval('.dcard.vitals .dcard-meta', (e) => e.textContent);
  if (!savedAt.includes(picked)) throw new Error(`saved 측정 시간: ${savedAt} (picked ${picked})`);
  if (!(await page.$eval('.dcard.vitals .gchip.green', (e) => e.textContent)).includes('이상징후')) throw new Error('이상징후 배지 없음');
  // 음성간호메모 · 금일 처방 플랜 카드 → 새 화면이 아니라 그 자리에서 펼침/접힘 (2026-12-01 Figma 반영)
  await tap('[data-act="toggle-memo"]', 'detail-expand-memo');
  await expect('detail');
  if (!(await page.$('.memo-group-head'))) throw new Error("'전체' 탭은 그룹으로 보여야 함");
  // 김철수는 그룹이 2개(투약하기·병동라운딩)라 첫 그룹만 보고 판단한다(다른 그룹의 body와 섞이면 안 됨)
  const firstGroupOpen = () => page.$eval('.memo-group', (el) => !!el.querySelector('.memo-group-body'));
  await tap('.memo-group-head', 'memo-group-collapse');
  if (await firstGroupOpen()) throw new Error('그룹 접기가 동작하지 않음');
  await tap('.memo-group-head', 'memo-group-expand');
  if (!(await firstGroupOpen())) throw new Error('그룹 펼치기가 동작하지 않음');
  await tap('.sort-chip[data-t="perform"]', 'memo-tab-perform');
  // 2026-12-02 요청: '수행별'도 '전체'와 같은 2줄 머리 스타일을 쓰되, 접고 펼 그룹이 아니라 꺽쇠는 없어야 함
  if (!(await page.$('.memo-group-head'))) throw new Error("'수행별' 탭도 '전체'와 같은 2줄 머리로 보여야 함");
  if (await page.$('.memo-group-head .chev')) throw new Error("'수행별' 카드 머리는 그룹이 아니므로 접기 꺽쇠가 없어야 함");
  await tap('[data-act="toggle-memo"]', 'detail-collapse-memo');
  if (await page.$('.memo-tabs')) throw new Error('음성간호메모 카드를 접었는데 탭이 그대로 보임');
  await tap('[data-act="toggle-plan"]', 'detail-expand-plan');
  if (!(await page.$('.sort-chip[data-t="bld"]'))) throw new Error('금일 처방 플랜 카드가 펼쳐지지 않음');
  await tap('.sort-chip[data-t="bld"]', 'plan-tab-bld');
  const bldOnlyCount = await page.$$eval('.med-card', (els) => els.length);
  if (bldOnlyCount !== 2) throw new Error(`채혈 탭 카드 수: ${bldOnlyCount}`);
  await tap('[data-act="toggle-plan"]', 'detail-collapse-plan');
  if (await page.$('.med-card')) throw new Error('금일 처방 플랜 카드를 접었는데 목록이 그대로 보임');
  await expect('detail');
  // 측정 일시 · 측정자 줄은 아이콘·굵게 없이 좌우 배치 (2026-12-01 Figma 반영, '트렌드 보기' 버튼은 삭제)
  if (await page.$('.vhist-toggle')) throw new Error("'트렌드 보기' 버튼은 더 이상 없어야 함");
  const vmetaSpans = await page.$$eval('.dcard.vitals .vmeta', (els) => [...els[0].children].map((e) => e.textContent.trim()));
  if (vmetaSpans.length !== 2) throw new Error(`측정 일시 · 측정자는 두 칸이어야 함: ${vmetaSpans}`);

  // ---------- 사용자설정: alarms and quick menu change the hub ----------
  await tap('[data-act="hdr-menu"]', 'detail-menu');
  await tap('.dlg [data-sheet-act="ok"]', 'navmenu-from-detail');
  await tap('[data-act="home"]', 'home');
  await expect('hub');
  await tap('[data-act="open-setting"]', 'setting');
  await expect('setting');
  // 김철수's 투약 is done (above); the other 5 (강태우·문가은 투약, 서동건·안소율 V/S, 정민호 수혈) are still urgent
  const statOf = () => page.$eval('.set-stat b', (e) => e.textContent);
  if ((await statOf()) !== '5건') throw new Error(`긴급처리업무 after 김철수 투약: ${await statOf()}`);
  // v2.6: 투약·채혈·수혈 알림 버튼을 다시 업무마다 따로 — 수혈만 끄면 정민호만 빠짐
  if (await page.$('.tgl[data-k="care"]')) throw new Error('v2.6: 통합 알림 토글(간호수행)이 남아 있음');
  for (const k of ['med', 'bld', 'trf']) if (!(await page.$(`.tgl[data-k="${k}"]`))) throw new Error(`알림 토글 없음: ${k}`);
  // v2.7.1: 메뉴별 알림도 분류 없이 6개
  const alarmKeys = await page.$$eval('.set-alarms .tgl', (els) => els.map((e) => e.dataset.k).join(','));
  if (alarmKeys !== 'med,bld,trf,vital,mother,milk' || (await page.$('.set-ghead'))) throw new Error(`메뉴별 알림: ${alarmKeys}`);
  await tap('.tgl[data-k="trf"]', 'alarm-trf-off');
  if ((await statOf()) !== '4건') throw new Error(`긴급처리업무 count after turning 수혈 off: ${await statOf()}`);
  await tap('.tgl[data-k="med"]', 'alarm-med-off');
  if ((await statOf()) !== '2건') throw new Error(`긴급처리업무 count after turning 투약 off: ${await statOf()}`);
  await tap('.tgl[data-k="med"]', 'alarm-med-on');
  await tap('.tgl[data-k="trf"]', 'alarm-trf-on');
  if ((await statOf()) !== '5건') throw new Error(`긴급처리업무 count after turning back on: ${await statOf()}`);
  // 경과 시간 설정은 목록 줄을 눌러 상세 알림 설정 화면에서 조정 (업무마다 각각)
  await tap('.set-row-lbl[data-k="trf"]', 'alarm-detail-open');
  await expect('alarm-detail');
  const stepVOf = (k) => page.$eval(`.vstep[data-k="${k}"]`, (e) => e.closest('.stp').querySelector('.stp-v').textContent);
  if ((await stepVOf('trf')) !== '15분') throw new Error(`수혈 경과 기본값: ${await stepVOf('trf')}`);
  await tap('.vstep[data-act="alarm-min"][data-k="trf"][data-d="-1"]', 'alarm-trf-10');
  if ((await stepVOf('trf')) !== '10분') throw new Error(`수혈 경과 after -1: ${await stepVOf('trf')}`);
  if (await page.$('.vstep[data-k="med"]')) throw new Error('수혈 상세 알림 설정에 투약 항목이 섞여 있음');
  await tap('[data-act="hdr-back"]', 'alarm-detail-back');
  await expect('setting');
  // v2.7.1: 퀵 슬롯은 분류 단계 없이 6개 메뉴에서 바로 선택
  await tap('.set-slot[data-i="3"]', 'slot4-list');
  const slotOpts = await page.$$eval('.sheet .opt', (els) => els.map((e) => e.dataset.v).join(','));
  if (slotOpts !== 'med,bld,trf,vital,mother,milk') throw new Error(`퀵 슬롯 목록: ${slotOpts}`);
  await tap('.sheet .opt[data-v="milk"]', 'slot4-milk');
  await sleep(300);
  await tap('[data-act="hdr-close"]', 'hub-after-setting');
  await expect('hub');
  const hub = await page.evaluate(() => ({
    head: document.querySelector('.tab-urgent .hub-headline').textContent.replace(/\s+/g, ' '),
    chips: [...document.querySelectorAll('.ucard .gchip')].map((e) => e.textContent).join(' / '),
    tasks: [...document.querySelectorAll('.ucard-tname')].map((e) => e.textContent).join(' / '),
    pids: [...document.querySelectorAll('.ucard[data-pid]')].map((e) => e.dataset.pid).join(' / '),
    quick: [...document.querySelectorAll('.shortcut span')].map((e) => e.textContent).join(' / '),
  }));
  console.log('hub after settings:', hub);
  if (!hub.head.includes('5건') || !hub.chips.includes('수혈 10분경과') || hub.pids.includes('21212457')) throw new Error('alarm settings not applied to 긴급 처리 업무');
  if (!hub.quick.endsWith('모유수유')) throw new Error('quick slot 4 not applied');
  // v2.6 퀵메뉴 기본값: 투약하기 · 채혈하기 · 활력징후 (+ 4번째 슬롯은 방금 바꾼 모유수유)
  if (!hub.quick.startsWith('투약하기 / 채혈하기 / 활력징후')) throw new Error(`v2.6 quick menu: ${hub.quick}`);
  // v2.6: 긴급 카드는 업무마다 한 장 (투약 · 채혈 · 수혈 · V/S)
  if (hub.tasks !== '투약 / 투약 / V/S / V/S / 수혈') throw new Error(`긴급 card 업무명: ${hub.tasks}`);

  // ---------- 사용자 설정 → 주사실 설정 (2026-12-09: 햄버거메뉴 타일에서 사용자 설정 상단 카드로 이동) ----------
  await tap('[data-act="hdr-menu"]', 'navmenu-2');
  await expect('navmenu');
  if (await page.$('.nav-tile[data-act="room"]')) throw new Error('햄버거메뉴엔 주사실 설정이 없어야 함');
  await tap('[data-act="open-setting"]', 'setting-from-navmenu');
  await expect('setting');
  await tap('.set-room', 'room-sheet');
  await tap('.sheet .opt[data-v="항암주사실"]', 'room-picked');
  await sleep(300);
  const room = await page.$eval('.set-room span', (e) => e.textContent);
  if (room !== '항암주사실') throw new Error(`주사실 not shown: ${room}`);
  const setMeta = await page.$eval('.set-meta', (e) => e.textContent);
  if (!setMeta.includes('직책 : 책임간호사') || !setMeta.includes('진료과 : 내분비내과')) throw new Error(`사용자 정보: ${setMeta}`);
  await tap('[data-act="hdr-close"]', 'navmenu-from-setting');
  await expect('navmenu');
  await tap('[data-act="hdr-close"]', 'hub-from-navmenu');
  await expect('hub');

  // ---------- 음성간호메모 메인 → 환자별 검토 ----------
  await command('메모 목록'); // + → 음성메모 now records right away; the list is a command / hamburger tile
  await expect('vmain');
  const before = await page.$eval('.vmain .hub-headline', (e) => e.textContent.replace(/\s+/g, ' '));
  await tap('.myrow[data-pid="21212457"]', 'vpatient'); // 김철수 (2026-11-30: 강태우·정민호에도 메모가 생겨 더는 목록 첫 줄이 아님)
  await expect('vpatient');
  await tap('.sort-chip[data-t="perform"]', 'vpatient-perform'); // 전체 탭은 그룹이라 nth-of-type(2)가 다른 뜻이 됨 — 수행별 평면 목록에서 확인
  const firstType = await page.$eval('.memo-group .memo-group-head b', (e) => e.textContent);
  if (firstType !== '투약하기') throw new Error(`saved memo should be listed first: ${firstType}`);
  // .memo-group들은 .memo-tabs(div)와 섞여 있어 nth-of-type(2)로는 '2번째 카드'를 못 집는다 — 앞서 다른
  // .memo-group이 있는(= 2번째 이후) 카드로 선택한다.
  await tap('.memo-group ~ .memo-group [data-act="script"]', 'memo-script-open');
  await tap('.memo-check:not(.on)', 'memo-reviewed');
  const left = await page.$$eval('.memo-group .gchip', (els) => els.map((e) => e.textContent).join(' / '));
  if (left.includes('확인대기')) throw new Error(`memo still 확인대기: ${left}`);
  await tap('[data-act="tab"][data-t="round"]', 'memo-round');
  await tap('[data-act="hdr-back"]', 'vmain-2');
  const after = await page.$eval('.vmain .hub-headline', (e) => e.textContent.replace(/\s+/g, ' '));
  console.log('확인대기:', before, '→', after);
  if (before === after) throw new Error('확인대기 count did not change');

  // ---------- 로그아웃: settings back to default ----------
  await command('로그아웃');
  await expectDialog('로그아웃 안내');
  await tap('.dlg [data-sheet-act="ok"]', 'logout');
  await expect('splash');
  await tap('[data-act="login-id"]', 'login-again');
  await page.type('#emp', '20251234');
  await page.type('#pw', 'pass');
  await tap('[data-act="login"]', 'hub-again');
  const reset = await page.$eval('.tab-urgent .hub-headline', (e) => e.textContent.replace(/\s+/g, ' '));
  if (!reset.includes('6건')) throw new Error(`settings should reset on logout: ${reset}`);

  // ---------- 샘플 환자별 업무 ----------
  const title = () => page.$eval('.hdr-title', (e) => e.textContent.trim());
  // the patient's 이름(등록번호) is in the patient box / strip, the header shows the 업무명
  const shownPatient = () =>
    page.evaluate(() => {
      const n = document.querySelector('#screens .screen .pn');
      return n ? `${n.textContent}${n.parentElement.querySelector('.pid').textContent}` : '';
    });
  const expectTitle = async (t) => {
    if (/\(\d{8}\)$/.test(t)) {
      if ((await shownPatient()) !== t) throw new Error(`expected patient ${t}, got ${await shownPatient()}`);
      if (/\(\d{8}\)/.test(await title())) throw new Error(`the header should show the 업무명, not ${await title()}`);
      return;
    }
    if ((await title()) !== t) throw new Error(`expected header ${t}, got ${await title()}`);
  };
  const urgentHead = () => page.$eval('.tab-urgent .hub-headline', (e) => e.textContent.replace(/\s+/g, ' '));
  const leaveToHub = async (label) => {
    await tap('[data-act="hdr-back"]', label);
    await tap('.dlg [data-sheet-act="ok"]', `${label}-ok`);
    await expect('hub');
  };
  const goMy = async () => {
    await command('내 환자');
    if ((await hubTab()) !== 'my') throw new Error('MY환자 page did not open');
  };
  const sheetRows = () =>
    page.$$eval('.sheet .task-opt', (els) => els.map((e) => `${e.dataset.k}:${e.querySelector('.task-st').textContent}${e.classList.contains('off') ? '(off)' : ''}`).join(' / '));
  const passChecks = async (n, label) => {
    for (let i = 0; i < n; i++) await page.click(`.ham-check[data-i="${i}"]`), await sleep(100);
    await tap('[data-act="next"]', `${label}-second`);
    await scanWedge('NURSE-RFID-77');
    for (let i = 0; i < n; i++) await page.click(`.ham-check[data-i="${i}"]`), await sleep(100);
    await tap('[data-act="next"]', `${label}-check-done`);
    await tap('[data-act="next"]', `${label}-task`);
  };

  // 정민호 수혈: v2.6에서는 긴급 카드가 업무마다 한 장 — 수혈 카드를 누르면 수혈하기 단독 화면으로 바로 들어간다.
  // the scan button reads 정민호's wristband
  await tap('.ucard[data-go="trf"][data-pid="20812233"]', 'urgent-trf-jmh');
  await expect('wtask');
  await expectTitle('정민호(20812233)');
  // 환자허브에서 고른 환자: 환자정보 비활성 + 수혈 오더 흐리게 → 환자 팔찌 스캔 → 활성
  const jmhLocked = await page.evaluate(() => ({
    card: !!document.querySelector('.pcard.locked .pcard-lock'),
    list: !!document.querySelector('.task-lock .wcards .wcard'),
    button: document.querySelector('.sticky-foot .btn')?.textContent,
  }));
  if (!jmhLocked.card || !jmhLocked.list || jmhLocked.button !== '환자 팔찌 스캔') throw new Error(`정민호 수혈 before the wristband: ${JSON.stringify(jmhLocked)}`);
  await tap('[data-act="scan-patient"]', 'jmh-wristband');
  await expect('wtask');
  if (!(await page.$('.pcard.ok .pcard-ok')) || (await page.$('.task-lock'))) throw new Error('정민호: the wristband should activate the patient box and the list');
  // 수혈 오더 straight away — no 처방 스캔 step; nothing to give until a bag's two barcodes are scanned
  const jmhList = await page.evaluate(() => ({
    status: document.querySelector('.status-title')?.textContent || '',
    cards: [...document.querySelectorAll('.wcard .wcard-name')].map((e) => e.textContent.trim()),
    button: document.querySelector('.sticky-foot .btn')?.textContent,
  }));
  console.log('정민호 수혈 목록:', jmhList);
  if (jmhList.status || jmhList.cards.length !== 2 || jmhList.button !== '혈액 바코드 스캔') throw new Error('정민호: wristband should open the 수혈하기 list (2 혈액팩)');
  await scanWedge('T1002'); // 김철수's 혈액 제제
  await expectDialog('환자/처방 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'jmh-mismatch-ok');
  // bag 1: the scan button reads its 혈액번호, then its 혈액제제; only that bag is given, 0918039312 stays 대기
  await tap('[data-act="scan-bag"]', 'jmh-bag1-unit');
  await tap('[data-act="scan-bag"]', 'jmh-bag1-code');
  if ((await bagsNow()) !== '0918039311:ok 0918039312:wait') throw new Error(`정민호 bag 1: ${await bagsNow()}`);
  await tap('[data-act="perform"]', 'jmh-check-first');
  await expect('ham');
  const jmhUnits = await page.$eval('.ham-card .ham-sub', (e) => e.textContent);
  if (!jmhUnits.includes('0918039311') || !jmhUnits.includes('1/2 단위')) throw new Error(`정민호 혈액번호: ${jmhUnits}`);
  await passChecks(4, 'jmh');
  await expect('trfdone');
  // started from the 환자허브 (긴급 카드): 확인 → 환자허브
  await tap('[data-act="ok"]', 'jmh-hub');
  await expect('hub');
  // 15분 알람 → 나중에: the check waits in 긴급 처리 업무
  await waitFor(() => document.querySelector('.dlg-title')?.textContent === '수혈 15분 체크', '정민호 15분 체크 알람', 25000);
  await tap('.dlg [data-sheet-act="later"]', 'jmh-alarm-later');
  await expect('hub');
  const dueCard = await page.$eval('.ucard.due[data-pid="20812233"]', (e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
  console.log('긴급 처리 업무 15분 체크:', dueCard);
  if (!dueCard.includes('15분 체크 필요') || !dueCard.includes('0918039311')) throw new Error(`15분 체크 card: ${dueCard}`);
  await tap('.ucard.due[data-pid="20812233"]', 'jmh-check-1');
  await expect('trfcheck');
  await tap('[data-act="check-ok"]', 'jmh-check-empty');
  if ((await screen()) !== 'trfcheck') throw new Error('the 15분 체크 needs its vitals');
  await voiceDemo('jmh-check-1');
  await tap('[data-act="check-ok"]', 'jmh-check-ok-1');
  await expect('hub');
  if (await page.$('.ucard.due')) throw new Error('the recorded check should leave 긴급 처리 업무');
  // bag 2 (same 항목) again: its 혈액번호 only, no new 이중 인증 (명령으로 재진입 — 위와 같은 이유)
  await command('정민호 수혈');
  await expect('wtask');
  await tap('[data-act="scan-patient"]', 'jmh-wristband-2');
  const jmhBag1 = await page.$eval('.wcard.bag[data-unit="0918039311"] .bag-st', (e) => e.textContent);
  if (!jmhBag1.includes('이상 없음')) throw new Error(`bag 1 after its check: ${jmhBag1}`);
  await scanWedge('0918039999'); // not this patient's blood
  await expectDialog('환자/처방 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'jmh-unit-mismatch-ok');
  await scanWedge('0918039311');
  if ((await page.$eval('#toast', (e) => e.textContent)) !== '이미 수혈을 시작한 혈액입니다.') throw new Error('a started bag should be refused');
  await scanWedge('0918039312');
  if ((await bagsNow()) !== '0918039311:start 0918039312:ok') throw new Error(`정민호 bag 2: ${await bagsNow()}`);
  await tap('[data-act="perform"]', 'jmh-start-2');
  await expect('trfdone'); // no 이중 인증 for the same 항목
  const bag2 = await page.$eval('.done-tcard .drow', (e) => e.children[1].textContent);
  if (bag2 !== '0918039312 2/2 단위') throw new Error(`bag 2: ${bag2}`);
  if (await page.$('.tr-note')) throw new Error('no 혈액팩 left: no note');
  await tap('[data-act="ok"]', 'jmh-hub-2');
  await expect('hub');
  if (!(await urgentHead()).includes('5건')) throw new Error(`정민호 수혈 card should be gone: ${await urgentHead()}`);
  if (await page.$('.ucard[data-pid="20812233"]')) throw new Error('정민호 긴급 card still shown');
  // bag 2's alarm → 체크하기 → 이상 없음
  await waitFor(() => document.querySelector('.dlg-title')?.textContent === '수혈 15분 체크', '정민호 2nd alarm', 25000);
  await tap('.dlg [data-sheet-act="ok"]', 'jmh-check-2');
  await expect('trfcheck');
  await voiceDemo('jmh-check-2');
  await tap('[data-act="check-ok"]', 'jmh-check-ok-2');
  await expect('hub');

  // MY환자 → 강태우 → 업무 선택 시트
  await goMy();
  // 2026-12-02 요청: MY환자 칩은 마지막 처리 업무 대신 남은 오더 업무 수 — 정민호는 수혈만 끝나서 투약(대기)+채혈(대기) 2건 남음
  const jmhChip = await page.$eval('.myrow[data-pid="20812233"] .gchip', (e) => e.textContent);
  if (jmhChip !== '2건') throw new Error(`정민호 MY chip: ${jmhChip}`);
  await tap('.myrow[data-pid="20733345"]', 'my-ktw');
  const ktwRows = await sheetRows();
  console.log('강태우 업무:', ktwRows);
  // v2.6: 업무 선택 시트도 투약 · 채혈 · 수혈 · 활력징후 각각 (수혈은 오더가 없어 비활성)
  if (ktwRows !== 'med:대기 3건 / bld:대기 1관 / trf:오더 없음(off) / vital:17:00 예정') throw new Error(`강태우 sheet: ${ktwRows}`);
  await tap('.sheet .task-opt[data-k="med"]', 'ktw-med');
  // a chosen patient: their 투약 list first, locked until the wristband is scanned
  await expect('task');
  await expectTitle('강태우(20733345)');
  if (!(await page.$('.task-lock .med-card'))) throw new Error('강태우: the 투약 list should open locked');
  if (await page.$('.task-lock [data-act="status-sheet"], .task-lock [data-act="time-sheet"], .task-lock .mswipe')) throw new Error('a locked list must not be editable');
  if ((await footBtns()) !== '환자 팔찌 스캔') throw new Error(`locked list button: ${await footBtns()}`);
  if (!(await page.$('.pcard.locked'))) throw new Error('강태우: patient box should be 비활성 before the wristband');
  const ktwCard = await page.$eval('.pcard', (e) => e.textContent.replace(/\s+/g, ' '));
  if (!ktwCard.includes('케톤산증') || !ktwCard.includes('033-05-01')) throw new Error(`강태우 card: ${ktwCard}`);
  if (await page.$('.pcard .mini-badge.infection')) throw new Error('강태우 has no infection — no icon');
  await scanWedge('P21212457'); // another patient's wristband is asked about
  await expectDialog('환자 불일치');
  await tap('.dlg [data-sheet-act="cancel"]', 'ktw-other-cancel');
  await expectTitle('강태우(20733345)');
  await tap('[data-act="scan-patient"]', 'ktw-wristband'); // 강태우's wristband → 환자 확인, 투약 바코드를 기다림
  await expect('task');
  if (await page.$('.pcard.locked')) throw new Error('강태우: patient box should be 활성 after the wristband');
  if (!(await page.$('.tube-hint'))) throw new Error('강태우: 투약 바코드 스캔 안내 expected');
  if ((await footBtns()) !== '투약 바코드 스캔') throw new Error(`before the drug scan: ${await footBtns()}`);
  await scanWedge('D1001'); // 김철수's 처방: 불일치
  await expectDialog('환자/처방 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'ktw-mismatch-ok');
  await scanWedge('D2001'); // 인슐린 처방 스캔 → 묶음처방이라 염화칼륨도 함께 목록이 활성화됨
  await expect('task'); // 바코드 스캔 직후 자동으로 인증을 띄우지 않고 약정보가 먼저 활성화됨
  if (!(await page.$('.med-card.alert'))) throw new Error('강태우: 염화칼륨(고위험약물) should be flagged without an auto 인증');
  // 고위험약물이 있으면 수행 버튼이 '2차 인증' (스캔 버튼과 짝지어짐)
  if ((await footBtns()) !== '투약 바코드 스캔|2차 인증') throw new Error(`강태우 buttons: ${await footBtns()}`);
  await tap('[data-act="administer"]', 'ktw-ham-first');
  await expect('ham');
  const ktwHam = await page.$eval('.ham-drug', (e) => e.textContent);
  if (!ktwHam.includes('염화칼륨')) throw new Error(`강태우 고위험약물: ${ktwHam}`);
  // taking the 고위험약물 out of this round drops the 이중 인증; 되돌리기 needs it again
  await tap('[data-act="hdr-close"]', 'ktw-ham-close');
  await expect('task');
  const kcl = await page.$$eval('.mswipe[data-id]', (els) => els.find((e) => e.textContent.includes('염화칼륨'))?.dataset.id);
  await swipeLeft(`.mswipe[data-id="${kcl}"] > .med-card`);
  await tap(`.mswipe[data-id="${kcl}"] [data-act="excl"]`, 'ktw-excl');
  await tap('.sheet .opt[data-i="3"]', 'ktw-excl-H');
  await sleep(400);
  const kt = await page.$eval('#toast', (e) => e.textContent);
  if (!kt.includes('이중 인증 없이')) throw new Error(`강태우 exclusion toast: ${kt}`);
  if ((await footBtns()) !== '투약 바코드 스캔|투약수행') throw new Error(`excluding the 고위험약물 should drop the 2차 인증: ${await footBtns()}`);
  await tap('[data-act="excl-undo"]', 'ktw-undo');
  const undoToast = await page.$eval('#toast', (e) => e.textContent);
  if (!undoToast.includes('이중 인증이 다시 필요')) throw new Error(`강태우 undo toast: ${undoToast}`);
  if ((await footBtns()) !== '투약 바코드 스캔|2차 인증') throw new Error(`되돌리기 should need the 2차 인증 again: ${await footBtns()}`);
  await tap('[data-act="administer"]', 'ktw-ham-again');
  await expect('ham');
  await passChecks(5, 'ktw');
  // 2차 인증 완료 → 바로 투약수행 → 완료 화면
  await expect('done');
  // started from the 환자허브 (MY환자): 확인 → 환자허브, the MY환자 page it came from
  await tap('[data-act="ok"]', 'ktw-hub');
  await expect('hub');
  if ((await hubTab()) !== 'my') throw new Error(`투약 from MY환자 should come back to MY환자: ${await hubTab()}`);

  // 강태우를 다시 골라 남은 채혈을 채혈하기 단독 화면에서 처리
  await tap('.myrow[data-pid="20733345"]', 'my-ktw-2');
  if ((await sheetRows()) !== 'med:완료 1(off) / bld:대기 1관 / trf:오더 없음(off) / vital:17:00 예정') console.log('강태우 업무(2):', await sheetRows());
  await tap('.sheet .task-opt[data-k="bld"]', 'ktw-bld');
  await expect('wtask');
  if (!(await page.$('.pcard.locked'))) throw new Error('강태우 채혈: should open locked');
  await tap('[data-act="scan-patient"]', 'ktw-bld-wristband');
  await expect('wtask');
  await scanWedge('B2001');
  if ((await footBtns()) !== '채혈관 스캔|채혈 확인') throw new Error(`강태우 채혈 buttons: ${await footBtns()}`);
  await tap('[data-act="blood-confirm"]', 'ktw-bld-done');
  await expect('wdone');
  await tap('[data-act="ok"]', 'ktw-bld-ok');
  await expect('hub');
  if ((await hubTab()) !== 'my') throw new Error('강태우 채혈 완료 후에도 MY환자 탭으로 돌아가야 함');

  // 업무 메뉴로 시작한 투약 → 바코드 스캔 화면; another wristband there switches the patient (덮어쓰기)
  await command('투약');
  await expect('scan');
  await scanWedge('P20655321');
  await expect('task');
  await expectTitle('서동건(20655321)');
  await leaveToHub('sdg-leave');

  // a patient without that order: 강태우 has no 수혈
  await command('강태우 수혈');
  await expectDialog('수행할 오더 없음');
  await tap('.dlg [data-sheet-act="ok"]', 'ktw-no-trf-ok');
  await expect('hub');

  // 긴급 처리 업무 → 안소율 활력징후 (이상치 재확인): same flow as 활력징후, saving clears the card
  await tap('.ucard[data-pid="20876654"]', 'urgent-vital-asy');
  await expect('vital');
  await expectTitle('안소율(20876654)');
  if (!(await page.$('.pcard.locked')) || !(await page.$('.task-lock .vcard'))) throw new Error('안소율 활력징후 should open locked');
  if (!(await page.$eval('.vval[data-k="SBP"]', (e) => e.disabled))) throw new Error('VS inputs must be disabled before the wristband');
  await tap('[data-act="scan-patient"]', 'asy-wristband');
  await expect('vital');
  if (!(await page.$('.pcard.ok')) || (await page.$('.task-lock'))) throw new Error('안소율: the wristband should activate 활력징후');
  await scanWedge('P20876654');
  await expect('vital'); // the same wristband again: '이미 확인된 환자입니다.', values kept
  // the abnormal previous values are shown in colour (이상치 재확인)
  if (!(await page.$('.vt-row[data-k="SBP"] .vt-prevval b.danger'))) throw new Error('안소율 previous SBP should be 경고');
  // 사진 입력: the monitor photo fills the cells it could read (BT is not on the monitor: stays empty)
  // .vphoto-btn specifically: the AI 커맨드바 '환자모니터' 칩도 같은 data-act지만 접혀 있다(2026-12-01 반영)
  await tap('.vphoto-btn', 'asy-photo');
  await expect('vcam');
  const fillCam = await page.evaluate(() => ({ title: document.querySelector('.hdr-title').textContent, modes: !!document.querySelector('.cam-modes') }));
  if (fillCam.title !== '활력징후 사진 입력' || fillCam.modes) throw new Error(`사진 입력 camera: ${JSON.stringify(fillCam)}`);
  await sleep(1800); // the demo camera settles on the monitor
  await tap('[data-act="shoot"]', 'asy-photo-shoot');
  await waitFor(() => !!document.querySelector('.scr-vital'), '사진 입력 → 활력징후', 9000);
  await sleep(300);
  const photoVals = await page.$$eval('.vval', (els) => els.map((e) => `${e.dataset.k}=${e.value}`).join(' '));
  console.log('사진 입력:', photoVals, '|', await page.$eval('#toast', (e) => e.textContent));
  if (photoVals !== 'SBP=125 DBP=81 PR=66 RR=17 BT= SpO2=98') throw new Error(`사진 입력 values: ${photoVals}`);
  for (const [k, v] of [['SBP', '108'], ['PR', '92']]) {
    await page.click(`.vval[data-k="${k}"]`, { clickCount: 3 });
    await page.type(`.vval[data-k="${k}"]`, v);
  }
  // 빈 칸이 있어도 저장 (저장 전 확인 팝업에 미입력 안내가 함께 보임)
  await tap('[data-act="save"]', 'asy-vital-save-confirm');
  await expectDialog('활력징후');
  await tap('.dlg [data-sheet-act="ok"]', 'asy-vital-done');
  await expect('wdone');
  // 수행 완료 화면 재구성 (2026-12-01 Figma 반영): 미입력 안내 문구 대신, '입력값' 행이 입력된 항목만 나열한다.
  const asyInput = await page.$eval('.done-tcard .drow', (e) => e.children[1].textContent);
  if (asyInput.includes('BT') || !asyInput.includes('SBP')) throw new Error(`partial save 입력값: ${asyInput}`);
  // started from the 환자허브 (긴급 카드): 확인 → 환자허브
  await tap('[data-act="ok"]', 'asy-hub');
  await expect('hub');
  if (!(await urgentHead()).includes('3건')) throw new Error(`안소율 card should be gone: ${await urgentHead()}`);

  // MY환자 → 문가은 채혈 (2관), another patient's tube is 불일치 — v2.6: 채혈하기 · 투약하기를 각각 단독 화면에서
  await goMy();
  await tap('.myrow[data-pid="21033456"]', 'my-mge');
  await tap('.sheet .task-opt[data-k="bld"]', 'mge-bld');
  await expect('wtask');
  await expectTitle('문가은(21033456)');
  if (!(await page.$('.pcard.locked')) || !(await page.$('.task-lock .wcard.tube'))) throw new Error('문가은 채혈 should open locked');
  await scanWedge('P21033456'); // the PDA scan button reads the wristband
  await expect('wtask');
  if (await page.$('.pcard.locked') || (await page.$('.task-lock'))) throw new Error('문가은: the wristband should activate 채혈');
  await scanWedge('B1001'); // 김철수's 채혈관
  await expectDialog('환자/채혈관 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'mge-mismatch-ok');
  await tap('[data-act="scan-tube"]', 'mge-tube-1');
  await tap('[data-act="scan-tube"]', 'mge-tube-2');
  await tap('[data-act="blood-confirm"]', 'mge-bld-done');
  await expect('wdone');
  const mgeBldIn = await page.$eval('.done-tcard .drow', (e) => e.children[1].textContent);
  if (!mgeBldIn.includes('Ca, Mg, P')) throw new Error(`문가은 채혈 입력값: ${mgeBldIn}`);
  await tap('[data-act="ok"]', 'mge-hub');
  await expect('hub');
  if ((await hubTab()) !== 'my') throw new Error('MY환자로 시작한 채혈은 수행 완료 후 그 탭으로 돌아가야 함');
  // 이어서 투약하기 (글루콘산칼슘)
  await tap('.myrow[data-pid="21033456"]', 'my-mge-med');
  await tap('.sheet .task-opt[data-k="med"]', 'mge-med');
  await expect('task');
  await tap('[data-act="scan-patient"]', 'mge-med-wristband');
  await tap('[data-act="scan-drug"]', 'mge-drug');
  // 약물 투약하기 '실시간' 모드 (2026-12-10 요청): 이번 회차 예정 시간 줄(⏰ 17:00 · Y · 담당자)은 숨기고 지난 기록 줄은 유지
  const nowRows = () => page.$$eval('.scr-task .trow.now', (els) => els.length);
  const planNow = await nowRows();
  await tap('[data-act="mode"][data-mode="live"]', 'mge-live');
  if ((await nowRows()) !== 0) throw new Error('실시간 모드: 예정 시간 줄이 보이면 안 됨');
  if (!(await page.$('.scr-task .trow:not(.now)'))) throw new Error('실시간 모드: 지난 투약 기록 줄은 남아야 함');
  await tap('[data-act="mode"][data-mode="plan"]', 'mge-plan');
  if (!planNow || (await nowRows()) !== planNow) throw new Error(`플랜 모드: 예정 시간 줄 ${planNow} → ${await nowRows()}`);
  if ((await footBtns()) !== '투약 바코드 스캔|투약수행') throw new Error(`문가은 투약 buttons: ${await footBtns()}`);
  await tap('[data-act="administer"]', 'mge-med-done');
  await expect('done');
  const mgeMedIn = await page.$eval('.done-tcard .drow', (e) => e.children[1].textContent);
  if (!mgeMedIn.includes('글루콘산칼슘')) throw new Error(`문가은 투약 입력값: ${mgeMedIn}`);
  await tap('[data-act="ok"]', 'mge-hub-after-med');
  await expect('hub');
  if ((await hubTab()) !== 'my') throw new Error('MY환자로 시작한 투약은 수행 완료 후 그 탭으로 돌아가야 함');
  await goMy();
  await tap('.myrow[data-pid="21033456"]', 'my-mge-2');
  const mgeRows = await sheetRows();
  console.log('문가은 업무:', mgeRows);
  if (!mgeRows.includes('bld:완료')) throw new Error(`문가은 채혈 should be done: ${mgeRows}`);
  await tap('.sheet .task-detail', 'mge-detail');
  await expect('detail');
  await expectTitle('문가은(21033456)');
  const mge = await page.evaluate(() => ({
    allergy: document.querySelector('.allergy .pills').textContent.trim(),
    infection: document.querySelector('.infection .pills').textContent.trim(),
    ai: document.querySelector('[data-act="toggle-memo"] .dcard-title small').textContent,
  }));
  console.log('문가은 상세:', mge);
  if (mge.allergy !== 'Codeine(코데인)' || mge.infection !== '없음' || mge.ai !== '총 2건') throw new Error('문가은 detail wrong');
  await tap('[data-act="hdr-back"]', 'mge-detail-back');
  await expect('hub');

  // 음성간호메모 메인 → 서동건's memos
  await tap('[data-act="hdr-menu"]', 'navmenu-memos');
  await tap('[data-act="memos"]', 'vmain-3');
  await expect('vmain');
  const memoRows = await page.$$eval('.memo-rows .myrow-name', (els) => els.map((e) => e.textContent).join(' / '));
  // 2026-11-30: 강태우·정민호의 ai 요약도 memos 항목으로 합쳐서 이제 6명 모두 목록에 보임(가나다순)
  if (memoRows !== '강태우(20733345) / 김철수(21212457) / 문가은(21033456) / 서동건(20655321) / 안소율(20876654) / 정민호(20812233)')
    throw new Error(`vmain rows: ${memoRows}`);
  // 2026-11-30 요청: 음성간호메모 메인에 뒤로가기 버튼 추가
  await tap('[data-act="hdr-back"]', 'vmain-back');
  await expect('navmenu');
  await tap('[data-act="memos"]', 'vmain-again');
  await expect('vmain');
  await tap('[data-act="open-memos"][data-pid="20655321"]', 'vpatient-sdg');
  await expectTitle('서동건(20655321)');
  await tap('.sort-chip[data-t="perform"]', 'vpatient-sdg-perform'); // 탭이 이전 환자에서 넘어온 값일 수 있어 명시적으로 고정
  const sdgMemo = await page.$eval('.memo-group .memo-group-head b', (e) => e.textContent);
  if (sdgMemo !== '활력징후') throw new Error(`서동건 memo: ${sdgMemo}`);
  await tap('[data-act="hdr-back"]', 'vmain-4');
  await tap('[data-act="hdr-menu"]', 'navmenu-home');
  await tap('[data-act="home"]', 'hub-plus');
  await expect('hub');

  // ---------- AI 커맨드바 + 4종 (환자 없이 시작) ----------
  const plus = async (act, label) => {
    await tap('[data-act="ai-more"]', `${label}-more`);
    await tap(`[data-act="${act}"]`, label);
  };
  // + → 사진 → 바텀시트: wound (환자) · device (장비) · other (기타) · gallery
  const photoPick = async (k, label) => {
    await plus('ai-photo', `${label}-sheet`);
    await tap(k === 'gallery' ? '.photo-opt[data-sheet-act="gallery"]' : `.photo-opt[data-k="${k}"]`, label);
  };
  // 음성메모: 녹음 → 검토 → 저장 (환자 팔찌 스캔) → 목록
  await plus('ai-voice-memo', 'free-memo');
  await expect('voice');
  await expectTitle('음성메모');
  // the transcript appears line by line; the 2nd line is the patient's
  await waitFor(() => document.querySelectorAll('.tl-who').length >= 2, 'patient line', 6000);
  const speaker = await page.$$eval('.tl-who', (els) => els.map((e) => e.textContent).join(' | '));
  if (!speaker.includes('환자 ')) throw new Error(`unknown-patient speaker expected: ${speaker}`);
  // the 녹음 input's + is the same menu as the AI 커맨드바; leaving asks first
  await tap('.voice-foot [data-act="ai-more"]', 'free-memo-plus');
  const vchips = await page.$$eval('.voice-foot .ai-chips.open .ai-chip', (els) => els.map((e) => e.textContent).join(' / '));
  if (vchips !== '음성메모 / 사진 / 스캔') throw new Error(`녹음 + menu: ${vchips}`);
  await tap('.voice-foot [data-act="ai-photo"]', 'free-memo-leave-ask');
  await expectDialog('음성메모 녹음 중');
  await tap('.dlg [data-sheet-act="cancel"]', 'free-memo-stay');
  await expect('voice');
  await tap('[data-act="finish-record"]', 'free-memo-finish');
  // the patient isn't known yet: no patient strip, and the script still says 환자
  await expect('voice');
  const shownBeforeScan = await shownPatient();
  if (shownBeforeScan) throw new Error(`patient should not be shown before 저장: ${shownBeforeScan}`);
  if (await page.$('.voice-review .pcard')) throw new Error('음성메모 검토엔 환자카드가 없어야 함');
  const freeType = await page.$eval('.vr-type', (e) => e.textContent.trim());
  if (freeType !== '병동라운딩') throw new Error(`음성메모 유형: ${freeType}`);
  await tap('[data-act="toggle-script"]', 'free-memo-script');
  const speakersBefore = await page.$$eval('.vr-chat .chat-who', (els) => els.map((e) => e.textContent).join(' | '));
  if (!/\d 환자( |$)/.test(speakersBefore)) throw new Error(`unscanned speaker expected: ${speakersBefore}`);
  await tap('[data-act="save"]', 'free-memo-save');
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('D2001'); // a prescription is not a wristband
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('P20733345');
  await expect('voice');
  await expectTitle('강태우(20733345)');
  await tap('[data-act="to-memos"]', 'free-memo-list');
  await expect('vmain');
  const listed = await page.$$eval('.memo-rows .myrow-name', (els) => els.map((e) => e.textContent).join(' / '));
  if (!listed.includes('강태우(20733345)')) throw new Error(`강태우 memo not listed: ${listed}`);
  await tap('[data-act="hdr-menu"]', 'navmenu-home-2');
  await tap('[data-act="home"]', 'hub-plus-2');

  // 숏컷/스캔 (2026-12-10 순서도): 앱은 업무를 모름 — 처음 찍은 바코드가 다음 업무를 정한다.
  // A. 팔찌 → 오더 정보 확인 → 다음 라벨 (약봉투 · 채혈관 · 혈액팩) → 그 업무 (팔찌 · 라벨 둘 다 확인) → 완료 → 스캔 화면
  const qSections = () => page.$$eval('.qorder .medlist-title', (els) => els.map((e) => e.textContent).join(','));
  const tubesNow = () => page.$$eval('.wcard.tube', (els) => els.map((e) => (e.classList.contains('ok') ? 'ok' : 'wait')).join(','));
  const backToScan = async (label) => {
    await tap('[data-act="hdr-back"]', label);
    await tap('.dlg [data-sheet-act="ok"]', `${label}-ok`);
    await expect('qscan');
  };
  await plus('ai-scan', 'qscan');
  await expect('qscan');
  await expectTitle('스캔');
  await scanWedge('P20655321');
  await expect('qorder');
  await expectTitle('서동건(20655321)');
  if (await page.$('.sheet .task-opt')) throw new Error('스캔 → 팔찌: 업무 선택 시트 대신 오더 정보 화면이어야 함');
  if (!(await page.$('.qorder .pcard.ok'))) throw new Error('오더 정보: 환자 확인됨이어야 함');
  if ((await qSections()) !== '약물 투약하기,채혈하기') throw new Error(`서동건 오더 정보: ${await qSections()}`);
  const qLinks = await page.$$eval('.qorder-links .btn', (els) => els.map((e) => e.textContent).join('|'));
  if (qLinks !== '활력징후|환자상세') throw new Error(`오더 정보 보조 버튼: ${qLinks}`);
  await scanWedge('D6001'); // 정민호's 약봉투
  await expectDialog('환자/처방 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'qorder-mismatch-ok');
  await scanWedge('B4001'); // 서동건's 채혈관 → 채혈하기, 팔찌 · 채혈관 확인된 채로
  await expect('wtask');
  await expectTitle('서동건(20655321)');
  if (!(await page.$('.pcard.ok')) || (await page.$('.scan-warn'))) throw new Error('오더 정보 → 채혈관: the wristband should already count');
  if ((await tubesNow()) !== 'ok,wait') throw new Error(`서동건 채혈관: ${await tubesNow()}`);
  await scanWedge('B4002');
  await tap('[data-act="blood-confirm"]', 'qscan-bld-confirm');
  await expect('wdone');
  await tap('[data-act="ok"]', 'qscan-bld-ok');
  await expect('qscan'); // 숏컷/스캔으로 시작한 업무: 완료 후 늘 스캔 화면
  // 채혈을 마쳤으니 오더 정보엔 투약만; 활력징후 버튼 → 측정 화면 (팔찌 확인됨)
  await scanWedge('P20655321');
  await expect('qorder');
  if ((await qSections()) !== '약물 투약하기') throw new Error(`서동건 after 채혈: ${await qSections()}`);
  await tap('[data-act="q-vital"]', 'qorder-vital');
  await expect('vital');
  if (!(await page.$('.pcard.ok'))) throw new Error('오더 정보 → 활력징후: 환자 확인됨이어야 함');
  await backToScan('qorder-vital-back');
  // 스캔하기 버튼 = 다음 라벨 (투약 약봉투) → 투약 목록이 바로 활성화
  await scanWedge('P20655321');
  await tap('[data-act="scan"]', 'qorder-scan-med');
  await expect('task');
  if ((await footBtns()) !== '투약 바코드 스캔|투약수행') throw new Error(`오더 정보 → 약봉투: ${await footBtns()}`);
  await backToScan('qorder-med-back');
  // B. 라벨 먼저 → 그 업무 화면 (팔찌 스캔 요청) → 팔찌
  await scanWedge('D6001');
  await expect('task');
  await expectTitle('정민호(20812233)');
  if (!(await page.$('.scan-warn'))) throw new Error('스캔 → 약봉투 먼저: wristband warning expected');
  await scanWedge('P20812233');
  if ((await page.$('.scan-warn')) || !(await page.$('.pcard.ok'))) throw new Error('약봉투 먼저 → 팔찌: patient should be confirmed');
  await backToScan('qscan-med-back');
  // 채혈관 먼저 (숏컷/스캔에서만 허용): 그 채혈관은 확인, 다른 환자 팔찌는 불일치
  await scanWedge('B6001');
  await expect('wtask');
  await expectTitle('정민호(20812233)');
  if (!(await page.$('.scan-warn')) || (await tubesNow()) !== 'ok') throw new Error(`스캔 → 채혈관 먼저: ${await tubesNow()}`);
  await scanWedge('P20733345');
  await expectDialog('환자/채혈관 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'qscan-tube-mismatch-ok');
  await scanWedge('P20812233');
  if ((await page.$('.scan-warn')) || (await footBtns()) !== '채혈관 스캔|채혈 확인') throw new Error(`채혈관 먼저 → 팔찌: ${await footBtns()}`);
  await backToScan('qscan-tube-back');
  // PDA 스캔 버튼: 스캔 처리가 없는 화면 (환자허브)에서도 숏컷/스캔이 시작됨
  await tap('[data-act="hdr-back"]', 'qscan-leave');
  await expect('hub');
  await scanWedge('P20655321');
  await expect('qorder');
  await backToScan('pda-qorder-back');
  await tap('[data-act="hdr-back"]', 'qscan-leave-2');
  await expect('hub');

  // 사진 촬영: 촬영 → AI 분석 → 측정값 확인 (환자 미확인) → hdr-close (환자 팔찌 스캔은 '확인' 클릭 시로 미룸, 2026-11-24)
  await photoPick('device', 'camera');
  await expect('vcam');
  await waitFor(() => document.querySelector('.scr-vcam')?.dataset.phase === 'detected', '모니터 감지', 6000);
  await tap('[data-act="shoot"]', 'camera-shoot');
  await waitFor(() => document.querySelector('.scr-vreview'), 'camera analysis', 8000);
  if (await page.$('.pline')) throw new Error('patient should not show before the wristband scan');
  await tap('[data-act="hdr-close"]', 'camera-close');
  await expect('hub');

  // 사진첨부: 갤러리(브라우저는 시연 앨범) → 사진 선택 → AI 분석 → 측정값 확인(환자 미확인) → '확인' 클릭 시 환자 팔찌
  // 스캔(스캔하기 = 김철수) → 전송 전 최종 확인 → EMR 전송
  await photoPick('gallery', 'attach');
  await expect('vcam');
  await waitFor(() => document.querySelector('.sheet .album-item'), 'album', 3000);
  const tiles = await page.$$eval('.sheet.gallery .album-item', (els) => els.length);
  if (tiles < 20) throw new Error(`gallery should show many photos: ${tiles}`);
  if (!(await page.$eval('[data-sheet-act="attach"]', (e) => e.disabled))) throw new Error('첨부하기 should wait for a photo');
  await tap('.album-item[data-k="ok"]', 'attach-pick');
  await tap('[data-sheet-act="attach"]', 'attach-attach');
  await waitFor(() => document.querySelector('.scr-vreview'), 'attach analysis', 8000);
  if (await page.$('.pline')) throw new Error('patient should not show before the wristband scan');
  const again = await page.$eval('[data-act="retake"]', (e) => e.textContent);
  if (again !== '다른 사진 선택') throw new Error(`attach review button: ${again}`);
  if (await page.$('.vt-row[data-k="SBP"] .vt-meta')) throw new Error('이전 측정값 should wait for the patient');
  await voiceDemo('attach');
  const ocrBt = await page.$eval('.vt-row[data-k="BT"]', (e) => (e.querySelector('.vf-tag')?.className || '') + '|' + e.querySelector('.vval').value);
  if (!ocrBt.includes('edited') || ocrBt.endsWith('|')) throw new Error(`voice should fill the unread 체온: ${ocrBt}`);
  await tap('[data-act="review-ok"]', 'attach-review-ok');
  await expectDialog('환자 팔찌 스캔');
  await tap('.dlg [data-sheet-act="scan"]', 'attach-wristband');
  await waitFor(() => document.querySelector('.sheet-title')?.textContent === '전송 전 최종 확인', 'confirm sheet', 4000);
  const confirmPatient = await page.$eval('.sheet-drug', (e) => e.textContent);
  if (!confirmPatient.includes('김철수(21212457)')) throw new Error(`confirm sheet patient: ${confirmPatient}`);
  await tap('[data-sheet-act="send"]', 'attach-send');
  await expect('vdone');
  await expectTitle('김철수(21212457)');
  await tap('[data-act="finish"]', 'attach-finish');
  await expect('hub');

  // ---------- 사진 촬영 용도 (2026-11-23) ----------
  // 주입 펌프: 시연 대상 → 감지 → 촬영 → 펌프 표시값(환자 미확인) → '기록' 클릭 시 팔찌(강태우) 스캔 →
  // 처방 비교(처방 120 vs 펌프 100 → 확인 체크 필수) → 기록 (2026-11-24: 스캔은 저장 시점으로)
  await photoPick('device', 'pump');
  await expect('vcam');
  await tap('[data-act="cam-target"]', 'pump-target');
  await tap('[data-sheet-act="target"][data-k="pump"]', 'pump-target-pick');
  await waitFor(() => document.querySelector('.scr-vcam')?.dataset.phase === 'detected', '펌프 감지', 6000);
  const pumpTag = await page.$eval('.focus-tag span', (e) => e.textContent);
  if (pumpTag !== '주입 펌프 감지') throw new Error(`pump detection badge: ${pumpTag}`);
  await tap('[data-act="shoot"]', 'pump-shoot');
  await waitFor(() => document.querySelector('.scr-vpump'), 'pump record', 6000);
  if (await page.$('.pline')) throw new Error('patient should not show before 기록');
  const pumpRate = await page.$eval('.pf-in[data-k="rate"]', (e) => e.value);
  if (pumpRate !== '100') throw new Error(`pump rate read: ${pumpRate}`);
  if (await page.$('.pf-order.warn')) throw new Error('처방 비교 should wait for the patient');
  await tap('[data-act="pump-save"]', 'pump-save-scan');
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('P20733345');
  await expect('vpump'); // blocked: order mismatch, 확인 체크박스 미체크
  await expectTitle('강태우(20733345)');
  if (!(await page.$('.pf-order.warn'))) throw new Error('order 120 mL/h vs pump 100 mL/h should be a mismatch');
  await tap('[data-act="pump-ack"]', 'pump-ack');
  await tap('[data-act="pump-save"]', 'pump-save');
  await expect('vsaved');
  await tap('[data-act="to-detail"]', 'pump-detail');
  await expect('detail');
  const pumpRow = await page.$eval('.photo-records .ph-row', (e) => e.textContent);
  if (!pumpRow.includes('100 mL/h') || !pumpRow.includes('불일치')) throw new Error(`사진 기록 pump row: ${pumpRow}`);

  // 사진 → 환자: the camera opens in 환자 mode (no chips) pointed at the wound, and finds it (no ruler)
  await tap('[data-act="hdr-back"]', 'pump-detail-back');
  await expect('hub');
  await photoPick('wound', 'wound-camera');
  await expect('vcam');
  if (await page.$('.cam-mode')) throw new Error('환자 camera: no 촬영 모드 chips');
  await waitFor(() => document.querySelector('.scr-vcam')?.dataset.phase === 'detected', '환부 감지', 6000);
  if ((await page.$eval('.focus-tag span', (e) => e.textContent)) !== '환부 감지') throw new Error('환자 mode should find the wound');
  if ((await page.$eval('.cam-sub', (e) => e.textContent)).includes('자')) throw new Error('no ruler any more');
  await tap('[data-act="cam-close"]', 'wound-camera-close');
  await expect('hub');

  // 장비 모드 · 알아볼 대상 없음 → '무엇을 촬영하셨나요?' → 기타 첨부 (환자 미확인) → '첨부' 클릭 시 팔찌(강태우) 스캔
  await photoPick('device', 'none-camera');
  await expect('vcam');
  await longPress('[data-act="shoot"]');
  await tap('[data-sheet-act="target"][data-k="none"]', 'none-shoot');
  await waitFor(() => document.querySelector('.sheet .purpose'), 'purpose sheet', 6000);
  await tap('.purpose[data-k="other"]', 'purpose-other');
  await waitFor(() => document.querySelector('.scr-vother'), 'other record', 4000);
  await tap('[data-act="other-save"]', 'other-save-blocked');
  await expect('vother');
  await tap('.sort-chip[data-act="o-tag"][data-v="장비·환경"]', 'other-tag');
  // the same photo can go elsewhere: 다른 용도로 → 환자 모니터 (nothing readable → 직접 입력) → back to 기타
  await tap('[data-act="other-use"]', 'other-use');
  await tap('.purpose[data-k="monitor"]', 'other-to-monitor');
  await expect('vreview');
  if (!(await page.$eval('.vr-title', (e) => e.textContent.includes('직접 입력')))) throw new Error('a photo without a monitor → 활력징후 직접 입력');
  await tap('[data-act="other-use"]', 'monitor-use');
  await tap('.purpose[data-k="other"]', 'monitor-to-other');
  await expect('vother');
  if (!(await page.$('.sort-chip.on[data-v="장비·환경"]'))) throw new Error('기타 첨부 should keep its tags');
  if (await page.$('.pline')) throw new Error('patient should not show before 첨부');
  await tap('[data-act="other-save"]', 'other-save');
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('P20733345');
  await expect('vsaved');
  await tap('[data-act="to-detail"]', 'other-detail');
  await expect('detail');
  const nPhotos = await page.$$eval('.photo-records .ph-row', (els) => els.length);
  if (nPhotos !== 2) throw new Error(`강태우 멀티미디어 (사진 기록): ${nPhotos}`);

  // 멀티미디어 상세화면 (2026-11-27: 환자상세엔 '+ 추가'가 없고 카드 머리 → 상세화면에서 추가) → 추가: 사진 · 동영상 ·
  // 음성기록(최대 10분) · 갤러리(여러 개) → 항목마다 메모 → 한 번에 저장
  if ((await page.$eval('.photo-records .dcard-title', (e) => e.textContent)) !== '멀티미디어') throw new Error('the card should be 멀티미디어');
  await tap('[data-act="media-list"]', 'media-list');
  await expect('mlist');
  await expectTitle('강태우(20733345)');
  await tap('[data-act="media-add"]', 'media-add');
  await expect('media');
  await expectTitle('강태우(20733345)');
  await tap('[data-act="md-save"]', 'media-save-empty');
  await expect('media');
  await longPress('[data-act="md-photo"]'); // 시연 사진
  await longPress('[data-act="md-gallery"]'); // 시연 갤러리 3건
  await tap('[data-act="md-audio"]', 'media-rec');
  if (!(await page.$('.sheet.rec'))) throw new Error('음성 녹음 sheet expected');
  const recMax = await page.$eval('.sheet.rec .rec-max', (e) => e.textContent);
  if (!recMax.includes('10:00')) throw new Error(`음성 녹음 max: ${recMax}`);
  await sleep(1300);
  await tap('.sheet.rec [data-sheet-act="stop"]', 'media-rec-stop');
  const kinds = await page.$$eval('.md-card .badge', (els) => els.map((e) => e.textContent).join(','));
  console.log('멀티미디어 추가:', kinds);
  if (kinds !== '사진,사진,사진,동영상,음성기록') throw new Error(`draft items: ${kinds}`);
  await page.type('.md-card:nth-child(1) .md-memo', '천골 부위 드레싱 교환 전');
  await tap('.md-card:nth-child(2) [data-act="md-remove"]', 'media-remove');
  if ((await page.$$eval('.md-card', (els) => els.length)) !== 4) throw new Error('빼기 should drop one item');
  const saveLabel = await page.$eval('.screen-foot .btn', (e) => e.textContent);
  if (saveLabel !== '저장 (4건)') throw new Error(`save button: ${saveLabel}`);
  await tap('[data-act="md-save"]', 'media-save');
  await expect('mlist');
  const mdRows = await page.$$eval('.ph-list .ph-row', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  console.log('멀티미디어 상세화면:', mdRows.length, mdRows[0]);
  if (mdRows.length !== 6 || !mdRows[0].includes('천골 부위 드레싱 교환 전')) throw new Error(`멀티미디어 상세화면 rows: ${mdRows.length}`);
  // a saved item opens with its memo: 메모 수정 → 저장
  await tap('.md-row[data-act="media-open"]', 'media-view');
  if (!(await page.$('.sheet.media-view .mv-memo'))) throw new Error('media viewer expected');
  await page.click('.sheet.media-view .mv-memo', { clickCount: 3 });
  await page.type('.sheet.media-view .mv-memo', '드레싱 교환 전 · 삼출물 소량');
  await tap('.sheet.media-view [data-sheet-act="save"]', 'media-memo-save');
  if (!(await page.$eval('.md-row', (e) => e.textContent.includes('삼출물 소량')))) throw new Error('메모 수정 not shown');
  await tap('[data-act="hdr-back"]', 'mlist-back');
  await expect('detail');
  const detailRows = await page.$$eval('.photo-records .ph-row', (els) => els.length);
  if (detailRows !== 6) throw new Error(`환자상세 멀티미디어 카드도 전체가 보여야 함: ${detailRows}`);
  await tap('[data-act="hdr-back"]', 'photo-detail-back');
  await expect('hub');

  // 햄버거메뉴 '음성간호메모' 아래 '멀티미디어' 타일 (2026-12-09: + 칩에서 이동) → 팔찌 스캔 → 그 환자의 멀티미디어 목록
  await tap('[data-act="hdr-menu"]', 'navmenu-media');
  await expect('navmenu');
  const navTiles = await page.$$eval('.nav-tile', (els) => els.map((e) => e.dataset.act).join(' / '));
  if (navTiles !== 'home / memos / media') throw new Error(`햄버거메뉴 타일: ${navTiles}`);
  await tap('.nav-tile[data-act="media"]', 'nav-media');
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('P20733345');
  await expect('mlist');
  const navMd = await page.$$eval('.ph-list .ph-row', (els) => els.length);
  if (navMd !== 6) throw new Error(`햄버거 → 멀티미디어 목록 rows: ${navMd}`);
  // 2026-12-09: 팔찌 스캔 후 환자정보가 보이는 모든 진행 화면에 환자카드 + '환자정보 초기화' 버튼 (업무 화면과 같은 팝업 → 환자허브)
  await tap('.pcard.ok .pcard-ok', 'mlist-reset');
  await expectDialog('환자정보 초기화');
  await tap('.dlg [data-sheet-act="ok"]', 'mlist-reset-ok');
  await expect('hub');

  // ---------- 서류(손글씨 간호기록 메모): 촬영 → 미리보기 → 디바이스 저장 / EMR 전송 (2026-11-30 요청) ----------
  // 기타 모드는 자동 감지가 없어(DETECTS.other=[]) 기본 대상(서류)을 그대로 촬영하면 바로 vother로 감 — 길게 눌러
  // 시연 대상을 '서류'로 고르고 촬영한다.
  await photoPick('other', 'doc-camera');
  await expect('vcam');
  await longPress('[data-act="shoot"]');
  await tap('[data-sheet-act="target"][data-k="doc"]', 'doc-shoot');
  await waitFor(() => document.querySelector('.scr-vother'), 'doc record', 4000);
  if (await page.$('.sort-chip')) throw new Error('서류(손글씨 메모)는 태그 선택 없이 사진 + 메모만 써야 함');
  const docBadge = await page.$eval('.ocr-card .badge', (e) => e.textContent);
  if (docBadge !== '문서 인식됨') throw new Error(`서류 인식 배지: ${docBadge}`);
  const docTitle = await page.$eval('.vr-title', (e) => e.textContent);
  if (!docTitle.includes('손글씨 메모')) throw new Error(`서류 안내 문구: ${docTitle}`);
  await page.type('.ph-memo', '인수인계 메모 사진, 특이사항 확인 요망');
  await tap('[data-act="doc-preview"]', 'doc-preview');
  await expect('vother'); // 같은 화면, 미리보기 모드로 전환
  if (!(await page.$('[data-act="doc-device"]')) || !(await page.$('[data-act="doc-emr"]'))) throw new Error('미리보기: 디바이스 저장 · EMR 전송 버튼이 있어야 함');
  const previewMemo = await page.$eval('.ph-preview-memo', (e) => e.textContent);
  if (!previewMemo.includes('특이사항 확인 요망')) throw new Error(`미리보기 메모: ${previewMemo}`);
  // 뒤로가기는 촬영 화면이 아니라 메모 수정 화면으로 돌아감
  await tap('[data-act="hdr-back"]', 'doc-preview-back');
  if (!(await page.$('.ph-memo'))) throw new Error('뒤로가기는 메모 수정 화면으로 돌아가야 함');
  await tap('[data-act="doc-preview"]', 'doc-preview-again');
  // 디바이스에 저장: 환자와 연결하지 않음 (팔찌 스캔 없음)
  await tap('[data-act="doc-device"]', 'doc-device');
  await expect('vdocsaved');
  if (await page.$('.pline')) throw new Error('디바이스 저장은 환자와 연결되지 않아야 함');
  await tap('[data-act="finish"]', 'doc-device-finish');
  await expect('hub');

  // 같은 사진을 한 번 더: 이번엔 EMR 전송 (팔찌 스캔 → 간호기록에 첨부)
  await photoPick('other', 'doc-camera-2');
  await expect('vcam');
  await longPress('[data-act="shoot"]');
  await tap('[data-sheet-act="target"][data-k="doc"]', 'doc-shoot-2');
  await waitFor(() => document.querySelector('.scr-vother'), 'doc record 2', 4000);
  await tap('[data-act="doc-preview"]', 'doc-preview-2');
  await tap('[data-act="doc-emr"]', 'doc-emr');
  await expectDialog('환자 팔찌 스캔');
  await scanWedge('P20812233'); // 정민호
  await expect('vsaved');
  await expectTitle('정민호(20812233)');
  await tap('[data-act="to-detail"]', 'doc-emr-detail');
  await expect('detail');
  const docRow = await page.$eval('.photo-records .ph-row', (e) => e.textContent);
  if (!docRow.includes('손글씨 간호기록 메모')) throw new Error(`서류 EMR 전송 사진 기록: ${docRow}`);
  await tap('[data-act="hdr-back"]', 'doc-detail-back');
  await expect('hub');

  // 사진 → 갤러리 · 환부: 부위 · 유형 · 크기(직접 입력, 자 추정 없음) 기록(환자 미확인) → '저장' 클릭 시 팔찌(김철수) 스캔 →
  // 이전 사진(09/15)과 비교를 보여주고 한 번 더 '저장'
  await photoPick('gallery', 'wound-attach');
  await waitFor(() => document.querySelector('.sheet .album-item'), 'album', 3000);
  await tap('.album-item[data-k="wound"]', 'wound-pick');
  await tap('[data-sheet-act="attach"]', 'wound-attach-go');
  await waitFor(() => document.querySelector('.scr-vwound'), 'wound record', 6000);
  if (await page.$('.pline')) throw new Error('patient should not show before 저장');
  const woundSize = await page.$$eval('.ph-num', (els) => els.map((e) => e.value).join('x'));
  if (woundSize !== 'x') throw new Error(`no size estimate any more: ${woundSize}`);
  if (await page.$('.ph-prev')) throw new Error('이전 사진 비교 waits for the patient (scanned on save)');
  await tap('.sort-chip[data-act="w-site"][data-v="천골·엉덩이"]', 'wound-site');
  for (const [f, v] of [['w', '3.2'], ['h', '2.2']]) {
    await page.type(`.ph-num[data-f="${f}"]`, v);
    await page.$eval(`.ph-num[data-f="${f}"]`, (e) => e.blur());
    await sleep(200);
  }
  if (await page.$('.ph-prev')) throw new Error('이전 사진 비교 should still wait for the patient');
  await tap('.sort-chip[data-act="w-type"][data-v="욕창"]', 'wound-type');
  // 환자 사진은 '필수' 구분 없음: no required marks, any item may be left out
  if (await page.$('.scr-vwound .ph-k em')) throw new Error("환자 사진 should not mark items '필수'");
  await tap('.sort-chip[data-act="w-stage"][data-v="2단계"]', 'wound-stage');
  await tap('[data-act="wound-save"]', 'wound-save-scan');
  await expectDialog('환자 팔찌 스캔');
  await tap('.dlg [data-sheet-act="scan"]', 'wound-wristband');
  await expect('vwound'); // the 이전 사진 비교 appears now the patient is known: 저장 again to confirm
  await expectTitle('김철수(21212457)');
  if (!(await page.$('.pcard.ok .pcard-ok'))) throw new Error('환부 기록: 환자카드 + 환자정보 초기화 버튼');
  const trend = await page.$eval('.ph-prev', (e) => e.textContent);
  if (!trend.includes('크기 감소') || !trend.includes('09/15')) throw new Error(`previous photo comparison: ${trend}`);
  await tap('[data-act="wound-save"]', 'wound-save');
  await expect('vsaved');
  await tap('[data-act="finish"]', 'wound-finish');
  await expect('hub');

  // ---------- 앱 버전 · 업데이트 (시연) ----------
  await tap('[data-act="open-setting"]', 'ver-setting');
  const verNow = await page.$eval('.app-row .v b', (e) => e.textContent);
  if (verNow !== 'v2.7.1') throw new Error(`current version: ${verNow}`);
  if (await page.$('.ver-list')) throw new Error('버전 이력 should not be on the settings screen');
  await tap('[data-act="open-versions"]', 'ver-history');
  await expect('versions');
  // 현재 버전 opened, the others folded
  const opened = await page.$$eval('.ver-card.open .ver-head b', (els) => els.map((e) => e.textContent).join(','));
  if (opened !== 'v2.7.1') throw new Error(`버전 이력 opened cards: ${opened}`);
  // v2.5.0(투약/채혈/수혈 통합)은 보관본: 변경 대신 보관된 빌드(/v2.5/)를 연다 — 여기선 열기 직전 팝업까지만 확인
  await tap('[data-act="ver-toggle"][data-v="2.5.0"]', 'ver-open-2.5.0');
  const archBtn = await page.$eval('[data-act="pick-version"][data-v="2.5.0"]', (e) => e.textContent.trim());
  if (archBtn !== '보관본 열기') throw new Error(`v2.5.0 button: ${archBtn}`);
  await tap('[data-act="pick-version"][data-v="2.5.0"]', 'ver-pick-2.5.0');
  await expectDialog('보관된 버전 열기');
  await tap('.dlg [data-sheet-act="cancel"]', 'ver-archive-cancel');
  await expect('versions');
  await tap('[data-act="ver-toggle"][data-v="0.2.0"]', 'ver-open-0.2.0');
  await tap('[data-act="pick-version"][data-v="0.2.0"]', 'ver-pick-0.2.0');
  await expectDialog('이전 버전으로 변경');
  await tap('.dlg [data-sheet-act="ok"]', 'ver-rollback');
  await expect('update');
  await waitFor(() => document.querySelector('.scr-splash') && document.querySelector('.dlg-title')?.textContent === '필수 업데이트', '필수 업데이트', 10000);
  const oldVer = await page.$eval('.logo-ver', (e) => e.textContent);
  if (oldVer !== 'v0.2.0') throw new Error(`splash version after rollback: ${oldVer}`);
  await page.keyboard.press('Escape'); // closing it does not unlock the app
  await sleep(300);
  await tap('[data-act="login-id"]', 'ver-login-blocked');
  await expectDialog('필수 업데이트');
  await tap('.dlg [data-sheet-act="ok"]', 'ver-force-update');
  await waitFor(() => document.querySelector('.scr-splash .logo-ver')?.textContent === 'v2.7.1', 'updated to v2.7.1', 10000);
  await sleep(700);
  if (await dialog()) throw new Error(`latest version should not ask again: ${await dialog()}`);

  // ---------- 개인정보 자동 가림: 10초 무조작 → 가림, 터치 → 표시 ----------
  await tap('[data-act="login-bio"]', 'pii-login');
  await tap('[data-act="login"]', 'pii-hub');
  const marks = await page.$$eval('.ucard-name .pii', (els) => els.map((e) => e.dataset.m).join(' '));
  if (!marks.includes('김*수') || !marks.includes('2121****')) throw new Error(`masked forms: ${marks}`);
  const isMasked = () => page.$eval('html', (e) => e.classList.contains('pii-masked'));
  if (await isMasked()) throw new Error('names should show while the PDA is used');
  await sleep(10600);
  if (!(await isMasked())) throw new Error('names should be masked after 10s without a touch');
  const seen = await page.$eval('.ucard-name', (e) => getComputedStyle(e.querySelector('.pii'), '::after').content);
  console.log('masked name:', seen);
  await page.$eval('.hub-headline', (e) => e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await sleep(100);
  if (await isMasked()) throw new Error('a touch should show the names again');

  // ---------- 야간모드: 사용자설정 on / off · 주간 소리 / 야간 진동 ----------
  const isNightNow = () => page.$eval('html', (e) => e.classList.contains('night'));
  const fbNow = () => page.$eval('html', (e) => e.dataset.fb || '');
  await tap('[data-act="open-setting"]', 'night-setting');
  if (await page.$('[data-act="ham2"], [data-act="night-auto"], .night-t')) throw new Error('고위험수행 2차인증 · 야간모드 시간 설정 should be gone');
  if ((await page.$eval('[data-act="night-toggle"]', (e) => e.getAttribute('aria-checked'))) !== 'false') throw new Error('야간모드 should start off');
  if (await isNightNow()) throw new Error('야간모드 off → 주간');
  await tap('[data-act="night-toggle"]', 'night-on');
  if (!(await isNightNow())) throw new Error('야간모드 on should turn the screens dark');
  if ((await fbNow()) !== 'vibrate:alert') throw new Error(`the switch should vibrate at night: ${await fbNow()}`);
  const bg = await page.$eval('.set-card', (e) => getComputedStyle(e).backgroundColor);
  if (bg === 'rgb(255, 255, 255)') throw new Error('야간모드 cards should be dark');
  await tap('[data-act="hdr-close"]', 'night-hub');
  // this test runs as a phone (touch): the PDA really vibrates (PCs show a '진동' sign instead)
  await page.evaluate(() => {
    window.__vib = [];
    const v = navigator.vibrate.bind(navigator);
    navigator.vibrate = (pat) => (window.__vib.push(pat), v(pat));
  });
  await scanWedge('P21212457');
  if ((await fbNow()) !== 'vibrate:scan') throw new Error(`a scan at night should vibrate: ${await fbNow()}`);
  const vib = await page.evaluate(() => JSON.stringify(window.__vib));
  if (!vib.includes('[35]')) throw new Error(`the scan vibration pattern: ${vib}`);
  // 환자허브의 PDA 스캔 = 숏컷/스캔 (2026-12-10): 팔찌 → 오더 정보 확인 → 뒤로 (초기화) → 스캔 → 환자허브
  await expect('qorder');
  await tap('[data-act="hdr-back"]', 'night-qorder-back');
  await tap('.dlg [data-sheet-act="ok"]', 'night-qorder-back-ok');
  await expect('qscan');
  await tap('[data-act="hdr-back"]', 'night-qscan-back');
  await expect('hub');
  await tap('[data-act="open-setting"]', 'night-setting-2');
  await tap('[data-act="night-toggle"]', 'night-off');
  if (await isNightNow()) throw new Error('야간모드 off');
  if ((await fbNow()) !== 'sound:alert') throw new Error(`by day the feedback is a sound: ${await fbNow()}`);
  // v2.7.0 산모아기확인 · 모유수유 (2026-12-11): 메뉴 → 산모 → 신생아 (불일치 · 쌍둥이) → 완료, 신생아 → 모유 (불일치 · 만료) → 수유 기록
  await page.goto(`${process.env.BASE || 'http://127.0.0.1:5173/'}?device&shot=hub&tab=menu`, { waitUntil: 'load' });
  await sleep(600);
  await tap('.menu-tile[data-go="mother"]', 'mb-menu');
  await expect('mbscan');
  await scanWedge('MB-20260917-0007-A');
  await expectDialog('산모 스캔 필요');
  await tap('.dlg [data-sheet-act="ok"]', 'mb-baby-first-ok');
  await tap('[data-act="scan"]', 'mb-scan-mother');
  await expect('mbtask');
  await scanWedge('MB-20260917-0012-A');
  await expectDialog('산모/신생아 불일치');
  await tap('.dlg [data-sheet-act="ok"]', 'mb-report');
  if (await page.$('[data-act="mb-done"]')) throw new Error('a mismatch must not allow 확인 완료');
  await scanWedge('MB-20260917-0007-A');
  await tap('[data-act="point"][data-v="퇴원"]', 'mb-point');
  await tap('[data-act="mb-done"]', 'mb-done-partial');
  await expectDialog('확인하지 않은 신생아');
  await tap('.dlg [data-sheet-act="cancel"]', 'mb-partial-cancel');
  await tap('[data-act="scan-baby"]', 'mb-baby-b');
  if ((await page.$$('.wcard.mbbaby.ok')).length !== 2) throw new Error('both twins should be matched');
  await tap('[data-act="mb-done"]', 'mb-done');
  await expect('mbdone');
  const mbRows = await page.$eval('.done-tcard', (e) => e.textContent);
  if (!mbRows.includes('퇴원') || !mbRows.includes('김영희 아기 B')) throw new Error(`산모아기확인 summary: ${mbRows}`);
  await tap('[data-act="ok"]', 'mb-ok');
  await expect('mbscan');
  await tap('[data-act="hdr-back"]', 'mb-back-hub');
  await expect('hub');
  await tap('.menu-tile[data-go="milk"]', 'bm-menu');
  await expect('bmscan');
  await scanWedge('BM-0007-01');
  await expectDialog('신생아 스캔 필요');
  await tap('.dlg [data-sheet-act="ok"]', 'bm-milk-first-ok');
  await tap('[data-act="scan"]', 'bm-scan-baby');
  await expect('bmtask');
  await scanWedge('BM-0012-01');
  await expectDialog('산모/모유 불일치');
  await tap('.dlg [data-sheet-act="cancel"]', 'bm-mismatch-rescan');
  await scanWedge('BM-0007-02');
  await expectDialog('유효기간 만료');
  await tap('.dlg [data-sheet-act="ok"]', 'bm-discard');
  if (await page.$('[data-act="bm-done"]')) throw new Error('expired milk must not allow 수유 기록');
  // 만료 · 폐기 모유 카드: 왼쪽 스와이프 → 삭제 · 취소, 삭제하면 목록에서 빠짐 (2026-12-11 요청). 쓸 수 있는 모유는 스와이프 없음
  if (await page.$('.mswipe.mbswipe .wcard:not(.bad):not(.gone)')) throw new Error('usable milk must not swipe');
  await swipeLeft('.mswipe.mbswipe[data-no="02"] > .wcard');
  if (!(await page.$('.mswipe.mbswipe[data-no="02"].open'))) throw new Error('expired milk: swipe left should show 삭제 · 취소');
  await tap('.mswipe.mbswipe[data-no="02"] [data-act="swipe-close"]', 'bm-swipe-cancel');
  if (await page.$('.mswipe.open')) throw new Error('취소 should close the milk row');
  await swipeLeft('.mswipe.mbswipe[data-no="02"] > .wcard');
  await tap('.mswipe.mbswipe[data-no="02"] [data-act="bm-del"]', 'bm-swipe-del');
  if ((await page.$$eval('.wcard.mbmilk', (els) => els.map((e) => e.textContent).join('|'))).includes('BM-0007-02')) throw new Error('deleted milk should leave the list');
  await scanWedge('BM-0007-01');
  // 수유 방법 · 수유량은 확인된 모유 카드 안에 있음 (2026-12-11 요청)
  if (!(await page.$('.wcard.mbmilk.ok .mb-feed')) || (await page.$$('.mb-feed')).length !== 1) throw new Error('수유 방법 카드는 확인된 모유 카드 안에 1개');
  await tap('.wcard.mbmilk.ok [data-act="ml"][data-d="5"]', 'bm-ml');
  await tap('[data-act="bm-done"]', 'bm-done');
  await expect('bmdone');
  const bmRows = await page.$eval('.done-tcard', (e) => e.textContent);
  if (!bmRows.includes('BM-0007-01') || !bmRows.includes('45ml')) throw new Error(`모유수유 summary: ${bmRows}`);
  await tap('[data-act="ok"]', 'bm-ok');
  await expect('bmscan');
  // 숏컷/스캔: 신생아 팔찌 → 업무 선택 → 모유수유 · 산모 팔찌 → 산모아기확인
  await tap('[data-act="hdr-back"]', 'bm-back-hub');
  await scanWedge('MB-20260917-0007-B');
  await expectDialog('업무 선택');
  await tap('.dlg [data-sheet-act="bm"]', 'quick-bm');
  await expect('bmtask');
  await tap('[data-act="hdr-back"]', 'quick-bm-back');
  await tap('.dlg [data-sheet-act="ok"]', 'quick-bm-back-ok');
  await expect('qscan');
  await scanWedge('P31207012');
  await expect('mbtask');
  await scanWedge('MB-20260917-0012-A');
  await tap('[data-act="mb-done"]', 'quick-mb-done');
  await tap('[data-act="ok"]', 'quick-mb-ok');
  await expect('qscan');
  // 환자허브 MY환자의 모유수유 유형 (김영희 · 이희정): 이희정 → 모유수유 → 냉동 모유 해동 시작 → 수유 기록 → 환자허브
  await tap('[data-act="hdr-back"]', 'quick-back-hub');
  await command('내 환자');
  const moms = await page.$$eval('.myrow[data-act="my-mother"] .myrow-name', (els) => els.map((e) => e.textContent).join(' / '));
  if (moms !== '김영희(31207007) / 이희정(31207021)') throw new Error(`MY환자 모유수유 산모: ${moms}`);
  await tap('.myrow[data-mid="31207021"]', 'my-lhj');
  await tap('[data-sheet-act="bm"]', 'my-lhj-milk');
  await expect('bmscan');
  await tap('[data-act="scan"]', 'lhj-baby');
  await expect('bmtask');
  if (!(await page.$eval('.mb-feedline', (e) => e.textContent)).includes('튜브수유 20ml')) throw new Error('이희정 아기 수유 오더');
  await scanWedge('BM-0021-01');
  await expectDialog('해동 전 모유');
  await tap('.dlg [data-sheet-act="ok"]', 'lhj-thaw');
  await scanWedge('BM-0021-01');
  await tap('[data-act="bm-done"]', 'lhj-done');
  const lhjRows = await page.$eval('.done-tcard', (e) => e.textContent);
  if (!lhjRows.includes('튜브수유 · 20ml')) throw new Error(`이희정 수유 summary: ${lhjRows}`);
  await tap('[data-act="ok"]', 'lhj-ok');
  await expect('hub');
  console.log('\nRESULT: OK', errors.length ? `(page errors: ${errors.join(' | ')})` : '(no page errors)');
} catch (e) {
  console.log('\nRESULT: FAIL', e.message, errors.length ? `page errors: ${errors.join(' | ')}` : '');
  await shot('failure');
} finally {
  await browser.close();
}
