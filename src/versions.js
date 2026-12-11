// 앱 버전 · 업데이트 (시연용). The build's version is package.json's; the *installed* version is what this viewer last
// updated or rolled back to (kept in the browser), so 업데이트 · 특정 버전으로 변경 · 강제 업데이트 can be shown on the
// shared web URL without real app-store installs. A viewer who never changed it always runs the latest build.
import { version as BUILD } from '../package.json';

/**
 * 버전 이력, newest first (dates and contents from the released builds). `archive`: that version's frozen build kept
 * next to this one (public/v2.5) — picking it opens the real old app instead of the 버전 변경 simulation.
 */
export const VERSIONS = [
  {
    v: '2.7.1',
    date: '2026-12-11',
    notes: [
      '메뉴 정리: 햄버거메뉴 · 환자허브 메뉴 탭 · 메뉴별 알림 · 퀵메뉴 설정을 6개 업무(투약 · 채혈 · 수혈 · 활력징후 · 산모아기확인 · 모유수유)로 줄이고 분류(그룹) 삭제',
      '모유수유: 확인된 모유 카드 안에 수유 방법 · 수유량 입력, 만료 · 폐기 모유 카드는 왼쪽 스와이프로 삭제',
      '산모 · 신생아 카드를 환자카드와 같은 모양으로 통일',
    ],
  },
  {
    v: '2.7.0',
    date: '2026-12-11',
    notes: [
      '산모아기확인: 산모 팔찌 → 신생아 팔찌 짝 번호 일치 확인 (쌍둥이 A/B, 성별 미정, 확인 시점 선택, 불일치 시 책임간호사 보고)',
      '모유수유 신설: 신생아 팔찌 → 모유 라벨 스캔으로 엄마-아기 일치와 유효기간 확인 후 수유 기록 (다른 산모 모유 · 만료 차단)',
      '산모아기확인을 수행관리로 이동, 새 아이콘 · 모유수유 메뉴 추가 (전체 메뉴 25종)',
      '숏컷/스캔: 산모 팔찌 · 신생아 팔찌 · 모유 라벨로 바로 시작',
      '환자허브 MY환자에 모유수유 유형 산모(김영희 · 이희정) 추가, 수유 오더 · 냉동 모유 해동 시작',
    ],
  },
  {
    v: '2.6.0',
    date: '2026-12-09',
    notes: [
      '투약하기 · 채혈하기 · 수혈하기를 다시 업무별 메뉴로 분리 (v2.5의 투약/채혈/수혈 통합 화면은 보관본으로)',
      '긴급 처리 업무 카드는 업무마다 한 장, MY환자 업무 선택은 투약 · 채혈 · 수혈 · 활력징후',
      '메뉴별 알림: 투약 · 채혈 · 수혈이 각각 켜기/끄기와 경과 시간을 가짐',
      '퀵메뉴 기본값: 투약하기 · 채혈하기 · 활력징후 · 산모아기확인',
    ],
  },
  {
    v: '2.5.0',
    date: '2026-11-27',
    archive: 'v2.5/index.html',
    notes: [
      '투약/채혈/수혈 통합 메뉴: 환자 팔찌 한 번으로 남은 업무를 한 화면에서 수행 (공용 스캔 · 수행 버튼)',
      '환자상세 · AI 커맨드바 · 활력징후 화면 재구성, 사용자설정 상세 알림 설정',
      '로그인 화면 버전 표시를 줄바꿈 · 큰 글씨로 변경',
    ],
  },
  {
    v: '0.5.0',
    date: '2026-11-17',
    notes: [
      '야간모드: 어두운 화면, 알림·조작은 소리 대신 진동 (사용자설정 on/off)',
      '투약: 환자 팔찌 → 투약 바코드 스캔 → 투약 목록 활성화',
      '사용자설정 고위험수행 2차인증 항목 삭제',
      '상단은 업무명, 환자 이름·등록번호는 환자정보 박스로 이동',
      '환자 상세 임상관찰기록 상세보기 (이전 측정 기록) · 측정 시간 한 곳에 표시',
      '활력징후 입력 칸을 누르면 직전 값',
      'PDA · Android 설치용 APK (v0.5.0)',
    ],
  },
  {
    v: '0.4.0',
    date: '2026-11-16',
    notes: [
      'Figma SSol 디자인으로 전면 개편 (환자허브 · AI 커맨드바 · 투약 · 채혈 · 수혈 · 활력징후 · 사용자설정 · 햄버거메뉴 · 음성간호메모)',
      '샘플 환자 6명의 업무 수행 (긴급 처리 업무 · MY환자 업무 선택)',
      '수혈 진행: 수혈 시작 · 예상 종료 · 15분 중간 체크 · 긴급 종료 · 단위별 기록',
      'AI 커맨드바 + (음성메모 · 사진 촬영 · 스캔 · 사진첨부), 앱 버전 · 버전 이력 · 업데이트',
      '개인정보 자동 가림 (조작이 없으면 환자 · 의료진 이름과 번호를 가림)',
      '투약 삭제(이번 투약에서 제외) · 수혈 혈액백 바코드 2개 확인 · 활력징후 음성 입력 · 이전 값 표시',
    ],
  },
  {
    v: '0.3.0',
    date: '2026-10-14',
    notes: ['사진촬영 → 활력징후 AI 인식 (AI 카메라 촬영 · 측정값 확인 · EMR 전송)', 'PDA 설치용 릴리스 서명 APK'],
  },
  {
    v: '0.2.0',
    date: '2026-10-13',
    notes: ['PDA(Point Mobile MF52e) 설치용 APK', 'PDA 바코드 스캐너 연동 · 기기 화면 크기 맞춤'],
  },
  {
    v: '0.1.0',
    date: '2026-10-13',
    notes: ['첫 프로토타입: 로그인 · 홈 허브 · 투약하기 (환자 · 처방 스캔, 고위험약물 이중확인) · 음성간호메모 · 환자상세'],
  },
];

export const LATEST = BUILD;
/** 최소 지원 버전: an installed version below it must update before the app can be used (강제 업데이트). */
export const MIN_SUPPORTED = '0.3.0';

/** Semantic-version compare: < 0 when a is older than b. */
export function cmpVer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

const KEY = 'neo-pocs.installed-version';
let session = null; // used when the browser refuses storage (private window): the change lasts until a reload

/** The version this viewer is "running". */
export function installed() {
  let v = session;
  try {
    v = localStorage.getItem(KEY) ?? session;
  } catch {
    /* storage blocked */
  }
  return v && VERSIONS.some((x) => x.v === v) && cmpVer(v, LATEST) < 0 ? v : LATEST;
}

/** 업데이트 · 버전 변경 완료. Back on the latest build nothing is kept, so a later deploy is picked up as usual. */
export function install(v) {
  const latest = cmpVer(v, LATEST) >= 0;
  session = latest ? null : v;
  try {
    if (latest) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, v);
  } catch {
    /* storage blocked: `session` keeps it */
  }
}

/** 'force' (below 최소 지원 버전) · 'optional' (a newer version exists) · 'latest'. */
export function updateState(v = installed()) {
  if (cmpVer(v, MIN_SUPPORTED) < 0) return 'force';
  if (cmpVer(v, LATEST) < 0) return 'optional';
  return 'latest';
}

export const versionOf = (v) => VERSIONS.find((x) => x.v === v);
