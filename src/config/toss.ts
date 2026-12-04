/**
 * 토스 안 미니앱(앱인토스) 빌드인지 — `VITE_TOSS=1`로 빌드할 때만 켜진다 (npm run build:toss).
 * 웹사이트(mgsaju.io.kr) 빌드에는 아무 영향이 없다.
 *
 * 토스 정책(서비스 오픈 정책 · 비게임 출시 가이드)에 맞추려고 달라지는 것:
 *  - 결제는 토스 인앱 결제만 (포트원 결제창·구매 코드·무료 코드는 쓰지 않는다)
 *  - 우리 사이트로 내보내는 링크·검색용 페이지 없음, 공유 링크는 토스 링크(intoss://)
 *  - 밝은 화면만, 확대·축소 막음, 메타 픽셀 끔
 */
const ENV = import.meta.env as Record<string, string | undefined>;
export const TOSS = ENV.VITE_TOSS === '1';
/** 앱인토스 콘솔에 등록한 앱 이름(영문) — apps-in-toss.config.ts의 appName과 같아야 한다 */
export const TOSS_APP = ENV.VITE_TOSS_APP || 'mgsaju';
/** 인앱 상품 ID — 콘솔에서 상품을 등록한 뒤 받은 값으로 채운다 (저장소 변수 TOSS_SKU_*) */
export const TOSS_SKU = {
  concern: ENV.VITE_TOSS_SKU_CONCERN || 'concern',
  year: ENV.VITE_TOSS_SKU_YEAR || 'year',
  all: ENV.VITE_TOSS_SKU_ALL || 'all',
  partner: ENV.VITE_TOSS_SKU_PARTNER || 'partner',
  cards: ENV.VITE_TOSS_SKU_CARDS || 'cards',
};
