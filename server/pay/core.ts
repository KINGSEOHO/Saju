/**
 * 결제 확인 서버의 규칙 — 저장소(Store)와 결제대행(Gateway)만 바꿔 끼우면 어디서든 같다 (Supabase Edge Function · 시험).
 *
 *  1. prepare: 손님이 고른 상품을 서버가 그 계정의 최신 구매 기록으로 다시 계산한다(checkPurchase).
 *     값이 맞을 때만 주문(결제 번호 · 금액)을 만든다. 화면이 보낸 금액을 그대로 믿지 않는다.
 *  2. 손님이 포트원 결제창에서 결제한다.
 *  3. confirm: 포트원에 그 결제를 직접 물어 '결제됨 · 금액 · 원화'가 주문과 같을 때만 구매 기록을 남긴다.
 *     그사이 다른 기기에서 먼저 산 것이 있어 이미 열린 것이면(owned) 결제를 전액 취소한다.
 *     같은 결제를 두 번 확인해도(화면 · 웹훅) 기록은 한 번만 남는다.
 *  4. redeem: 다른 기기의 구매 코드로 합칠 때 겹쳐 낸 돈(overpaid)은 그 결제를 부분 취소해 돌려준다.
 *  5. 환불: 이미 기록한 결제를 포트원이 '취소됨'이라고 답하면(콘솔에서 환불) 그 기록을 전액 환불로 적어 리포트를 닫는다.
 *     웹훅 내용은 믿지 않고 늘 포트원에 다시 묻는다. 일부 취소는 포트원이 알려 준 취소 합계까지만 적는다(우리가 합치며 돌려준 몫과 겹쳐 세지 않게).
 *
 * 기록에는 '구매 코드 · 산 항목 · 사주 구분값(생일로 만든 짧은 암호값) · 금액 · 결제 번호 · 언제'만 남는다.
 */
import { checkPurchase, entOf, isOpen, overpaid, promoUsed, shortTarget, type Purchase, type SeasonKey } from '../../src/lib/entitlements.ts';
import { CONCERNS } from '../../src/report/concernList.ts';
import { newCode, normalizeCode, secureRandom } from '../../src/lib/code.ts';
import { normalizePromo, OFFER_RULES, PRICES } from '../../src/config/plans.ts';

/** 저장한 구매 기록 — 결제 번호가 있어야 나중에 환불(부분 취소)할 수 있다 */
export interface StoredPurchase extends Purchase {
  paymentId?: string;
}

export interface Order {
  paymentId: string;
  code: string;
  purchase: Purchase;
  season: SeasonKey;
  status: 'ready' | 'confirming' | 'paid' | 'cancelled';
  at: number;
}

export interface Store {
  createAccount(code: string): Promise<boolean>;
  hasAccount(code: string): Promise<boolean>;
  /** 합쳐진 예전 코드 → 지금 코드 (없으면 그대로) */
  aliasOf(code: string): Promise<string | null>;
  /** from → to 합치기를 맡는다 — from에 이미 합친 곳이 있으면 false (같은 코드를 동시에 두 번 합쳐도 한 번만) */
  claimAlias(from: string, to: string): Promise<boolean>;
  /** 맡았던 합치기를 물린다 (서로를 가리키게 될 때) */
  dropAlias(from: string): Promise<void>;
  purchases(code: string): Promise<StoredPurchase[]>;
  addPurchase(code: string, p: StoredPurchase): Promise<void>;
  /** from 계정의 기록을 to 계정으로 옮기고, 이번에 실제로 옮긴 기록을 돌려준다 */
  movePurchases(from: string, to: string): Promise<StoredPurchase[]>;
  /**
   * 그 결제의 돌려준 돈을 total까지 올린다 — 이미 그 이상이면 그대로 둔다 (줄이지 않는다).
   * 더하지 않고 '합계'로 적어서, 같은 취소를 합치기와 웹훅이 함께 적어도 두 번 세지 않는다.
   */
  raiseRefund(paymentId: string, total: number): Promise<void>;
  /** 합친 계정이 이벤트로 받은 코드도 함께 옮긴다 */
  moveGifts(from: string, to: string): Promise<void>;
  /** 전액 돌려준 결제로 받은 이벤트 코드는 (아직 안 썼으면) 끝낸다 */
  voidGift(paymentId: string, now: number): Promise<void>;
  /** 이 결제로 받은 이벤트 코드를 누가 이미 썼는지 (기간이 지났거나 끝낸 것은 쓴 것이 아니다) */
  giftUsed(paymentId: string): Promise<boolean>;
  saveOrder(o: Order): Promise<void>;
  getOrder(paymentId: string): Promise<Order | null>;
  /** ready → confirming 을 한 번만 허락한다 (동시에 두 번 확인해도 기록이 한 번만 남게) */
  claimOrder(paymentId: string): Promise<boolean>;
  setOrderStatus(paymentId: string, status: Order['status']): Promise<void>;
  /** 무료 코드를 쓴다 — 아직 안 썼고 기간 안이면 '썼음'으로 바꾸고 true (한 번만, 동시에 두 번 써도 하나만) */
  takeCoupon(hash: string, now: number, use: { code: string; item: string }): Promise<boolean>;
  /** 쓴 뒤 기록에 실패했을 때 되돌린다 */
  releaseCoupon(hash: string): Promise<void>;
  /** 쓰지 못한 까닭 — 없는 코드 · 이미 쓴 코드 · 기간이 지난 코드 (손님에게 정확히 알려 주려고) */
  couponState?(hash: string, now: number): Promise<'none' | 'used' | 'expired' | 'ok'>;
  /** 결제 이벤트 — 이 결제에 무료 코드 하나를 준다 (같은 결제면 같은 코드, 남은 코드가 없으면 null) */
  takeGift(paymentId: string, code: string): Promise<string | null>;
  /** 이 계정이 이벤트로 받은 코드들 (어느 결제로 받았는지 함께) */
  giftsOf(code: string): Promise<{ code: string; used: boolean; paymentId: string }[]>;
  /** 이벤트로 나눠 줄 수 있는 코드 수 (0이면 이벤트 끝) */
  giftsLeft(): Promise<number>;
}

