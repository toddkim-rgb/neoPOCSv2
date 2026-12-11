// 산모-아기 확인 · 모유수유 (v2.7.0, 2026-12-11) — 샘플 산모 2명과 신생아, 유축모유 용기.
// 신생아 라벨 규칙 (프로세스 문서 '출생 직후 신생아 라벨 표기'): 아기 이름·등록번호가 없을 때도 산모 정보 + 짝 번호로 식별.
//   짝 번호 = 산모 팔찌와 신생아 팔찌(두 부위)에 같은 번호 → 스캔 매칭의 기준 · 표시 이름 = 산모 이름 + '아기'
//   · 다태아는 출생 순서대로 A/B · 성별은 남/여/미정 · 신생아 등록번호는 발급 후 표기 (짝 번호는 퇴원까지 유지).
// 바코드: 산모 팔찌 P+등록번호 · 신생아 팔찌 = 짝 번호 + '-' + 순번 · 유축모유 라벨 = BM + 짝 번호 뒷자리 + 용기 순번.
// 유효기간은 병원별 관리자 설정값 (PDA에서 바꾸지 않음) — 시연 기준: 냉장 48시간, 해동 후 24시간, 기준 시각 DEMO_DATE 17:00.
import { DEMO_DATE } from './data.js';

const D = DEMO_DATE; // 2026-09-17
const md = (d) => d.slice(5).replace('-', '/'); // '2026-09-17' → '09/17'

/** 병원 설정 (관리자 대시보드) — 시연값. */
export const MILK_RULES = { fridgeH: 48, thawH: 24, label: '냉장 48시간 · 해동 후 24시간' };
/** 시연 기준 시각: 유효기간 판단에 쓰는 '지금'. */
export const MILK_NOW = `${D} 17:00`;

const baby = (pair, seq, { name, sex, born, weight, loc, twin = false }) => ({
  code: `${pair}-${seq}`, seq, name, sex, born, weight, loc, twin, nid: null,
});
const milk = (no, { at, store, ml, thawAt = null, expires }) => ({ no, at, store, ml, thawAt, expires, st: null, init: { store, thawAt, expires } });

const PAIR1 = `MB-${D.replace(/-/g, '')}-0007`;
const PAIR2 = `MB-${D.replace(/-/g, '')}-0012`;
const PAIR3 = `MB-${D.replace(/-/g, '')}-0021`;

export const MOTHERS = [
  {
    name: '김영희', id: '31207007', detail: 'F/34/A+', bed: '061-02-01', dept: 'OG(산부인과)', doctor: '최서연 교수',
    dx: '쌍태임신, 제왕절개 분만(37주)', barcode: 'P31207007', pair: PAIR1,
    // my: 환자허브 MY환자에 '모유수유' 유형으로 표시 · feed: 수유 오더 (모유수유 화면의 기본 수유 방법 · 수유량)
    my: true, feed: { how: '병수유', ml: 40, plan: '3시간마다 40ml' },
    babies: [
      baby(PAIR1, 'A', { name: '김영희 아기 A', sex: '남', born: `${D} 09:07`, weight: '2.61kg', loc: '신생아실 03', twin: true }),
      baby(PAIR1, 'B', { name: '김영희 아기 B', sex: '미정', born: `${D} 09:09`, weight: '2.48kg', loc: '신생아실 04', twin: true }),
    ],
    milk: [
      milk('01', { at: `${md(D)} 13:20`, store: '냉장', ml: 50, expires: '09/19 13:20' }),
      milk('02', { at: '09/15 09:40', store: '냉장', ml: 40, expires: '09/17 09:40' }), // 만료 (시연: 차단)
      milk('03', { at: '09/10 22:00', store: '해동', ml: 60, thawAt: '09/17 08:30', expires: '09/18 08:30' }),
    ],
  },
  {
    name: '박지은', id: '31207012', detail: 'F/29/O+', bed: '061-03-02', dept: 'OG(산부인과)', doctor: '최서연 교수',
    dx: '자연분만(39주)', barcode: 'P31207012', pair: PAIR2,
    babies: [baby(PAIR2, 'A', { name: '박지은 아기', sex: '여', born: `${D} 06:40`, weight: '3.12kg', loc: '모자동실 061-03-02' })],
    milk: [milk('01', { at: `${md(D)} 11:05`, store: '냉장', ml: 45, expires: '09/19 11:05' })],
  },
  {
    // 2026-12-11 요청: 김영희와 다른 진단 · 모유수유 정보 — 조산아(34주) NICU 튜브수유, 냉동모유 해동, 만료 임박
    name: '이희정', id: '31207021', detail: 'F/31/B+', bed: '061-05-01', dept: 'OG(산부인과)', doctor: '최서연 교수',
    dx: '조기진통, 조산(34주) 자연분만 · 임신성 당뇨', barcode: 'P31207021', pair: PAIR3,
    my: true, feed: { how: '튜브수유', ml: 20, plan: '3시간마다 20ml (NICU 오더)' },
    babies: [{ ...baby(PAIR3, 'A', { name: '이희정 아기', sex: '여', born: '2026-09-16 23:42', weight: '1.98kg', loc: 'NICU 02' }), nid: '20261034' }],
    milk: [
      milk('01', { at: '09/14 21:10', store: '냉동', ml: 30, expires: '12/14 21:10' }), // 해동 전 (시연: 해동 시작)
      milk('02', { at: '09/13 06:20', store: '해동', ml: 30, thawAt: '09/17 10:10', expires: '09/18 10:10' }),
      milk('03', { at: `${md(D)} 15:30`, store: '냉장', ml: 25, expires: '09/19 15:30' }),
      milk('04', { at: '09/12 08:00', store: '해동', ml: 20, thawAt: '09/16 18:00', expires: '09/17 18:00' }), // 만료 임박
    ],
  },
];

