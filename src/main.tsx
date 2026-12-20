import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './index.css';
import { captureSource } from './lib/source.ts';
import { capturePromo } from './lib/promo.ts';
import { captureGo } from './lib/goMatch.ts';
import { captureInvite } from './lib/invite.ts';
import { captureNextPreview } from './lib/next.ts';
import { applyTextSize, loadTextSize } from './lib/textSize.ts';
import { STORAGE } from './lib/storageKeys.ts';

applyTextSize(loadTextSize());
captureSource();
capturePromo();
captureNextPreview();
captureGo();
// 궁합 초대 링크로 들어왔으면 보낸 사람을 상대 칸에 넣고, 초대로 연 방문을 한 번 남긴다
if (captureInvite()) void import('./lib/funnel.ts').then((m) => m.track('invite_open', {}, false));

// 휴대폰 결제창에서 돌아왔으면 결제 확인을 마저 하고 결제하던 화면으로 — 그때만 결제 코드를 불러온다 (첫 화면을 가볍게)
if (location.search.includes('pay_return')) void import('./lib/payApi.ts').then((m) => m.resumePayment());
// 결제창으로 넘어갔다가 '뒤로'로 돌아온 경우 — 적어 둔 결제 번호가 남아 있을 때만 결제 코드를 불러온다
const abandoned = () => {
  try {
    if (!location.search.includes('pay_return') && sessionStorage.getItem(STORAGE.payReturn)?.includes('paymentId')) void import('./lib/payApi.ts').then((m) => m.resumeAbandoned());
  } catch {
    /* 저장이 막힌 브라우저 */
  }
};
abandoned();
window.addEventListener('pageshow', (e) => e.persisted && abandoned());

// 카카오 로그인 화면에서 돌아왔으면 로그인을 마저 한다
if (location.search.includes('state=mgk')) void import('./lib/login.ts').then((m) => m.resumeLogin());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