export interface PaymentInfo {
  status: string;
  total: number;
  currency: string;
  /** 결제가 안 됐을 때 포트원이 알려 준 사유 (PG 코드·메시지) — 서버 기록에만 남기고 손님 화면으로는 보내지 않는다 */
  why?: string;
  /** 포트원 테스트 채널로 한 결제 (실제 돈이 오가지 않거나 자동 취소된다) */
  test?: boolean;
  /** 결제된 시각 (ms) */
  paidAt?: number;
  /** 지금까지 취소된 금액의 합 (원) — 일부 취소(PARTIAL_CANCELLED)일 때 쓴다 */
  cancelled?: number;
}

export interface Gateway {
  getPayment(paymentId: string): Promise<PaymentInfo | null>;
  cancel(paymentId: string, amount: number | null, reason: string): Promise<void>;
  /** 수동 승인 — 결제창이 인증만 받고 승인표(paymentToken)를 주면 서버가 승인을 요청해야 돈이 나간다 */
  approve?(paymentId: string, token: string, amount: number): Promise<void>;
  /** 테스트 채널 결제도 기록할지 — 개발·시험 때만 켠다 (결제 확인 함수의 PAY_ALLOW_TEST=1) */
  allowTest?: boolean;
}

export type ApiResult = Record<string, unknown> & { ok: boolean };

const KINDS = new Set(['one', 'all', 'partner', 'cards']);
/** 고민들 + 카드 전부 열기(cards) */
const ITEMS = new Set<string>([...CONCERNS.map((c) => c.id), 'cards']);

/** 사주의 해 — 입춘(2월 4일 무렵) 전이거나 10월부터는 다음 해 신년운세를 판다 (report/season.ts와 같은 셈, 서버 시각 기준) */
export function seasonYearsAt(now: number): number[] {
  const kst = new Date(now + 9 * 3600_000);
  const y = kst.getUTCFullYear();
  // 화면은 손님 기기 시각으로 정하므로 경계 날짜 앞뒤 하루씩은 둘 다 받아 준다
  return [y, y + 1];
}

/** 손님이 보낸 구매 기록을 믿을 수 있는 모양으로만 받는다 */
export function cleanPurchase(raw: unknown): Purchase | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.kind !== 'string' || !KINDS.has(p.kind)) return null;
  if (typeof p.item !== 'string' || !ITEMS.has(p.item)) return null;
  if (typeof p.target !== 'string' || !/^[0-9a-z>]{1,40}$/.test(p.target)) return null;
  if (typeof p.amount !== 'number' || !Number.isInteger(p.amount) || p.amount <= 0 || p.amount > 100000) return null;
  const year = typeof p.year === 'number' && Number.isInteger(p.year) ? p.year : undefined;
  if ((p.kind === 'partner') !== (p.item === 'match')) return null;
  if ((p.kind === 'cards') !== (p.item === 'cards')) return null;
  // 할인 코드는 아는 코드일 때만 받는다 (모르는 글자가 오면 주문을 만들지 않는다)
  const promo = p.promo === undefined ? undefined : typeof p.promo === 'string' ? normalizePromo(p.promo) : null;
  if (promo === null) return null;
  // 사주 구분값은 짧은 값(256칸)으로만 남긴다 — 예전 화면이 보낸 긴 값도 바꿔서 (생일을 되찾지 못하게)
  return { kind: p.kind as Purchase['kind'], item: p.item as Purchase['item'], target: shortTarget(p.target), amount: p.amount, at: 0, ...(year ? { year } : {}), ...(promo ? { promo } : {}) };
}

