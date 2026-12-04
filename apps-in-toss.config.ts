import { defineConfig } from '@apps-in-toss/web-framework/config';

/**
 * 토스 안 미니앱(앱인토스) 설정 — `npm run build:toss`가 dist-toss를 묶어 .ait 파일을 만든다.
 * appName은 앱인토스 콘솔에 등록한 이름과 같아야 올릴 수 있다 (환경변수 VITE_TOSS_APP으로 바꾼다).
 */
export default defineConfig({
  appName: process.env.VITE_TOSS_APP || 'mgsaju',
  permissions: [{ name: 'clipboard', access: 'write' }],
  navigationBar: { withBackButton: true, withHomeButton: true, theme: 'light' },
  webView: { bounces: false, pullToRefreshEnabled: false, allowsBackForwardNavigationGestures: true },
  webBundleDir: 'dist-toss',
});
