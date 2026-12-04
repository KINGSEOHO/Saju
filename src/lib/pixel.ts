/**
 * 메타(페이스북·인스타그램) 광고 성과 측정 — 메타 픽셀의 이미지 요청 방식.
 * 메타의 스크립트(fbevents.js)는 불러오지 않는다: 스크립트는 지금 주소 전체를 보내는데, 결과 주소(#/r?…)에는 이름·생년월일이 들어 있어서다.
 * 대신 주소는 '사이트 주소 + 경로'만 넣어 우리가 직접 보낸다(해시·꼬리표 빼고). 우리 사이트에 쿠키를 심지 않는다.
 * 보내는 것: 이벤트 이름 · 고민 종류(content_ids) · 금액(KRW). 이름·생년월일·출생 시각·전화번호·이메일은 보내지 않는다.
 *
 * 켜지는 조건: 저장소 변수 META_PIXEL_ID가 있고, 개인정보처리방침에 적은 시행일(PIXEL_FROM, 2026-11-30)이 지났을 때.
 * 시안(PAYWALL_DEMO)·미리보기에서는 보내지 않는다.
 */
import { PAYWALL_DEMO } from '../config/plans.ts';
import { TOSS } from '../config/toss.ts';
import type { FunnelMeta, Step } from './funnel.ts';

const ID = ((import.meta.env.VITE_META_PIXEL_ID as string | undefined) ?? '').trim();

/** 2026-11-30 00:00 한국 시각 — 처리방침 시행일. 사용자가 예고 기간 없이 바로 시행하기로 정했다 */
export const PIXEL_FROM = Date.UTC(2026, 10, 29, 15);

/** 우리 단계 → 메타 표준 이벤트 */
const EVENT: Partial<Record<Step, string>> = {
  visit: 'PageView',
  analyze: 'ViewContent',
  lock_view: 'AddToCart',
  pay_click: 'InitiateCheckout',
  paid: 'Purchase',
};

/** 보낼 주소를 만든다 (화면과 무관한 순수 계산 — 테스트용) */
export function pixelUrl(id: string, step: Step, meta: FunnelMeta, page: string, now: number): string | null {
  const ev = EVENT[step];
  if (!id || !/^\d{6,20}$/.test(id) || !ev) return null;
  const q = new URLSearchParams({ id, ev, dl: page, rl: '', if: 'false', ts: String(now) });
  if (typeof meta.item === 'string') {
    q.set('cd[content_ids]', JSON.stringify([meta.item]));
    q.set('cd[content_type]', 'product');
  }
  if (typeof meta.amount === 'number' && (step === 'pay_click' || step === 'paid' || step === 'lock_view')) {
    q.set('cd[value]', String(meta.amount));
    q.set('cd[currency]', 'KRW');
  }
  return `https://www.facebook.com/tr?${q.toString()}`;
}

/** 단계별 측정(lib/funnel.ts)이 부른다 — 켜져 있지 않으면 아무것도 하지 않는다 */
export function pixel(step: Step, meta: FunnelMeta = {}): void {
  // 토스 미니앱에서는 보내지 않는다 (광고 측정은 토스가 주는 도구만)
  if (!ID || PAYWALL_DEMO || TOSS || typeof window === 'undefined') return;
  const now = Date.now();
  if (now < PIXEL_FROM) return;
  const url = pixelUrl(ID, step, meta, `${location.origin}${location.pathname}`, now);
  if (!url) return;
  try {
    const img = new Image(1, 1);
    img.referrerPolicy = 'origin';
    img.src = url;
  } catch {
    /* 못 보내도 화면에는 아무 영향이 없다 */
  }
}