/** 합친 코드를 따라가는 최대 단계 — 일부러 길게 이어 붙여 조회를 늘리지 못하게 */
const MAX_HOPS = 10;

export async function resolve(store: Store, code: string): Promise<string> {
  const seen = new Set<string>();
  let cur = code;
  for (let i = 0; i < MAX_HOPS; i++) {
    const next = await store.aliasOf(cur);
    if (!next || seen.has(next)) return cur;
    seen.add(cur);
    cur = next;
  }
  return cur;
}

export async function createAccount(store: Store, rand: () => number = secureRandom): Promise<ApiResult> {
  for (let i = 0; i < 5; i++) {
    const code = newCode(rand);
    if (await store.createAccount(code)) return { ok: true, code };
  }
  return { ok: false, reason: 'busy' };
}

export async function listPurchases(store: Store, rawCode: unknown): Promise<ApiResult> {
  const code = typeof rawCode === 'string' ? normalizeCode(rawCode) : null;
  if (!code || !(await store.hasAccount(code))) return { ok: false, reason: 'unknown' };
  const cur = await resolve(store, code);
  const list = await store.purchases(cur);
  const gifts = (await store.giftsOf(cur).catch(() => [])).map((g) => ({ code: g.code, used: g.used }));
  // 결제 번호는 손님 화면에 필요 없다
  return {
    ok: true,
    code: cur,
    ...(gifts.length ? { gifts } : {}),
    purchases: list.map((p) => {
      const out: Purchase = { ...p };
      delete (out as StoredPurchase).paymentId;
      return out;
    }),
  };
}

export async function prepare(store: Store, body: { code?: unknown; purchase?: unknown; season?: unknown }, now: number, rand: () => number = secureRandom): Promise<ApiResult> {
  const code = typeof body.code === 'string' ? normalizeCode(body.code) : null;
  if (!code || !(await store.hasAccount(code))) return { ok: false, reason: 'unknown' };
  const p = cleanPurchase(body.purchase);
  if (!p) return { ok: false, reason: 'bad' };
  const s = body.season as SeasonKey | undefined;
  const year = s && typeof s.year === 'number' ? s.year : 0;
  if (!seasonYearsAt(now).includes(year)) return { ok: false, reason: 'bad' };
  const season: SeasonKey = { year, title: typeof s?.title === 'string' ? s.title.slice(0, 20) : '' };
  if ((p.item === 'year' || p.kind === 'all') && p.year !== year) return { ok: false, reason: 'bad' };
  const cur = await resolve(store, code);
  const check = checkPurchase(await store.purchases(cur), p, season, PRICES, OFFER_RULES, now);
  if (check !== 'ok') return { ok: false, reason: check };
  const paymentId = `mg-${now.toString(36)}-${Math.floor(rand() * 36 ** 6)
    .toString(36)
    .padStart(6, '0')}`;
  await store.saveOrder({ paymentId, code: cur, purchase: p, season, status: 'ready', at: now });
  return { ok: true, paymentId, amount: p.amount, orderName: orderName(p, season) };
}

/** 결제창과 카드 명세서에 나오는 이름 */
export function orderName(p: Purchase, season: SeasonKey): string {
  if (p.kind === 'cards') return '명경사주 카드 전부 열기';
  if (p.kind === 'partner') return '명경사주 궁합·재회 리포트';
  if (p.kind === 'all') return '명경사주 전체 묶음';
  if (p.item === 'year') return `명경사주 ${season.title || '신년운세'} 리포트`;
  return `명경사주 ${CONCERNS.find((c) => c.id === p.item)?.title ?? ''} 리포트`;
}

/** 주문을 만든 뒤 이만큼 지나 결제된 것은 받지 않는다 — 결제창은 몇 분이면 끝난다. 묵혀 둔 주문으로 지난 값(할인 기간 등)에 사지 못하게 */
export const ORDER_TTL = 3 * 3600_000;

