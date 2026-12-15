/**
 * 토스 안 미니앱의 결제 — 토스 인앱 결제(IAP). lib/account.ts의 AccountApi와 같은 모양이라 화면은 그대로 쓴다.
 *
 * 순서: 이미 열린 것인지 먼저 확인 → 토스 주문서(IAP.createOneTimePurchaseOrder) → 결제가 되면 토스가 '상품 지급'(processProductGrant)을 부른다
 *       → 구매 기록을 남기고 true를 돌려준다. 지급이 끝나지 못한 주문은 다음에 열 때 다시 지급한다(recoverTossOrders).
 *
 * ⚠️ 1단계(시안): 구매 기록을 이 휴대폰의 토스 웹뷰 저장소에만 남긴다. 출시 전에 결제 확인 서버로 옮겨야 한다 —
 *    토스 사용자 키(lib/toss.ts의 tossUserKey)로 계정을 찾고, 서버가 토스 주문 상태 조회 API(mTLS)로 주문을 확인한 뒤 기록한다.
 *    그래야 휴대폰을 바꿔도 산 리포트가 열려 있고(비게임 출시 가이드 '인앱 결제' 항목), 저장소를 고쳐 여는 것도 막힌다.
 *
 * 토스에서는 구매 코드·무료 코드·결제 이벤트를 쓰지 않는다 (토스 계정으로 구분하고, 결제는 인앱 결제만 허용된다).
 */
import { TOSS_SKU } from '../config/toss.ts';
import { demoApi, type AccountApi, type PayResult } from './account.ts';
import { checkPurchase, shortTarget, type Purchase } from './entitlements.ts';
import { STORAGE } from './storageKeys.ts';
import { tossErrorCode, tossSdk } from './toss.ts';

/** 어느 인앱 상품으로 결제하는지 — 고민 하나 · 신년운세 · 전체 묶음 · 궁합·재회 */
export function skuOf(p: Pick<Purchase, 'kind' | 'item'>): string | null {
  if (p.kind === 'all') return TOSS_SKU.all;
  if (p.kind === 'partner') return TOSS_SKU.partner;
  if (p.kind === 'cards') return TOSS_SKU.cards;
  if (p.kind === 'one') return p.item === 'year' ? TOSS_SKU.year : TOSS_SKU.concern;
  return null;
}

interface Waiting {
  sku: string;
  purchase: Purchase;
}
/** 주문서를 열기 전에 무엇을 사려던 것인지 적어 둔다 — 결제는 됐는데 앱이 꺼져 지급을 못 했을 때 다시 지급하려고 */
const readWaiting = (): Waiting[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE.tossWaiting) ?? '[]') as Waiting[];
  } catch {
    return [];
  }
};
const writeWaiting = (list: Waiting[]) => {
  try {
    localStorage.setItem(STORAGE.tossWaiting, JSON.stringify(list.slice(-10)));
  } catch {
    /* 저장이 안 되면 이번 화면에서만 */
  }
};
const same = (a: Purchase, b: Purchase) => a.kind === b.kind && a.item === b.item && shortTarget(a.target) === shortTarget(b.target);
const dropWaiting = (p: Purchase) => writeWaiting(readWaiting().filter((w) => !same(w.purchase, p)));

/** 이미 지급한 주문 번호 — 같은 주문을 두 번 지급하지 않게 */
const granted = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE.tossGranted) ?? '[]') as string[];
  } catch {
    return [];
  }
};
async function grant(orderId: string, p: Purchase): Promise<boolean> {
  const done = granted();
  if (done.includes(orderId)) return true;
  await demoApi.record(p);
  try {
    localStorage.setItem(STORAGE.tossGranted, JSON.stringify([...done, orderId].slice(-200)));
  } catch {
    /* 기록은 남았다 */
  }
  dropWaiting(p);
  window.dispatchEvent(new Event('mg-account'));
  return true;
}

let recovering: Promise<number> | null = null;
/**
 * 결제는 됐지만 지급이 끝나지 못한 주문을 다시 지급한다 — 결과 화면을 열 때 한 번만 부른다.
 * 돌려주는 값: 다시 지급한 건수
 */
