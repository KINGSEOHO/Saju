/**
 * 할인 코드(config/plans.ts의 PROMO) — 손님이 코드를 넣었는지를 이 기기에만 적어 둔다.
 * 코드를 넣으면 잠금 화면의 값이 반으로 바뀌고, 결제할 때 서버가 다시 확인한다 (기간 안인지 · 이 구매 코드로 이미 썼는지).
 * 홍보 글의 주소 꼬리표(?promo=코드)로 들어와도 같은 코드가 들어간다. 토스 안 미니앱에서는 쓰지 않는다.
 */
import { normalizePromo, promoLive } from '../config/plans.ts';
import { TOSS } from '../config/toss.ts';
import { STORAGE } from './storageKeys.ts';

export function readPromo(): string | null {
  try {
    const v = localStorage.getItem(STORAGE.promo);
    return v ? normalizePromo(v) : null;
  } catch {
    return null;
  }
}

/** 이 구매 코드로 할인 코드를 이미 썼는지 — 구매 기록을 읽은 쪽(useUnlock)이 알려 준다 */
let used = false;
export const notePromoUsed = (v: boolean) => void (used = v);

/** 지금 값이 깎이는지 — 코드를 넣었고, 기간 안이고, 아직 안 썼을 때 */
export const promoOn = (now = Date.now()) => !TOSS && !used && promoLive(now) && !!readPromo();

/** 코드 넣기 — 'no': 할인 코드가 아님 · 'expired': 기간이 지남 · 'used': 이 구매 코드로 이미 씀 */
export function applyPromo(raw: string, now = Date.now()): 'ok' | 'no' | 'expired' | 'used' {
  const code = TOSS ? null : normalizePromo(raw);
  if (!code) return 'no';
  if (!promoLive(now)) return 'expired';
  if (used) return 'used';
  try {
    localStorage.setItem(STORAGE.promo, code);
  } catch {
    return 'no';
  }
  // 값이 바뀌었다고 화면들에 알린다 (구매 기록을 다시 읽으며 함께 그려진다)
  window.dispatchEvent(new Event('mg-account'));
  return 'ok';
}

/** 주소에 ?promo=코드 가 붙어 있으면 적어 둔다 — 화면을 그리기 전에 한 번 */
export function capturePromo(): void {
  try {
    const v = new URLSearchParams(location.search).get('promo');
    if (v && !TOSS && normalizePromo(v) && promoLive()) localStorage.setItem(STORAGE.promo, normalizePromo(v)!);
  } catch {
    /* 저장이 안 되는 브라우저 — 코드를 직접 넣으면 된다 */
  }
}