export async function confirm(store: Store, gw: Gateway, rawId: unknown, now: number, rawToken?: unknown): Promise<ApiResult> {
  const paymentId = typeof rawId === 'string' && /^mg-[0-9a-z-]{4,40}$/.test(rawId) ? rawId : null;
  if (!paymentId) return { ok: false, reason: 'bad' };
  const order = await store.getOrder(paymentId);
  if (!order) return { ok: false, reason: 'unknown' };
  // 결제창을 연 사이 구매 코드를 합쳤으면 지금 코드에 남긴다
  const code = await resolve(store, order.code);
  // 이미 기록한 결제 — 그 뒤 환불(포트원 콘솔에서 취소)됐는지 포트원에 물어 보고, 됐으면 기록을 닫는다.
  // 구매 코드는 결제 번호를 가진 쪽에 돌려준다: 휴대폰 결제창에서 돌아온 창이 처음과 다른 브라우저(앱 안 브라우저 → 기본 브라우저)일 수 있어
  // 그 창에는 구매 코드가 없고, 이 답으로만 산 것을 찾을 수 있다. 결제 번호는 서버가 만든 추측하기 어려운 값이고 횟수 제한(rate.ts)도 건다.
  if (order.status === 'paid') {
    if (await syncRefund(store, gw, order, now)) return { ok: false, reason: 'cancelled' };
    return { ok: true, code, ...(await bundleGift(store, order, code)) };
  }
  if (order.status === 'cancelled') return { ok: false, reason: 'cancelled' };
  let pay = await gw.getPayment(paymentId);
  // 인증만 끝난 결제(READY) + 승인표가 왔으면 승인을 요청한다. 금액은 화면 말고 주문에 적힌 값으로,
  // 이미 열린 것이면 승인하지 않는다(돈을 뺐다가 돌려주지 않게).
  const token = typeof rawToken === 'string' && rawToken.length < 2000 ? rawToken : '';
  if (pay?.status === 'READY' && token && gw.approve) {
    if (now - order.at > ORDER_TTL) return { ok: false, reason: 'expired' };
    const pre = checkPurchase(await store.purchases(code), order.purchase, order.season, PRICES, OFFER_RULES, order.at);
    if (pre !== 'ok') return { ok: false, reason: pre };
    try {
      await gw.approve(paymentId, token, order.purchase.amount);
    } catch (e) {
      // 결제사가 알려 준 글은 서버 기록에만 남긴다 (손님에게는 짧은 상태와 결제 번호만 — 고객센터는 결제 번호로 이 줄을 찾는다)
      console.error('confirm approve failed', paymentId, e instanceof Error ? e.message.slice(0, 200) : e);
      return { ok: false, reason: 'not_paid', status: 'APPROVE_FAILED' };
    }
    pay = await gw.getPayment(paymentId);
  }
  // 포트원이 답한 상태(짧은 코드)만 함께 돌려준다 (READY: 결제창에서 안 끝남 · FAILED · HTTP_401: 키 문제 등). 자세한 사유는 서버 기록에만
  if (!pay || pay.status !== 'PAID') {
    if (pay?.why) console.error('confirm not paid', paymentId, pay.status, pay.why);
    return { ok: false, reason: 'not_paid', status: shortStatus(pay?.status) };
  }
  // 같은 결제를 화면과 웹훅이 동시에 확인해도 한 번만 남긴다
  if (!(await store.claimOrder(paymentId))) {
    // 화면과 웹훅이 동시에 확인하는 중 — 먼저 잡은 쪽이 기록을 마칠 때까지 잠깐(최대 3초쯤) 기다린다
    for (let i = 0; i < 6; i++) {
      const again = await store.getOrder(paymentId);
      if (again?.status === 'paid') return { ok: true, code, ...(await bundleGift(store, order, code)) };
      if (again?.status === 'cancelled') return { ok: false, reason: 'cancelled' };
      await new Promise((r) => setTimeout(r, 500));
    }
    return { ok: false, reason: 'busy' };
  }
  try {
    return await settle(store, gw, order, code, pay, now);
  } catch (e) {
    // 중간에 실패하면(포트원 취소·저장 실패) 주문을 '확인 전'으로 되돌린다 — 그대로 두면 화면도 웹훅도 다시 확인하지 못한다
    await store.setOrderStatus(paymentId, 'ready').catch(() => undefined);
    throw e;
  }
}

/** 손님 화면으로 보내는 상태 — 포트원의 상태 이름이나 HTTP_숫자 꼴만 (그 밖의 글은 보내지 않는다) */
const shortStatus = (s: string | undefined) => (s && /^[A-Z_0-9]{1,30}$/.test(s) ? s : 'none');