/** 유축모유 라벨 바코드: BM-<짝 번호 뒷 4자리>-<용기 순번>. */
export const milkCode = (m, c) => `BM-${m.pair.slice(-4)}-${c.no}`;

const norm = (s) => String(s ?? '').trim().toUpperCase();
export const motherByCode = (c) => MOTHERS.find((m) => m.barcode === norm(c) || m.id === norm(c));
/** 신생아 팔찌 → { m, b }. */
export function babyByCode(c) {
  for (const m of MOTHERS) for (const b of m.babies) if (b.code === norm(c)) return { m, b };
  return null;
}
/** 유축모유 라벨 → { m, c }. */
export function milkByCode(code) {
  for (const m of MOTHERS) for (const c of m.milk) if (milkCode(m, c) === norm(code)) return { m, c };
  return null;
}

/** 'MM/DD HH:MM' → 분 (같은 해 비교용). */
const mins = (s) => {
  const [d, t] = s.split(' ');
  const [mo, da] = d.split('/').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return ((mo * 31 + da) * 24 + h) * 60 + mi;
};
/** 유효기간 판단 (시연 기준 시각): { ok, left: '남은 N시간' | '만료' }. */
export function milkValid(c) {
  if (c.store === '냉동') return { ok: false, frozen: true, left: '해동 전' };
  const left = mins(c.expires) - mins(`${md(D)} ${MILK_NOW.slice(-5)}`);
  if (left <= 0) return { ok: false, left: '만료' };
  return { ok: true, left: left < 60 ? `남은 ${left}분` : `남은 ${Math.floor(left / 60)}시간`, soon: left < 6 * 60 };
}

/* ---------------- 진행 상태 ---------------- */
const blank = () => ({
  // 산모아기확인: mom = 확인한 산모 index · ok = 일치한 신생아 code → 확인 시각 · point = 확인 시점
  mb: { mom: null, ok: {}, point: '모자동실/수유 인계' },
  // 모유수유: baby = 확인한 신생아 code · pick = 확인한 모유 용기 no · how = 수유 방법 · ml = 수유량
  bm: { baby: null, pick: null, how: '병수유', ml: 40 },
  reports: [], // 불일치 · 만료 보고 (근접오류)
  done: null, // 완료 화면 요약
  hint: null, // 환자허브에서 고른 산모 팔찌 / 신생아 팔찌 (스캔 버튼이 읽을 바코드)
});
export const mb = blank();

/** 로그인할 때마다 샘플 데이터 초기화 (state.resetDemo). */
export function resetMothers() {
  Object.assign(mb, blank());
  for (const m of MOTHERS) for (const c of m.milk) Object.assign(c, { st: null, ...c.init });
  mb.hint = null;
}
