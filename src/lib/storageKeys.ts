/**
 * 이용자 기기(localStorage)에 남기는 기록의 이름표 — 한곳에 모아 둔다.
 *
 * ⚠️ 사이트를 업데이트해도 이용자 기록이 사라지지 않게 하는 규칙
 * - 여기 있는 이름은 절대 바꾸거나 지우지 않는다. 이름이 바뀌면 그 기록은 새 코드에서 안 보이게 된다(= 사라진 것과 같다).
 * - 담는 모양(형식)을 바꿔야 하면, 새 코드가 예전 모양도 읽을 수 있게 하고(읽을 때 바꿔 주기) 테스트에 예전 모양 예시를 더한다.
 * - 새 기록을 더할 때는 여기에 이름을 더하고 tests/storage.test.ts의 목록도 같이 고친다.
 * - 결과 주소(#/r?…)의 형식도 같은 규칙을 따른다 — 최근 본 사주·공유 링크가 그 주소를 그대로 들고 있다.
 */

export const STORAGE = {
  /** 무작위 기기 식별값 — 후기·이용 단계 기록을 이름 없이 묶을 때 */
  session: 'mg_session_v1',
  /** 인터넷이 끊겨 보내지 못한 후기·의견 (다음 방문 때 다시 보냄) */
  pending: 'mg_pending_v1',
  /** 최근 본 사주 목록 */
  recent: 'mg_recent',
  /** 시안 전용 계정·구매 기록 (실제 사이트에서는 쓰지 않음) */
  demoDevice: 'mg_demo_device',
  demoPurchases: 'mg_demo_purchases',
  demoAlias: 'mg_demo_alias',
  /** 미리보기 전용 — 지난번 결과 주소 */
  previewLast: 'mg_preview_last',
  /** 실제 결제용 구매 코드 (결제 확인 서버의 계정) */
  account: 'mg_account_v1',
  /** 휴대폰 결제창이 다른 주소로 넘어갔다 돌아올 때 — 결제 번호와 돌아갈 화면 (sessionStorage) */
  payReturn: 'mg_pay_return_v1',
  /** 위와 같은 내용을 이 브라우저에도 잠깐 적어 둔다 (localStorage) — 결제 앱이 새 탭으로 돌려보냈을 때 하던 화면을 찾으려고. 돌아오면 지운다 */
  payReturnKeep: 'mg_pay_return_keep_v1',
  /** 심사용 접속 표시 — 심사용 주소로 들어온 브라우저에만 남는다 (localStorage) */
  review: 'mg_review_v1',
  /** 시안 전용 — 이 기기에서 쓴 무료 코드 */
  demoCoupons: 'mg_demo_coupons',
  /** 휴대폰에서 이름만 넣고 결제하다 결제사가 받아 주지 않았을 때 — 이번 탭에서는 휴대폰 번호·이메일 칸도 보여 준다 (sessionStorage) */
  payFull: 'mg_pay_full_v1',
  /** 궁합 전용 주소(?go=match)로 들어온 방문 표시 — 결과 화면이 궁합 칸을 펼치고 지운다 (sessionStorage) */
  go: 'mg_go_v1',
  /** 궁합 초대 링크로 들어온 방문 표시 (sessionStorage) — lib/invite.ts */
  invite: 'mg_invite_v1',
  /** '다음 한 가지' 미리보기 스위치(?p7=…) — 이번 탭에만 */
  nextPreview: 'mg_p7_v1',
  /** 결제 이벤트 안내 창을 이번 탭에서 봤는지 (sessionStorage) */
  eventSeen: 'mg_event_seen_v1',
  /** 글자 크기 (0 보통 · 1 크게 · 2 더 크게) */
  textSize: 'mg_text_size_v1',
  /** 이번 방문에 들어온 경로 (sessionStorage) — lib/source.ts */
  source: 'mg_source_v1',
  /** 결제할 때 넣은 구매자 정보 — 손님이 '이 기기에 기억하기'를 골랐을 때만 (lib/buyerMemo.ts) */
  buyer: 'mg_buyer_v1',
  /** 토스 미니앱 — 주문서를 열기 전에 적어 둔 '사려던 것' (지급이 끊겼을 때 다시 지급, lib/tossApi.ts) */
  tossWaiting: 'mg_toss_waiting_v1',
  /** 토스 미니앱 — 이미 지급한 주문 번호 */
  tossGranted: 'mg_toss_granted_v1',
  /** 손님이 넣은 할인 코드 (lib/promo.ts) */
  promo: 'mg_promo_v1',
  /** 카카오 로그인 — 로그인 표와 저장한 내 사주 주소 (lib/login.ts) */
  login: 'mg_login_v1',
  /** 카카오 로그인 화면에 다녀오는 동안 — 확인값과 돌아갈 화면 */
  loginReturn: 'mg_login_return_v1',
} as const;

/** 사람·날짜마다 이름이 달라지는 기록의 앞부분 */
export const STORAGE_PREFIX = {
  /** 명경이가 맞혀 볼게요 — 사람별 답 */
  hits: 'myeong-hits:',
  /** 개운법 오늘의 실천 체크 */
  gaeunRoutine: 'gaeun-routine-',
} as const;

const ours = (k: string) => Object.values(STORAGE).includes(k as never) || Object.values(STORAGE_PREFIX).some((p) => k.startsWith(p));

/** 이용자가 개인정보처리방침에서 ‘이 기기의 기록 모두 지우기’를 눌렀을 때 — 명경사주 것만 지운다 */
export function clearAllLocal() {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => !!k && ours(k));
    for (const k of keys) localStorage.removeItem(k);
  } catch {
    /* 저장소를 쓸 수 없는 브라우저 */
  }
  try {
    sessionStorage.clear();
  } catch {
    /* noop */
  }
  window.dispatchEvent(new Event('mg-account'));
}

/** 삭제 요청 때 알려 줄 기기 식별값 (없으면 만들지 않는다) */
export function deviceIdForRequest(): string {
  try {
    return localStorage.getItem(STORAGE.session) ?? '';
  } catch {
    return '';
  }
}