/**
 * 이미 기록한 결제가 그 뒤 취소(환불)됐는지 포트원에 물어 맞춘다 — 전액 취소면 true (리포트를 닫았다).
 *  - CANCELLED: 기록의 돌려준 돈을 낸 돈까지 올리고(전액 환불 → 이용권 계산에서 빠진다), 안 쓴 이벤트 코드를 끝내고, 주문을 '취소'로 바꾼다.
 *  - PARTIAL_CANCELLED: 포트원이 알려 준 취소 합계까지만 올린다. 우리가 합치며 돌려준 몫도 그 합계에 들어 있어 겹쳐 세지 않는다.
 * 여러 번 불러도 결과가 같다. 포트원이 답하지 않거나 다른 상태면 아무것도 바꾸지 않는다 (확인하지 못한 채 닫지 않는다).
 */
async function syncRefund(store: Store, gw: Gateway, order: Order, now: number): Promise<boolean> {
  const { paymentId } = order;
  const pay = await gw.getPayment(paymentId).catch(() => null);
  if (!pay) return false;
  const amount = order.purchase.amount;
  const back = pay.status === 'CANCELLED' ? amount : pay.status === 'PARTIAL_CANCELLED' && typeof pay.cancelled === 'number' ? Math.min(Math.max(Math.floor(pay.cancelled), 0), amount) : 0;
  if (back <= 0) return false;
  await store.raiseRefund(paymentId, back);
  if (back < amount) return false;
  await store.voidGift(paymentId, now).catch(() => undefined);
  await store.setOrderStatus(paymentId, 'cancelled');
  return true;
}

/** 결제됨을 확인하고 주문을 맡은 뒤 — 기록하거나, 받을 수 없는 결제면 전액 취소한다 */
async function settle(store: Store, gw: Gateway, order: Order, code: string, pay: PaymentInfo, now: number): Promise<ApiResult> {
  const { paymentId } = order;
  const refundAll = async (reason: string, why: string) => {
    await gw.cancel(paymentId, null, reason);
    await store.setOrderStatus(paymentId, 'cancelled');
    return { ok: false, reason: why };
  };
  // 테스트 채널 결제(채널 키는 화면에 공개돼 있다)로 리포트가 열리지 않게 — 기록하지 않고 취소한다
  if (pay.test && !gw.allowTest) return refundAll('테스트 결제는 받지 않아 자동 취소', 'test');
  if (pay.total !== order.purchase.amount || pay.currency !== 'KRW') return refundAll('결제 금액이 주문과 달라 자동 취소', 'mismatch');
  const list = await store.purchases(code);
  // 앞선 시도가 기록까지 마치고 상태만 못 바꿨으면 — 다시 기록하거나 돌려주지 않고 마무리만 한다
  if (list.some((p) => p.paymentId === paymentId)) {
    await store.setOrderStatus(paymentId, 'paid');
    return { ok: true, code, ...(await bundleGift(store, order, code)) };
  }
  if ((pay.paidAt ?? now) - order.at > ORDER_TTL) return refundAll('주문을 만든 지 오래 지난 결제라 자동 취소', 'expired');
  // 결제창을 연 사이 다른 기기에서 먼저 산 것이 있으면 겹친 결제다 — 기록하지 않고 돌려준다
  const check = checkPurchase(list, order.purchase, order.season, PRICES, OFFER_RULES, order.at);
  if (check !== 'ok') return refundAll('이미 열린 리포트라 자동 취소', check);
  try {
    await store.addPurchase(code, { ...order.purchase, target: shortTarget(order.purchase.target), at: now, paymentId });
  } catch (e) {
    // 기록하지 못했다 — 그사이 같은 계정에 다른 결제가 먼저 기록돼 표의 규칙(할인 코드는 한 건)에 걸렸을 수 있다.
    // 다시 읽어 이 결제가 이미 남아 있으면 마무리만 하고, 이제는 받을 수 없는 결제면 돌려준다. 그 밖의 실패는 다시 확인하게 둔다
    const after = await store.purchases(code);
    if (!after.some((p) => p.paymentId === paymentId)) {
      const again = checkPurchase(after, order.purchase, order.season, PRICES, OFFER_RULES, order.at);
      if (again !== 'ok') return refundAll('이미 열린 리포트라 자동 취소', again);
      throw e;
    }
  }
  await store.setOrderStatus(paymentId, 'paid');
  return { ok: true, code, ...(await bundleGift(store, order, code)) };
}

