/**
 * 앱 안 브라우저(카카오톡·인스타그램 등에서 링크를 누르면 열리는 창) 알아보기.
 * 이런 창에서는 파일 내려받기와 휴대폰 공유 창이 자주 막혀서, 사진은 화면에 띄워 길게 눌러 저장하게 한다.
 */
export type InApp = 'kakao' | 'threads' | 'instagram' | 'facebook' | 'naver' | 'line' | 'band' | 'other';

export function inApp(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): InApp | null {
  if (/KAKAOTALK/i.test(ua)) return 'kakao';
  // 스레드 앱은 자기 이름 대신 'Barcelona'라고 적는다 (인스타그램보다 먼저 본다)
  if (/Barcelona/i.test(ua)) return 'threads';
  if (/Instagram/i.test(ua)) return 'instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS/i.test(ua)) return 'facebook';
  if (/NAVER\(inapp|NAVER\/|whale.*inapp/i.test(ua)) return 'naver';
  if (/\bLine\//i.test(ua)) return 'line';
  if (/BAND\//i.test(ua)) return 'band';
  // 안드로이드 웹뷰 표시('; wv)')나 다른 앱 표시
  if (/; wv\)|DaumApps|everytimeApp|KAKAOSTORY/i.test(ua)) return 'other';
  return null;
}

export const IN_APP_NAME: Record<InApp, string> = {
  kakao: '카카오톡',
  threads: '스레드',
  instagram: '인스타그램',
  facebook: '페이스북',
  naver: '네이버',
  line: '라인',
  band: '밴드',
  other: '앱',
};

export function isIOS(ua: string = navigator.userAgent): boolean {
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document);
}

/**
 * 결제창이 휴대폰용으로 뜨는 기기인지 — 포트원 결제창 스크립트가 보는 것(브라우저가 알려 주는 기기 종류)과 같게 화면 폭이 아니라 UA로 본다.
 * 휴대폰용 결제창에서는 구매자 이름만 필수라서(이니시스 V2), 이때만 휴대폰 번호·이메일 칸을 숨긴다.
 * 애매한 기기(안드로이드 태블릿 · 컴퓨터처럼 보이는 아이패드)는 컴퓨터로 봐서 세 칸을 다 받는다 — 덜 받아서 결제가 막히는 일이 없게.
 */
export function payMobile(ua: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): boolean {
  if (/iP(hone|od|ad)/.test(ua)) return true;
  return /Android/i.test(ua) && /mobile(?:[;/]| [ \w/.]*safari)/i.test(ua);
}

/** 결제하다 다른 앱으로 넘어갔다 돌아오는 길이 끊기기 쉬운 앱 안 브라우저 — 결제 확인 창에서 '다른 브라우저로 열기'를 안내한다 */
export function payHintApp(app: InApp | null = inApp()): app is 'instagram' | 'threads' | 'facebook' {
  return app === 'instagram' || app === 'threads' || app === 'facebook';
}

/** 안드로이드에서 지금 주소를 크롬으로 여는 주소 (크롬이 없으면 지금 창에 그대로 남는다). 맨 뒤의 #Intent 앞까지가 열 주소라 결과 주소(#/r?…)도 그대로 간다 */
export function chromeIntent(href: string): string {
  return `intent://${href.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/** 휴대폰의 다른 브라우저로 다시 연다 — 카카오톡은 기본 브라우저, 안드로이드의 인스타그램·스레드·페이스북은 크롬. 열 수 있으면 true */
export function openExternal(): boolean {
  const app = inApp();
  if (app === 'kakao') {
    window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(window.location.href)}`;
    return true;
  }
  if (payHintApp(app) && !isIOS() && /Android/i.test(navigator.userAgent)) {
    window.location.href = chromeIntent(window.location.href);
    return true;
  }
  return false;
}

/** 다른 브라우저로 여는 방법 안내 (카카오톡은 버튼으로 바로 열 수 있다) */
export function externalHint(app: InApp): string {
  if (app === 'kakao') return '';
  return isIOS() ? '오른쪽 위(또는 아래) ··· 메뉴에서 ‘외부 브라우저로 열기’나 ‘Safari로 열기’를 눌러 주세요.' : '오른쪽 위 ⋮ 메뉴에서 ‘다른 브라우저로 열기’나 ‘Chrome으로 열기’를 눌러 주세요.';
}