export function recoverTossOrders(): Promise<number> {
  recovering ??= (async () => {
    const waiting = readWaiting();
    if (!waiting.length) return 0;
    try {
      const { IAP } = await tossSdk();
      if (!IAP.getPendingOrders.isSupported()) return 0;
      const { orders } = await IAP.getPendingOrders();
      let n = 0;
      for (const o of orders) {
        const w = readWaiting().find((x) => x.sku === o.sku);
        if (!w) continue;
        if (await grant(o.orderId, w.purchase)) {
          await IAP.completeProductGrant({ params: { orderId: o.orderId } }).catch(() => false);
          n++;
        }
      }
      return n;
    } catch {
      return 0;
    }
  })();
  return recovering;
}

const WHY: Record<string, string> = {
  NETWORK_ERROR: '인터넷 연결이 불안정해요. 잠시 뒤 다시 해 주세요.',
  PAYMENT_PENDING: '결제 승인을 기다리는 중이에요. 승인이 끝나면 다시 열어 주세요.',
  INVALID_USER_ENVIRONMENT: '이 기기나 계정에서는 살 수 없는 상품이에요.',
  KOREAN_ACCOUNT_ONLY: '한국 앱스토어 계정에서만 결제할 수 있어요.',
  APP_MARKET_VERIFICATION_FAILED: '결제는 됐지만 확인이 끝나지 않았어요. 앱을 다시 열면 이어서 처리돼요.',
  TOSS_SERVER_VERIFICATION_FAILED: '결제는 됐지만 확인이 끝나지 않았어요. 앱을 다시 열면 이어서 처리돼요.',
  PRODUCT_NOT_GRANTED_BY_PARTNER: '결제는 됐지만 리포트를 여는 데 실패했어요. 앱을 다시 열면 이어서 처리돼요.',
};

export const tossApi: AccountApi = {
  current: () => demoApi.current(),
  purchases: () => demoApi.purchases(),
  async pay(p, season): Promise<PayResult> {
    const sku = skuOf(p);
    if (!sku) return { ok: false, reason: 'fail' };
    const check = checkPurchase(await demoApi.purchases(), p, season);
    if (check !== 'ok') return { ok: false, reason: check };
    let sdk: Awaited<ReturnType<typeof tossSdk>>;
    try {
      sdk = await tossSdk();
    } catch {
      return { ok: false, reason: 'fail' };
    }
    if (!sdk.IAP.createOneTimePurchaseOrder.isSupported()) return { ok: false, reason: 'fail', detail: '토스 앱을 최신 버전으로 업데이트한 뒤 다시 해 주세요.' };
    writeWaiting([...readWaiting().filter((w) => !same(w.purchase, p)), { sku, purchase: p }]);
    return new Promise<PayResult>((resolve) => {
      let cleanup: (() => void) | undefined;
      let ended = false;
      const end = (r: PayResult) => {
        if (ended) return;
        ended = true;
        try {
          cleanup?.();
        } catch {
          /* 이미 정리됨 */
        }
        resolve(r);
      };
      try {
        cleanup = sdk.IAP.createOneTimePurchaseOrder({
          options: { sku, processProductGrant: ({ orderId }) => grant(orderId, p).catch(() => false) },
          onEvent: (e) => {
            if (e.type === 'success') end({ ok: true, code: '' });
          },
          onError: (e) => {
            const code = tossErrorCode(e);
            // 주문서에서 나갔으면 사려던 기록을 지운다 (돈이 나가지 않았다)
            if (code === 'USER_CANCELED') dropWaiting(p);
            end(
              code === 'USER_CANCELED'
                ? { ok: false, reason: 'cancel' }
                : { ok: false, reason: 'fail', detail: WHY[code] ?? (code === 'UNSUPPORTED_APP_VERSION' && e instanceof Error ? e.message : undefined) },
            );
          },
        });
      } catch (e) {
        end({ ok: false, reason: 'fail', detail: tossErrorCode(e) === 'UNSUPPORTED_APP_VERSION' && e instanceof Error ? e.message : undefined });
      }
    });
  },
  redeem: async () => ({ ok: false, merged: 0 }),
  coupon: async () => ({ ok: false, reason: 'fail' }),
  gifts: async () => [],
  eventLeft: async () => 0,
  claimGift: async () => ({ ok: false, reason: 'fail' }),
};