/** 전체 묶음(19,900원)을 사면 결제하자마자 친구에게 줄 선물 코드(고민 리포트 3,900원 하나)를 준다. 실패해도 결제는 성공으로 둔다 */
async function bundleGift(store: Store, order: Order, code: string): Promise<{ gift?: string }> {
  // 할인 코드로 산 결제는 이벤트에 들지 않는다
  if (order.purchase.kind !== 'all' || order.purchase.promo) return {};
  try {
    const g = await store.takeGift(order.paymentId, code);
    return g ? { gift: g } : {};
  } catch {
    return {};
  }
}

/**
 * 결제 이벤트 — 돈을 내고 결제한 뒤 후기를 남기면 무료 코드 하나. 결제 한 건에 하나 (후기 내용·점수와 상관없이).
 * '카드 전부 열기'(2,900원)는 이벤트에 들지 않는다 — 무료 코드(3,900원짜리)가 낸 돈보다 커서. 할인 코드로 산 결제도 같다.
 * reason: nopay(유료 결제가 없음) · done(결제마다 이미 받음) · soldout(준비한 코드가 다 나감)
 * 후기를 실제로 남겼는지는 여기서 확인하지 못한다 — 후기는 이 서버가 아니라 스프레드시트(Apps Script)로 가서 서버에 기록이 없다.
 * 그래서 '결제 한 건에 하나'와, 그 결제를 돌려줄 때 쓴 코드 값만큼은 돌려주지 않는 것(redeem)으로 남용을 막는다.
 */
export async function claimGift(store: Store, body: { code?: unknown }): Promise<ApiResult> {
  const own = typeof body.code === 'string' ? normalizeCode(body.code) : null;
  if (!own || !(await store.hasAccount(own))) return { ok: false, reason: 'unknown' };
  const code = await resolve(store, own);
  const paid = (await store.purchases(code))
    .filter((p) => p.kind !== 'free' && p.kind !== 'cards' && !p.promo && p.amount > 0 && p.paymentId && (p.refunded ?? 0) < p.amount)
    .sort((a, b) => b.at - a.at);
  if (!paid.length) return { ok: false, reason: 'nopay' };
  const gifted = new Set((await store.giftsOf(code)).map((g) => g.paymentId));
  const next = paid.find((p) => !gifted.has(p.paymentId as string));
  if (!next) return { ok: false, reason: 'done' };
  const gift = await store.takeGift(next.paymentId as string, code);
  return gift ? { ok: true, gift } : { ok: false, reason: 'soldout' };
}

export async function eventInfo(store: Store): Promise<ApiResult> {
  return { ok: true, left: await store.giftsLeft() };
}

/** 무료 코드로 열 수 있는 것 — 3,900원짜리 고민 리포트 */
export const COUPON_ITEMS = new Set(['career', 'love', 'money', 'exam']);
const COUPON_RE = /^(FREE|PASS)([2-9A-HJKMNP-Z]{8})$/;
/** 'PASS-'로 시작하는 코드는 전체 묶음을 연다 (협찬용, 2027-01). 글자 머리까지 해시에 들어가서 'FREE-' 코드를 'PASS-'로 바꿔 넣을 수는 없다 */
export const isPass = (coupon: string) => coupon.startsWith('PASS-');

/** 'free-ab2c 3def' → 'FREE-AB2C-3DEF', 'pass ab2c3def' → 'PASS-AB2C-3DEF' (모양이 아니면 null) */
export function normalizeCoupon(raw: string): string | null {
  const m = COUPON_RE.exec(raw.toUpperCase().replace(/[^0-9A-Z]/g, ''));
  return m ? `${m[1]}-${m[2].slice(0, 4)}-${m[2].slice(4)}` : null;
}

export async function couponHash(code: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 무료 코드로 고민 리포트 하나를 연다. 이미 열려 있으면 코드를 쓰지 않는다.
 * 쓰면 그 코드는 끝 (다시 넣어도 안 된다). 기록은 kind 'free', 금액 0.
 * detail: 못 쓴 까닭을 나눠 알려 줄지 (횟수 제한이 제대로 걸린 요청일 때만 true로 부른다).
 *
 * 'PASS-' 코드는 전체 묶음(고민 4개 · 그해 신년운세 · 카드와 웹툰)을 연다. 기록은 kind 'all', 금액 0 — 매출·결제 이벤트·할인 코드 셈에 들지 않는다.
 * 이미 산 것이 있어도 나머지가 열리고, 전부 열려 있을 때만 코드를 아껴 둔다. 쓴 코드는 pay_coupons의 used_item = 'all'로 센다.
 */
export async function useCoupon(store: Store, body: { code?: unknown; coupon?: unknown; item?: unknown; target?: unknown; year?: unknown }, now: number, detail = true): Promise<ApiResult> {
  const own = typeof body.code === 'string' ? normalizeCode(body.code) : null;
  if (!own || !(await store.hasAccount(own))) return { ok: false, reason: 'unknown' };
  const coupon = typeof body.coupon === 'string' ? normalizeCoupon(body.coupon) : null;
  if (!coupon) return { ok: false, reason: 'coupon' };
  const target = typeof body.target === 'string' && /^[0-9a-z]{1,40}$/.test(body.target) ? shortTarget(body.target) : null;
  if (isPass(coupon)) return usePass(store, own, coupon, target, body.year, now, detail);
  const item = typeof body.item === 'string' && COUPON_ITEMS.has(body.item) ? (body.item as Purchase['item']) : null;
  if (!item || !target) return { ok: false, reason: 'bad' };
  const code = await resolve(store, own);
  // 이미 열린 리포트면 코드를 아껴 둔다
  const open = checkPurchase(await store.purchases(code), { kind: 'one', item, target, amount: PRICES.concern, at: 0 }, { year: 0, title: '' });
  if (open === 'owned') return { ok: false, reason: 'owned' };
  const hash = await couponHash(coupon);
  if (!(await store.takeCoupon(hash, now, { code, item }))) {
    // '이미 쓴 코드' · '기간이 지난 코드'는 그 코드가 있다는 뜻이라, 횟수 제한이 걸린 요청에만 알려 준다 (detail).
    // 횟수 제한이 돌지 않을 때(표가 아직 없거나 고장)는 모두 '없는 코드'로만 답한다 — 마구 넣어 보며 있는 코드를 가려내지 못하게.
    const why = detail ? await store.couponState?.(hash, now).catch(() => undefined) : undefined;
    return { ok: false, reason: why === 'used' ? 'coupon_used' : why === 'expired' ? 'coupon_expired' : 'coupon' };
  }
  try {
    await store.addPurchase(code, { kind: 'free', item, target, amount: 0, at: now });
  } catch (e) {
    await store.releaseCoupon(hash);
    throw e;
  }
  return { ok: true, code };
}

/** 못 쓴 까닭 — '이미 쓴 코드' · '기간이 지난 코드'는 횟수 제한이 걸린 요청에만 알려 준다 (useCoupon과 같은 규칙) */
async function couponWhy(store: Store, hash: string, now: number, detail: boolean): Promise<ApiResult> {
  const why = detail ? await store.couponState?.(hash, now).catch(() => undefined) : undefined;
  return { ok: false, reason: why === 'used' ? 'coupon_used' : why === 'expired' ? 'coupon_expired' : 'coupon' };
}

/** 전체 묶음 코드 — year: 화면이 보고 있는 신년운세의 해 (지금 파는 해만 받는다) */
async function usePass(store: Store, own: string, coupon: string, target: string | null, rawYear: unknown, now: number, detail: boolean): Promise<ApiResult> {
  const year = Number(rawYear);
  if (!target || !seasonYearsAt(now).includes(year)) return { ok: false, reason: 'bad' };
  const code = await resolve(store, own);
  const e = entOf(await store.purchases(code), target, { year, title: '' });
  // 고민 4개 · 그해 신년운세 · 카드가 모두 열려 있으면 코드를 아껴 둔다
  if (e.all && isOpen(e, 'year') && e.cards) return { ok: false, reason: 'owned' };
  const hash = await couponHash(coupon);
  if (!(await store.takeCoupon(hash, now, { code, item: 'all' }))) return couponWhy(store, hash, now, detail);
  try {
    await store.addPurchase(code, { kind: 'all', item: 'career', target, amount: 0, at: now, year });
  } catch (e) {
    await store.releaseCoupon(hash);
    throw e;
  }
  return { ok: true, code };
}

/** 이벤트 코드 하나의 값 — 3,900원짜리 고민 리포트 하나 */
const GIFT_VALUE = PRICES.concern;

/**
 * 다른 기기의 구매 코드로 합친다. 겹쳐 낸 돈(같은 것을 두 번 산 결제)은 그 결제를 부분 취소해 돌려준다.
 * reason: promo — 두 코드 모두 할인 코드로 산 결제가 있어 합치지 않는다 ('구매 코드 하나에 한 건'을 코드를 나눠 사서 합치는 것으로 넘지 못하게.
 *         아무것도 옮기거나 돌려주지 않는다) · busy — 잠시 뒤 다시
 */
export async function redeem(store: Store, gw: Gateway, body: { code?: unknown; target?: unknown }, now = Date.now()): Promise<ApiResult> {
  const own = typeof body.code === 'string' ? normalizeCode(body.code) : null;
  const want = typeof body.target === 'string' ? normalizeCode(body.target) : null;
  if (!want || !(await store.hasAccount(want))) return { ok: false, merged: 0 };
  const target = await resolve(store, want);
  const mine = own && (await store.hasAccount(own)) ? await resolve(store, own) : null;
  if (!mine || mine === target) return { ok: true, merged: 0, code: target };
  // 할인 코드는 구매 코드 하나에 한 건 — 합친 코드에 두 건이 되면 합치지 않는다 (돈을 더 받거나 돌려주지 않고 그대로 둔다)
  if (promoUsed(await store.purchases(mine)) && promoUsed(await store.purchases(target))) return { ok: false, merged: 0, reason: 'promo' };
  // 이 코드를 합치는 일을 먼저 맡는다 — 같은 코드를 동시에 여러 번 합쳐 같은 돈을 여러 번 돌려받지 못하게
  if (!(await store.claimAlias(mine, target))) return { ok: true, merged: 0, code: await resolve(store, mine) };
  // 그사이 상대 코드가 거꾸로 이 코드로 합쳐졌으면(서로를 가리키면) 물리고 다시 하게 한다
  if (await store.aliasOf(target)) {
    await store.dropAlias(mine);
    return { ok: false, merged: 0, reason: 'busy' };
  }
  const theirs = await store.purchases(target);
  // 이번에 실제로 옮긴 기록만 셈한다
  let moved: StoredPurchase[];
  try {
    moved = await store.movePurchases(mine, target);
  } catch (e) {
    // 옮기지 못했으면(그사이 양쪽에 할인 결제가 생겨 표의 규칙에 걸린 경우 등) 합치기를 물린다 — 기록이 예전 코드에 남은 채 코드만 바뀌지 않게
    console.error('redeem move failed', e instanceof Error ? e.message : e);
    await store.dropAlias(mine);
    return { ok: false, merged: 0, reason: 'busy' };
  }
  await store.moveGifts(mine, target).catch(() => undefined);
  let refund = 0;
  if (moved.length) {
    const joined = [...theirs, ...moved];
    const back = overpaid(joined);
    for (let i = 0; i < joined.length; i++) {
      let amt = back[i];
      const p = joined[i];
      if (!amt || !p.paymentId) continue;
      const done = p.refunded ?? 0;
      // 이 결제로 받은 이벤트 코드를 이미 썼으면 그 값(3,900원)만큼은 돌려주지 않는다 — 사고, 코드를 받아 쓰고, 합쳐서 전액 돌려받기를 되풀이하지 못하게.
      // 확인하지 못했으면 쓴 것으로 본다 (돌려주지 못한 돈은 기록을 보고 손으로 돌려준다)
      const spent = await store.giftUsed(p.paymentId).catch((e) => {
        console.error('redeem gift check failed', p.paymentId, e instanceof Error ? e.message : e);
        return true;
      });
      if (spent) amt = Math.max(0, Math.min(amt, p.amount - GIFT_VALUE - done));
      if (!amt) continue;
      try {
        await gw.cancel(p.paymentId, amt, '구매 코드를 합치며 겹쳐 낸 금액 환불');
      } catch (e) {
        // 합치기는 이미 맡았으니 되풀이하지 않는다 — 돌려주지 못한 돈은 기록을 보고 손으로 돌려준다
        console.error('redeem refund failed', p.paymentId, amt, e instanceof Error ? e.message : e);
        continue;
      }
      // 돌려준 돈은 '합계'로 적는다 — 포트원이 알려 준 취소 합계가 더 크면(콘솔에서 따로 돌려준 몫) 그 값으로.
      // 이 취소로 포트원이 보내는 웹훅(syncRefund)이 먼저 적어도 두 번 세지 않는다
      const pay = await gw.getPayment(p.paymentId).catch(() => null);
      const told = pay?.status === 'CANCELLED' ? p.amount : typeof pay?.cancelled === 'number' ? Math.min(Math.max(Math.floor(pay.cancelled), 0), p.amount) : 0;
      const total = Math.max(done + amt, told);
      await store.raiseRefund(p.paymentId, total);
      refund += amt;
      // 전액 돌려준 결제로 받은 이벤트 코드는 끝낸다 (샀다가 합쳐 돌려받기를 되풀이해 코드만 모으지 못하게)
      if (total >= p.amount) await store.voidGift(p.paymentId, now).catch(() => undefined);
    }
  }
  return { ok: true, merged: moved.length, code: target, ...(refund ? { refund } : {}) };
}
