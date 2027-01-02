/**
 * 결제 확인 서버의 규칙 (server/pay/core.ts) — 저장소와 포트원을 흉내 내서 검사한다.
 * 돈이 걸린 곳이라 '화면이 보낸 금액을 믿지 않는다', '겹친 결제는 돌려준다', '같은 결제를 두 번 기록하지 않는다'를 지킨다.
 */
import { describe, expect, it } from 'vitest';
import { PRICES, PROMO, promoPrice } from '../src/config/plans.ts';
import { entOf, isOpen, overpaid, shortTarget, type Purchase, type SeasonKey } from '../src/lib/entitlements.ts';
import {
  claimGift,
  cleanPurchase,
  confirm,
  couponHash,
  createAccount,
  listPurchases,
  normalizeCoupon,
  orderName,
  prepare,
  redeem,
  useCoupon,
  type Gateway,
  type Order,
  type PaymentInfo,
  type Store,
  type StoredPurchase,
} from '../server/pay/core.ts';

function memStore() {
  const accounts = new Set<string>();
  const alias = new Map<string, string>();
  const rows = new Map<string, StoredPurchase[]>();
  const orders = new Map<string, Order>();
  const coupons = new Map<string, { expires: number; used: boolean }>();
  const gifts: { code: string; pid?: string; to?: string; voided?: boolean; used?: boolean }[] = [];
  const store: Store = {
    async createAccount(code) {
      if (accounts.has(code)) return false;
      accounts.add(code);
      return true;
    },
    hasAccount: async (code) => accounts.has(code),
    aliasOf: async (code) => alias.get(code) ?? null,
    async claimAlias(from, to) {
      if (alias.has(from)) return false;
      alias.set(from, to);
      return true;
    },
    dropAlias: async (from) => void alias.delete(from),
    purchases: async (code) => [...(rows.get(code) ?? [])],
    addPurchase: async (code, p) => void rows.set(code, [...(rows.get(code) ?? []), p]),
    async movePurchases(from, to) {
      const moved = rows.get(from) ?? [];
      rows.set(to, [...(rows.get(to) ?? []), ...moved]);
      rows.delete(from);
      return moved;
    },
    moveGifts: async (from, to) => gifts.filter((g) => g.to === from).forEach((g) => (g.to = to)),
    voidGift: async (pid) => gifts.filter((g) => g.pid === pid).forEach((g) => (g.voided = true)),
    async raiseRefund(pid, total) {
      for (const [code, list] of rows)
        rows.set(
          code,
          list.map((p) => (p.paymentId === pid && (p.refunded ?? 0) < total ? { ...p, refunded: total } : p)),
        );
    },
    giftUsed: async (pid) => gifts.some((g) => g.pid === pid && !!g.used),
    saveOrder: async (o) => void orders.set(o.paymentId, { ...o }),
    getOrder: async (id) => (orders.has(id) ? { ...orders.get(id)! } : null),
    async claimOrder(id) {
      const o = orders.get(id);
      if (!o || o.status !== 'ready') return false;
      o.status = 'confirming';
      return true;
    },
    setOrderStatus: async (id, status) => void (orders.get(id)!.status = status),
    async takeCoupon(hash, now) {
      const c = coupons.get(hash);
      if (!c || c.used || c.expires <= now) return false;
      c.used = true;
      return true;
    },
    releaseCoupon: async (hash) => void (coupons.get(hash)!.used = false),
    async couponState(hash, now) {
      const c = coupons.get(hash);
      return !c ? 'none' : c.used ? 'used' : c.expires <= now ? 'expired' : 'ok';
    },
    async takeGift(pid, code) {
      const had = gifts.find((g) => g.pid === pid);
      if (had) return had.code;
      const g = gifts.find((x) => !x.pid);
      if (!g) return null;
      g.pid = pid;
      g.to = code;
      return g.code;
    },
    giftsOf: async (code) => gifts.filter((g) => g.to === code).map((g) => ({ code: g.code, used: false, paymentId: g.pid as string })),
    giftsLeft: async () => gifts.filter((g) => !g.pid).length,
  };
  return { store, rows, orders, coupons, gifts };
}

function fakeGateway() {
  const paid = new Map<string, PaymentInfo>();
  const cancels: { id: string; amount: number | null }[] = [];
  const approvals: { id: string; token: string; amount: number }[] = [];
  const gw: Gateway = {
    getPayment: async (id) => paid.get(id) ?? null,
    // 포트원처럼: 취소하면 그 결제의 상태와 취소 합계가 바뀐다 (다 취소되면 CANCELLED)
    async cancel(id, amount) {
      cancels.push({ id, amount });
      const p = paid.get(id);
      if (!p) return;
      const cancelled = Math.min(p.total, (p.cancelled ?? 0) + (amount ?? p.total));
      paid.set(id, { ...p, cancelled, status: cancelled >= p.total ? 'CANCELLED' : 'PARTIAL_CANCELLED' });
    },
    async approve(id, token, amount) {
      approvals.push({ id, token, amount });
      if (paid.get(id)?.status === 'READY') paid.set(id, { status: 'PAID', total: amount, currency: 'KRW' });
    },
  };
  return { gw, paid, cancels, approvals };
}

const NOW = Date.UTC(2026, 10, 5);
const Y27: SeasonKey = { year: 2027, title: '2027 신년운세' };
const S = 'abc123';
const one = (item: Purchase['item'], amount = PRICES.concern): Purchase => ({ kind: 'one', item, target: S, amount, at: 0, year: 2027 });
const allOf = (): Purchase => ({ kind: 'all', item: 'career', target: S, amount: PRICES.all, at: 0, year: 2027 });

async function newAccount(store: Store) {
  const r = await createAccount(store);
  expect(r.ok).toBe(true);
  return r.code as string;
}

/** 준비 → (포트원에서 결제됐다고 치고) → 확인 */
async function buy(store: Store, g: ReturnType<typeof fakeGateway>, code: string, p: Purchase, paidTotal = p.amount) {
  const prep = await prepare(store, { code, purchase: p, season: Y27 }, NOW);
  if (!prep.ok) return prep;
  g.paid.set(prep.paymentId as string, { status: 'PAID', total: paidTotal, currency: 'KRW' });
  return { ...(await confirm(store, g.gw, prep.paymentId, NOW)), paymentId: prep.paymentId as string };
}

describe('주문 준비 — 화면이 보낸 값을 그대로 믿지 않는다', () => {
  it('정해진 값이면 결제 번호와 금액·상품명을 준다', async () => {
    const { store } = memStore();
    const code = await newAccount(store);
    const r = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    expect(r).toMatchObject({ ok: true, amount: 3900, orderName: '명경사주 이직·진로 리포트' });
    expect(r.paymentId).toMatch(/^mg-/);
  });

  it('금액을 고쳐 보내면(1원) 주문을 만들지 않는다', async () => {
    const { store, orders } = memStore();
    const code = await newAccount(store);
    expect(await prepare(store, { code, purchase: one('career', 1), season: Y27 }, NOW)).toEqual({ ok: false, reason: 'price' });
    expect(orders.size).toBe(0);
  });

  it('없는 구매 코드, 이상한 상품, 지난 시즌은 받지 않는다', async () => {
    const { store } = memStore();
    const code = await newAccount(store);
    expect((await prepare(store, { code: 'MG-2222-2222', purchase: one('career'), season: Y27 }, NOW)).reason).toBe('unknown');
    expect(cleanPurchase({ kind: 'free', item: 'career', target: S, amount: 0 })).toBeNull();
    expect(cleanPurchase({ kind: 'one', item: 'hack', target: S, amount: 3900 })).toBeNull();
    expect(cleanPurchase({ kind: 'one', item: 'career', target: '<script>', amount: 3900 })).toBeNull();
    expect((await prepare(store, { code, purchase: { ...one('year', PRICES.year), year: 2020 }, season: { year: 2020, title: '' } }, NOW)).reason).toBe('bad');
  });

  it('상품명 — 카드 명세서에 나오는 이름', () => {
    expect(orderName(allOf(), Y27)).toBe('명경사주 전체 묶음');
    expect(orderName(one('year', PRICES.year), Y27)).toBe('명경사주 2027 신년운세 리포트');
    expect(orderName({ kind: 'partner', item: 'match', target: `${S}>p1`, amount: PRICES.partner, at: 0 }, Y27)).toBe('명경사주 궁합·재회 리포트');
  });
});

describe('결제 확인 — 포트원에 직접 물어본 뒤에만 기록한다', () => {
  it('결제되면 기록이 남고, 결제 번호는 손님에게 보이지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    expect(await buy(store, g, code, one('career'))).toMatchObject({ ok: true, code });
    const list = await listPurchases(store, code);
    expect(list.purchases).toHaveLength(1);
    expect((list.purchases as StoredPurchase[])[0].paymentId).toBeUndefined();
  });

  it('결제되지 않았으면 기록하지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const prep = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toEqual({ ok: false, reason: 'not_paid', status: 'none' });
    expect((await listPurchases(store, code)).purchases).toHaveLength(0);
  });

  it('포트원에서 다른 금액으로 결제됐으면 기록하지 않고 전액 취소한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buy(store, g, code, one('career'), 100);
    expect(r).toMatchObject({ ok: false, reason: 'mismatch' });
    expect(g.cancels).toEqual([{ id: r.paymentId, amount: null }]);
    expect((await listPurchases(store, code)).purchases).toHaveLength(0);
  });

  it('인증만 된 결제(READY)는 승인표로 주문 금액만큼 승인한 뒤 기록한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const prep = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'READY', total: 3900, currency: 'KRW' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: false, status: 'READY' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW, 'tok')).toMatchObject({ ok: true, code });
    expect(g.approvals).toEqual([{ id: prep.paymentId, token: 'tok', amount: 3900 }]);
  });

  it('이미 열린 것이면 승인 자체를 하지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const b = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    await buy(store, g, code, one('career'));
    g.paid.set(b.paymentId as string, { status: 'READY', total: 3900, currency: 'KRW' });
    expect(await confirm(store, g.gw, b.paymentId, NOW, 'tok')).toEqual({ ok: false, reason: 'owned' });
    expect(g.approvals).toEqual([]);
  });

  it('테스트 채널 결제는 기록하지 않고 취소한다 (켜 두면 기록)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const prep = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW', test: true });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toEqual({ ok: false, reason: 'test' });
    expect(g.cancels).toEqual([{ id: prep.paymentId, amount: null }]);
    expect((await listPurchases(store, code)).purchases).toHaveLength(0);
    const p2 = await prepare(store, { code, purchase: one('love'), season: Y27 }, NOW);
    g.paid.set(p2.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW', test: true });
    expect(await confirm(store, { ...g.gw, allowTest: true }, p2.paymentId, NOW)).toMatchObject({ ok: true });
  });

  it('웹훅이 먼저 기록하는 중이면 실패로 답하지 않고 기다렸다가 성공으로 답한다', async () => {
    const m = memStore();
    const g = fakeGateway();
    const code = await newAccount(m.store);
    const prep = await prepare(m.store, { code, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW' });
    m.orders.get(prep.paymentId as string)!.status = 'confirming'; // 웹훅이 잡은 상태
    setTimeout(() => (m.orders.get(prep.paymentId as string)!.status = 'paid'), 300);
    expect(await confirm(m.store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: true, code });
  });

  it('같은 결제를 화면과 웹훅이 두 번 확인해도 기록은 한 번', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buy(store, g, code, one('career'));
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true });
    expect((await listPurchases(store, code)).purchases).toHaveLength(1);
  });

  it('결제창을 연 사이 다른 기기에서 먼저 같은 것을 샀으면 나중 결제는 전액 취소한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    // 두 화면에서 같은 고민의 주문을 먼저 만들어 둔다
    const a = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    const b = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    for (const x of [a, b]) g.paid.set(x.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW' });
    expect((await confirm(store, g.gw, a.paymentId, NOW)).ok).toBe(true);
    expect(await confirm(store, g.gw, b.paymentId, NOW)).toEqual({ ok: false, reason: 'owned' });
    expect(g.cancels).toEqual([{ id: b.paymentId, amount: null }]);
    expect((await listPurchases(store, code)).purchases).toHaveLength(1);
  });

  it('하나를 산 뒤에는 묶음(19,900원) 주문을 만들지 않는다 — 출시 규칙(차액 결제 끔)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    await buy(store, g, code, one('career'));
    expect((await prepare(store, { code, purchase: allOf(), season: Y27 }, NOW)).reason).toBe('price');
  });
});

describe('구매 코드 합치기 — 겹쳐 낸 돈은 그 결제를 부분 취소해 돌려준다', () => {
  it('다른 기기에서 같은 고민을 또 샀으면 합칠 때 나중 결제를 돌려준다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    const second = await buy(store, g, b, one('career'));
    const r = await redeem(store, g.gw, { code: b, target: a });
    expect(r).toMatchObject({ ok: true, merged: 1, code: a, refund: 3900 });
    expect(g.cancels).toEqual([{ id: second.paymentId, amount: 3900 }]);
    // 합친 뒤에는 예전 코드로 들어와도 같은 기록이 보인다
    expect((await listPurchases(store, b)).code).toBe(a);
    expect((await listPurchases(store, a)).purchases).toHaveLength(2);
  });

  it('겹치지 않으면 돌려줄 돈 없이 합친다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    await buy(store, g, b, one('love'));
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: true, merged: 1, code: a });
    expect(g.cancels).toEqual([]);
  });

  it('없는 코드는 합치지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    expect(await redeem(store, g.gw, { code: a, target: 'MG-ZZZZ-ZZZZ' })).toEqual({ ok: false, merged: 0 });
  });

  it('같은 코드를 동시에 여러 번 합쳐도 돌려주는 돈은 한 번뿐이다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    const second = await buy(store, g, b, one('career'));
    const all = await Promise.all(Array.from({ length: 8 }, () => redeem(store, g.gw, { code: b, target: a })));
    expect(all.filter((r) => r.refund)).toHaveLength(1);
    expect(g.cancels).toEqual([{ id: second.paymentId, amount: 3900 }]);
    expect((await listPurchases(store, a)).purchases).toHaveLength(2);
  });

  it('두 코드를 서로에게 동시에 합쳐도 서로를 가리키게 되지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    await buy(store, g, b, one('love'));
    const both = await Promise.all([redeem(store, g.gw, { code: b, target: a }), redeem(store, g.gw, { code: a, target: b })]);
    // 한쪽만 합쳐지거나, 둘 다 물리고 다시 해 달라고 답한다 — 서로를 가리키지 않는다
    expect(both.filter((r) => Number(r.merged) > 0).length).toBeLessThanOrEqual(1);
    const [ra, rb] = [(await listPurchases(store, a)).code, (await listPurchases(store, b)).code];
    expect(ra === rb || (ra === a && rb === b)).toBe(true);
    // 다시 합치면 한 코드에 기록이 모두 모인다
    await redeem(store, g.gw, { code: b, target: a });
    const la = await listPurchases(store, a);
    expect(la.code).toBe((await listPurchases(store, b)).code);
    expect(la.purchases).toHaveLength(2);
  });

  it('돌려준 돈은 동시에 기록해도 빠지지 않는다 (같은 묶음에 두 코드를 함께 합칠 때)', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    const c = await newAccount(store);
    await buy(store, g, b, one('career'));
    await buy(store, g, c, one('career'));
    await buy(store, g, a, allOf());
    await Promise.all([redeem(store, g.gw, { code: b, target: a }), redeem(store, g.gw, { code: c, target: a })]);
    const cancelled = g.cancels.reduce((n, x) => n + (x.amount ?? 0), 0);
    const recorded = (rows.get(a) ?? []).reduce((n, p) => n + (p.refunded ?? 0), 0);
    expect(recorded).toBe(cancelled);
  });

  it('전액 돌려준 결제로 받은 이벤트 코드는 끝나고, 받은 코드는 합친 코드로 따라온다', async () => {
    const { store, gifts } = memStore();
    gifts.push({ code: 'FREE-AAAA-AAAA' }, { code: 'FREE-BBBB-BBBB' });
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    await buy(store, g, b, one('career'));
    expect(await claimGift(store, { code: b })).toMatchObject({ ok: true, gift: 'FREE-AAAA-AAAA' });
    await redeem(store, g.gw, { code: b, target: a });
    expect(gifts[0]).toMatchObject({ to: a, voided: true });
  });

  it('합친 코드를 따라가는 단계에는 끝이 있다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const codes = [];
    for (let i = 0; i < 30; i++) codes.push(await newAccount(store));
    for (let i = 0; i < 29; i++) await redeem(store, g.gw, { code: codes[i], target: codes[i + 1] });
    let asks = 0;
    const aliasOf = store.aliasOf;
    store.aliasOf = (c) => (asks++, aliasOf(c));
    await listPurchases(store, codes[0]);
    expect(asks).toBeLessThanOrEqual(10);
  });
});

describe('결제 확인 — 중간에 멈추거나 늦게 와도 돈과 기록이 어긋나지 않는다', () => {
  it('예전 화면이 긴 구분값을 보내도 서버에는 짧은 값으로 남는다 (궁합 상대 값도)', async () => {
    const { store, orders } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const pair: Purchase = { kind: 'partner', item: 'match', target: '1okfftu>12gbdwj', amount: PRICES.partner, at: 0 };
    const prep = await prepare(store, { code: a, purchase: pair, season: Y27 }, NOW);
    expect(prep.ok).toBe(true);
    expect(orders.get(prep.paymentId as string)?.purchase.target).toMatch(/^k[0-9a-f]{2}>k[0-9a-f]{2}$/);
    // 고치기 전에 만든 주문(긴 값)도 기록할 때 짧게
    orders.get(prep.paymentId as string)!.purchase.target = '1okfftu>12gbdwj';
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: PRICES.partner, currency: 'KRW' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: true });
    expect(((await listPurchases(store, a)).purchases as Purchase[])[0].target).toBe(shortTarget('1okfftu>12gbdwj'));
  });

  it('결제창을 연 사이 코드를 합쳤으면 지금 코드에 기록한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    const prep = await prepare(store, { code: a, purchase: one('career'), season: Y27 }, NOW);
    await redeem(store, g.gw, { code: a, target: b });
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: true, code: b });
    expect((await listPurchases(store, a)).purchases).toHaveLength(1);
  });

  it('자동 취소가 실패하면 주문을 되돌려 다시 확인할 수 있게 한다', async () => {
    const { store, orders } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    await buy(store, g, a, one('career'));
    const prep = await prepare(store, { code: a, purchase: one('love'), season: Y27 }, NOW);
    await buy(store, g, a, one('love'));
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW' });
    const cancel = g.gw.cancel;
    g.gw.cancel = async () => {
      throw new Error('cancel 500');
    };
    await expect(confirm(store, g.gw, prep.paymentId, NOW)).rejects.toThrow();
    expect(orders.get(prep.paymentId as string)?.status).toBe('ready');
    g.gw.cancel = cancel;
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    expect(g.cancels.at(-1)).toEqual({ id: prep.paymentId, amount: null });
  });

  it('기록은 했는데 상태만 못 바꿨으면 다시 확인할 때 돌려주지 않고 마무리한다', async () => {
    const { store, orders } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const prep = await prepare(store, { code: a, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW' });
    const set = store.setOrderStatus;
    store.setOrderStatus = async (id, status) => {
      if (status === 'paid') throw new Error('db 503');
      return set(id, status);
    };
    await expect(confirm(store, g.gw, prep.paymentId, NOW)).rejects.toThrow();
    store.setOrderStatus = set;
    expect(orders.get(prep.paymentId as string)?.status).toBe('ready');
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toMatchObject({ ok: true, code: a });
    expect(g.cancels).toEqual([]);
    expect((await listPurchases(store, a)).purchases).toHaveLength(1);
  });

  it('주문을 만든 지 오래 지나 결제된 것은 기록하지 않고 돌려준다 (지난 할인값으로 사지 못하게)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const prep = await prepare(store, { code: a, purchase: one('career'), season: Y27 }, NOW);
    const late = NOW + 4 * 3600_000;
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW', paidAt: late });
    expect(await confirm(store, g.gw, prep.paymentId, late)).toMatchObject({ ok: false, reason: 'expired' });
    expect(g.cancels).toEqual([{ id: prep.paymentId, amount: null }]);
  });

  it('제때 결제됐으면 확인이 늦게 와도(웹훅 다시 보내기) 기록한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const prep = await prepare(store, { code: a, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 3900, currency: 'KRW', paidAt: NOW + 60_000 });
    expect(await confirm(store, g.gw, prep.paymentId, NOW + 24 * 3600_000)).toMatchObject({ ok: true });
  });
});

describe('전체 묶음 코드(PASS-) — 한 번 쓰면 끝, 고민 4개 · 그해 신년운세 · 카드가 열린다', () => {
  const EXP = Date.UTC(2027, 1, 28, 15, 0); // 2/28 24:00 KST
  const cards = (): Purchase => ({ kind: 'cards', item: 'cards', target: S, amount: PRICES.cards, at: 0 });
  async function setup() {
    const m = memStore();
    const code = await newAccount(m.store);
    m.coupons.set(await couponHash('PASS-AB2C-3DEF'), { expires: EXP, used: false });
    return { ...m, code };
  }

  it('쓰면 0원짜리 묶음 기록이 남고, 묶음 · 고민 하나 · 신년운세 · 카드가 모두 이미 열린 것으로 보인다', async () => {
    const { store, code } = await setup();
    expect(normalizeCoupon('pass ab2c-3def')).toBe('PASS-AB2C-3DEF');
    expect(await useCoupon(store, { code, coupon: 'pass-ab2c-3def', target: S, year: 2027 }, NOW)).toEqual({ ok: true, code });
    expect((await listPurchases(store, code)).purchases).toEqual([{ kind: 'all', item: 'career', target: shortTarget(S), amount: 0, at: NOW, year: 2027 }]);
    for (const p of [allOf(), one('love'), one('year', PRICES.year), cards()]) expect(await prepare(store, { code, purchase: p, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    // 같은 코드는 다른 계정도 다시 못 쓴다
    const other = await newAccount(store);
    expect(await useCoupon(store, { code: other, coupon: 'PASS-AB2C-3DEF', target: 'zzz', year: 2027 }, NOW)).toEqual({ ok: false, reason: 'coupon_used' });
  });

  it('이미 하나를 산 사람이 넣어도 나머지가 열리고, 전부 열려 있으면 코드를 쓰지 않는다', async () => {
    const { store, code, coupons } = await setup();
    const g = fakeGateway();
    await buy(store, g, code, one('career'));
    expect(await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEF', target: S, year: 2027 }, NOW)).toEqual({ ok: true, code });
    expect(await prepare(store, { code, purchase: one('money'), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    // 전부 열린 계정에 두 번째 코드를 넣으면 아껴 둔다
    coupons.set(await couponHash('PASS-ZZZZ-ZZZZ'), { expires: EXP, used: false });
    expect(await useCoupon(store, { code, coupon: 'PASS-ZZZZ-ZZZZ', target: S, year: 2027 }, NOW)).toEqual({ ok: false, reason: 'owned' });
    expect(coupons.get(await couponHash('PASS-ZZZZ-ZZZZ'))!.used).toBe(false);
  });

  it('기간이 지났거나, 없는 코드거나, 파는 해가 아니면 열지 않는다', async () => {
    const { store, code } = await setup();
    expect(await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEF', target: S, year: 2027 }, EXP + 1)).toMatchObject({ ok: false });
    expect(await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEG', target: S, year: 2027 }, NOW)).toEqual({ ok: false, reason: 'coupon' });
    expect(await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEF', target: S, year: 2031 }, NOW)).toEqual({ ok: false, reason: 'bad' });
    expect(await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEF', target: S }, NOW)).toEqual({ ok: false, reason: 'bad' });
    expect((await listPurchases(store, code)).purchases).toEqual([]);
  });

  it('고민 하나짜리 코드(FREE-)를 PASS-로 바꿔 넣어도 묶음이 열리지 않는다', async () => {
    const { store, code, coupons } = await setup();
    coupons.set(await couponHash('FREE-QQQQ-QQQQ'), { expires: EXP, used: false });
    expect(await useCoupon(store, { code, coupon: 'PASS-QQQQ-QQQQ', target: S, year: 2027 }, NOW)).toEqual({ ok: false, reason: 'coupon' });
  });

  it('코드로 연 사람은 결제 이벤트 선물을 받지 못하고, 할인 코드를 쓴 것으로도 세지 않는다', async () => {
    const m = await setup();
    m.gifts.push({ code: 'FREE-AAAA-BBBB' });
    await useCoupon(m.store, { code: m.code, coupon: 'PASS-AB2C-3DEF', target: S, year: 2027 }, NOW);
    expect(await claimGift(m.store, { code: m.code })).toEqual({ ok: false, reason: 'nopay' });
    const list = (await listPurchases(m.store, m.code)).purchases as StoredPurchase[];
    expect(list.some((p) => p.promo)).toBe(false);
    expect(list.reduce((n, p) => n + p.amount, 0)).toBe(0);
  });

  it('코드를 합칠 때 돈 낸 결제를 겹친 결제로 보고 돌려주지 않는다 (먼저 산 것이 있고 나중에 코드를 넣은 경우)', async () => {
    const { store, code } = await setup();
    const g = fakeGateway();
    await buy(store, g, code, one('career'));
    await useCoupon(store, { code, coupon: 'PASS-AB2C-3DEF', target: S, year: 2027 }, NOW + 1000);
    const list = (await listPurchases(store, code)).purchases as StoredPurchase[];
    expect(overpaid(list)).toEqual([0, 0]);
  });
});

describe('무료 코드 — 한 번 쓰면 끝, 3,900원짜리 고민 리포트 하나만', () => {
  const EXP = Date.UTC(2026, 11, 31, 15, 0); // 12/31 24:00 KST
  async function setup() {
    const m = memStore();
    const code = await newAccount(m.store);
    m.coupons.set(await couponHash('FREE-AB2C-3DEF'), { expires: EXP, used: false });
    return { ...m, code };
  }

  it('코드 모양을 정리한다 (소문자·띄어쓰기·하이픈 상관없이)', () => {
    expect(normalizeCoupon('free ab2c-3def')).toBe('FREE-AB2C-3DEF');
    expect(normalizeCoupon('FREE-AB2C-3DE')).toBeNull();
    expect(normalizeCoupon('MG-AB2C-3DEF')).toBeNull();
  });

  it('쓰면 그 고민이 열리고, 같은 코드는 다시 못 쓴다', async () => {
    const { store, code } = await setup();
    expect(await useCoupon(store, { code, coupon: 'free-ab2c-3def', item: 'career', target: S }, NOW)).toEqual({ ok: true, code });
    const list = (await listPurchases(store, code)).purchases as StoredPurchase[];
    // 서버에는 짧은 구분값(256칸)으로 남는다
    expect(list).toEqual([{ kind: 'free', item: 'career', target: shortTarget(S), amount: 0, at: NOW }]);
    // 다른 계정이 같은 코드를 넣어도 안 된다
    const other = await newAccount(store);
    expect(await useCoupon(store, { code: other, coupon: 'FREE-AB2C-3DEF', item: 'love', target: 'zzz' }, NOW)).toEqual({ ok: false, reason: 'coupon_used' });
  });

  it('이미 열린 고민이면 코드를 쓰지 않는다', async () => {
    const { store, code, coupons } = await setup();
    const g = fakeGateway();
    await buy(store, g, code, one('career'));
    expect(await useCoupon(store, { code, coupon: 'FREE-AB2C-3DEF', item: 'career', target: S }, NOW)).toEqual({ ok: false, reason: 'owned' });
    expect([...coupons.values()][0].used).toBe(false);
  });

  it('신년운세·궁합(3,900원이 아닌 것)은 열 수 없고, 기간이 지나면 못 쓴다', async () => {
    const { store, code } = await setup();
    expect((await useCoupon(store, { code, coupon: 'FREE-AB2C-3DEF', item: 'year', target: S }, NOW)).reason).toBe('bad');
    expect((await useCoupon(store, { code, coupon: 'FREE-AB2C-3DEF', item: 'match', target: S }, NOW)).reason).toBe('bad');
    expect((await useCoupon(store, { code, coupon: 'FREE-AB2C-3DEF', item: 'love', target: S }, EXP + 1)).reason).toBe('coupon_expired');
    expect((await useCoupon(store, { code, coupon: 'FREE-ZZZZ-ZZZZ', item: 'love', target: S }, NOW)).reason).toBe('coupon');
  });

  it('무료로 연 고민은 다시 결제하지 않는다 (산 것으로 본다)', async () => {
    const { store, code } = await setup();
    await useCoupon(store, { code, coupon: 'FREE-AB2C-3DEF', item: 'money', target: S }, NOW);
    expect((await prepare(store, { code, purchase: one('money'), season: Y27 }, NOW)).reason).toBe('owned');
  });
});

describe('결제 이벤트 — 결제하고 후기를 남기면 무료 코드 하나 (결제 한 건에 하나, 준비한 코드가 떨어지면 끝)', () => {
  it('결제만으로는 주지 않고, 후기 뒤에 받으면 결제 한 건에 하나', async () => {
    const m = memStore();
    m.gifts.push({ code: 'FREE-AAAA-BBBB' }, { code: 'FREE-CCCC-DDDD' });
    const g = fakeGateway();
    const code = await newAccount(m.store);
    const r = await buy(m.store, g, code, one('career'));
    expect(r).not.toHaveProperty('gift');
    expect(await claimGift(m.store, { code })).toEqual({ ok: true, gift: 'FREE-AAAA-BBBB' });
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'done' });
    expect((await listPurchases(m.store, code)).gifts).toEqual([{ code: 'FREE-AAAA-BBBB', used: false }]);
    // 한 번 더 결제하면 하나 더
    await buy(m.store, g, code, one('love'));
    expect(await claimGift(m.store, { code })).toEqual({ ok: true, gift: 'FREE-CCCC-DDDD' });
  });

  it('유료 결제가 없으면(무료 코드로만 열었어도) 주지 않는다', async () => {
    const m = memStore();
    m.gifts.push({ code: 'FREE-AAAA-BBBB' });
    const code = await newAccount(m.store);
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'nopay' });
    m.coupons.set(await couponHash('FREE-AB2C-3DEF'), { expires: Date.UTC(2027, 0, 1), used: false });
    await useCoupon(m.store, { code, coupon: 'FREE-AB2C-3DEF', item: 'career', target: S }, NOW);
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'nopay' });
  });

  it('전체 묶음을 사면 결제하자마자 선물 코드 (같은 결제를 다시 확인해도 같은 코드, 후기로 또 받지는 않음)', async () => {
    const m = memStore();
    m.gifts.push({ code: 'FREE-AAAA-BBBB' }, { code: 'FREE-CCCC-DDDD' });
    const g = fakeGateway();
    const code = await newAccount(m.store);
    const r = await buy(m.store, g, code, allOf());
    expect(r).toMatchObject({ ok: true, gift: 'FREE-AAAA-BBBB' });
    expect(await confirm(m.store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true, gift: 'FREE-AAAA-BBBB' });
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'done' });
  });

  it('준비한 코드가 떨어지면 끝', async () => {
    const m = memStore();
    const g = fakeGateway();
    const code = await newAccount(m.store);
    await buy(m.store, g, code, one('money'));
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'soldout' });
  });
});

describe('할인 코드(MG50) — 전체 묶음만 반값, 구매 코드 하나에 결제 한 건, 2027년 1월 31일까지', () => {
  const half = (p: Purchase): Purchase => ({ ...p, amount: promoPrice(p.amount), promo: 'MG50' });
  const cards = (): Purchase => ({ kind: 'cards', item: 'cards', target: S, amount: PRICES.cards, at: 0 });
  const partner = (): Purchase => ({ kind: 'partner', item: 'match', target: `${S}>pk1`, amount: PRICES.partner, at: 0 });

  it('전체 묶음은 정가의 반값(9,950원)으로 주문이 만들어진다', async () => {
    const { store } = memStore();
    const code = await newAccount(store);
    expect(await prepare(store, { code, purchase: half(allOf()), season: Y27 }, NOW)).toMatchObject({ ok: true, amount: 9950 });
  });

  it('카드·고민 하나·신년운세·궁합은 할인 코드로 반값에 살 수 없고, 정가로는 살 수 있다', async () => {
    for (const p of [one('career'), one('year', PRICES.year), partner(), cards()]) {
      const { store } = memStore();
      const code = await newAccount(store);
      expect(await prepare(store, { code, purchase: half(p), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
      // 정가에 코드만 붙여 보내도 안 된다 (할인 코드 한 번을 쓴 것으로 남지 않게)
      expect(await prepare(store, { code, purchase: { ...p, promo: 'MG50' }, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
      expect(await prepare(store, { code, purchase: p, season: Y27 }, NOW)).toMatchObject({ ok: true, amount: p.amount });
    }
  });

  it('반값이 아닌 값·모르는 코드는 받지 않는다', async () => {
    const { store } = memStore();
    const code = await newAccount(store);
    expect(await prepare(store, { code, purchase: { ...allOf(), amount: 1950, promo: 'MG50' }, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
    expect(await prepare(store, { code, purchase: { ...allOf(), amount: 1, promo: 'MG50' }, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
    expect(await prepare(store, { code, purchase: { ...allOf(), amount: 9950, promo: 'MG99' }, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'bad' });
    // 코드 없이 반값만 보내면 정가와 달라서 안 된다
    expect(await prepare(store, { code, purchase: { ...allOf(), amount: 9950 }, season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
  });

  it('이미 하나를 산 사람은 묶음을 살 수 없어서 할인 코드도 쓸 수 없다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    expect(await buy(store, g, code, one('career'))).toMatchObject({ ok: true });
    expect(await prepare(store, { code, purchase: half(allOf()), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
  });

  it('결제되면 낸 돈(반값)과 코드가 기록되고, 같은 구매 코드로는 다시 할인받지 못한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    expect(await buy(store, g, code, half(allOf()))).toMatchObject({ ok: true });
    expect((await listPurchases(store, code)).purchases).toMatchObject([{ kind: 'all', amount: 9950, promo: 'MG50' }]);
    // 다른 사람 사주의 묶음을 같은 구매 코드로 또 반값에 살 수는 없다
    const other: Purchase = { ...allOf(), target: 'other9' };
    expect(await prepare(store, { code, purchase: half(other), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'price' });
    // 정가로는 계속 살 수 있다
    expect(await prepare(store, { code, purchase: other, season: Y27 }, NOW)).toMatchObject({ ok: true, amount: PRICES.all });
  });

  it('기간이 지나면 주문을 만들지 않는다 (기간 안에 만든 주문은 끝까지 확인한다)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    expect(await prepare(store, { code, purchase: half(allOf()), season: Y27 }, PROMO.until)).toMatchObject({ ok: false, reason: 'price' });
    const last = PROMO.until - 1000;
    const prep = await prepare(store, { code, purchase: half(allOf()), season: Y27 }, last);
    expect(prep.ok).toBe(true);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: 9950, currency: 'KRW' });
    expect(await confirm(store, g.gw, prep.paymentId, PROMO.until + 60_000)).toMatchObject({ ok: true });
  });

  it('이미 열린 것은 할인 코드로도 다시 사지 않고, 포트원에서 정가로 결제됐으면 취소한다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    await buy(store, g, code, allOf());
    expect(await prepare(store, { code, purchase: half(allOf()), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    const code2 = await newAccount(store);
    const r = await buy(store, g, code2, half(allOf()), PRICES.all);
    expect(r).toMatchObject({ ok: false, reason: 'mismatch' });
    expect(g.cancels).toHaveLength(1);
  });

  it('할인 코드로 산 결제는 결제 이벤트에 들지 않는다 (묶음 선물·후기 선물 모두)', async () => {
    const m = memStore();
    m.gifts.push({ code: 'FREE-AAAA-BBBB' });
    const g = fakeGateway();
    const code = await newAccount(m.store);
    expect(await buy(m.store, g, code, half(allOf()))).not.toHaveProperty('gift');
    expect(await claimGift(m.store, { code })).toEqual({ ok: false, reason: 'nopay' });
  });

  it('할인 코드로 묶음을 사면 카드도 함께 열린다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    await buy(store, g, code, half(allOf()));
    expect(await prepare(store, { code, purchase: cards(), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
  });
});

/** 시각을 정해 사기 (산 순서가 중요한 장면용) */
async function buyAt(store: Store, g: ReturnType<typeof fakeGateway>, code: string, p: Purchase, now: number, season: SeasonKey = Y27) {
  const prep = await prepare(store, { code, purchase: p, season }, now);
  expect(prep.ok).toBe(true);
  g.paid.set(prep.paymentId as string, { status: 'PAID', total: p.amount, currency: 'KRW' });
  return { ...(await confirm(store, g.gw, prep.paymentId, now)), paymentId: prep.paymentId as string };
}

describe('환불 — 포트원에서 취소한 결제는 리포트를 닫는다 (늘 포트원에 다시 묻는다)', () => {
  const cards = (): Purchase => ({ kind: 'cards', item: 'cards', target: S, amount: PRICES.cards, at: 0 });

  it('전액 취소된 결제는 전액 환불로 적히고, 그 리포트와 함께 열렸던 카드도 닫힌다', async () => {
    const { store, orders } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buyAt(store, g, code, one('career'), NOW);
    // 산 동안에는 이미 열린 것 — 고민도, 함께 열린 카드도 다시 팔지 않는다
    expect(await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    expect(await prepare(store, { code, purchase: cards(), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
    // 운영자가 포트원 콘솔에서 환불 → 웹훅이 와서 다시 확인한다
    g.paid.set(r.paymentId, { status: 'CANCELLED', total: 3900, currency: 'KRW', cancelled: 3900 });
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toEqual({ ok: false, reason: 'cancelled' });
    expect(orders.get(r.paymentId)?.status).toBe('cancelled');
    const list = (await listPurchases(store, code)).purchases as Purchase[];
    expect(list).toMatchObject([{ item: 'career', amount: 3900, refunded: 3900 }]);
    const e = entOf(list, S, Y27);
    expect(isOpen(e, 'career')).toBe(false);
    expect(e.cards).toBe(false);
    // 서버도 더는 산 것으로 보지 않는다 — 다시 살 수 있다
    expect(await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW)).toMatchObject({ ok: true });
    expect(await prepare(store, { code, purchase: cards(), season: Y27 }, NOW)).toMatchObject({ ok: true });
  });

  it('여러 번 확인해도 결과가 같다 (웹훅 다시 보내기)', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buyAt(store, g, code, one('career'), NOW);
    g.paid.set(r.paymentId, { status: 'CANCELLED', total: 3900, currency: 'KRW' });
    for (let i = 0; i < 3; i++) expect(await confirm(store, g.gw, r.paymentId, NOW)).toEqual({ ok: false, reason: 'cancelled' });
    expect(rows.get(code)).toMatchObject([{ refunded: 3900 }]);
    expect(rows.get(code)).toHaveLength(1);
  });

  it('포트원이 여전히 결제됨이라고 하거나 답하지 않으면 닫지 않는다 (웹훅 내용만으로는 닫히지 않는다)', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buyAt(store, g, code, one('career'), NOW);
    // 누가 '취소됐다'는 웹훅을 지어 보내도 서버는 결제 번호만 받아 포트원에 묻는다 — 포트원은 결제됨
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true, code });
    // 포트원이 오류로 답할 때 · 아예 답이 없을 때
    g.paid.set(r.paymentId, { status: 'HTTP_500', total: -1, currency: '' });
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true, code });
    g.gw.getPayment = async () => {
      throw new Error('network');
    };
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true, code });
    expect(rows.get(code)?.[0].refunded).toBeUndefined();
    expect(await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW)).toMatchObject({ ok: false, reason: 'owned' });
  });

  it('일부 취소는 취소된 합계만 적고 리포트는 열어 둔다 (다시 확인해도 더해지지 않는다)', async () => {
    const { store, rows, orders } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buyAt(store, g, code, one('year', PRICES.year), NOW);
    g.paid.set(r.paymentId, { status: 'PARTIAL_CANCELLED', total: 6900, currency: 'KRW', cancelled: 3000 });
    for (let i = 0; i < 2; i++) expect(await confirm(store, g.gw, r.paymentId, NOW)).toMatchObject({ ok: true, code });
    expect(rows.get(code)).toMatchObject([{ refunded: 3000 }]);
    expect(orders.get(r.paymentId)?.status).toBe('paid');
    expect(isOpen(entOf(rows.get(code) ?? [], S, Y27), 'year')).toBe(true);
    // 나머지도 취소되면 그때 닫힌다
    g.paid.set(r.paymentId, { status: 'PARTIAL_CANCELLED', total: 6900, currency: 'KRW', cancelled: 6900 });
    expect(await confirm(store, g.gw, r.paymentId, NOW)).toEqual({ ok: false, reason: 'cancelled' });
    expect(isOpen(entOf(rows.get(code) ?? [], S, Y27), 'year')).toBe(false);
  });

  it('합치며 우리가 돌려준 몫은 그 취소의 웹훅이 와도 두 번 세지 않는다', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    const Y26: SeasonKey = { year: 2026, title: '올해 운세' };
    await buyAt(store, g, a, { ...allOf(), year: 2026 }, NOW, Y26);
    // 다른 기기에서 다음 시즌 묶음을 모르고 샀다 → 합치면 그해 신년운세 값만 남기고 돌려준다
    const second = await buyAt(store, g, b, allOf(), NOW + 1000);
    const back = PRICES.all - PRICES.year;
    expect(await redeem(store, g.gw, { code: b, target: a })).toMatchObject({ ok: true, merged: 1, refund: back });
    expect(g.paid.get(second.paymentId)).toMatchObject({ status: 'PARTIAL_CANCELLED', cancelled: back });
    // 포트원이 그 부분 취소를 웹훅으로 알려 온다
    for (let i = 0; i < 2; i++) expect(await confirm(store, g.gw, second.paymentId, NOW + 2000)).toMatchObject({ ok: true, code: a });
    expect(rows.get(a)?.find((p) => p.paymentId === second.paymentId)?.refunded).toBe(back);
    expect(g.cancels).toHaveLength(1);
  });

  it('전액 취소된 결제로 받은 이벤트 코드는 (안 썼으면) 끝난다', async () => {
    const { store, gifts } = memStore();
    gifts.push({ code: 'FREE-AAAA-AAAA' });
    const g = fakeGateway();
    const code = await newAccount(store);
    const r = await buyAt(store, g, code, one('career'), NOW);
    await claimGift(store, { code });
    g.paid.set(r.paymentId, { status: 'CANCELLED', total: 3900, currency: 'KRW' });
    await confirm(store, g.gw, r.paymentId, NOW);
    expect(gifts[0].voided).toBe(true);
    // 환불한 결제로는 이벤트 코드를 또 받지 못한다
    expect(await claimGift(store, { code })).toEqual({ ok: false, reason: 'nopay' });
  });
});

describe('결제 이벤트 코드 돌려받기 막기 — 사고, 코드를 받아 쓰고, 합쳐서 돌려받기', () => {
  it('받은 코드를 이미 썼으면 그 결제는 코드 값(3,900원)만큼 돌려주지 않는다', async () => {
    const { store, gifts, rows } = memStore();
    gifts.push({ code: 'FREE-AAAA-AAAA' }, { code: 'FREE-BBBB-BBBB' });
    const g = fakeGateway();
    const a = await newAccount(store);
    await buyAt(store, g, a, one('career'), NOW);
    // 되풀이: 새 코드로 같은 것을 사고 → 이벤트 코드를 받아 (친구에게 주거나 다른 사주에) 쓰고 → 합쳐서 돌려받는다
    for (let i = 0; i < 2; i++) {
      const b = await newAccount(store);
      await buyAt(store, g, b, one('career'), NOW + 1000 * (i + 1));
      expect(await claimGift(store, { code: b })).toMatchObject({ ok: true });
      gifts[i].used = true;
      expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: true, merged: 1, code: a });
    }
    // 돌려준 돈이 없다 — 3,900원을 내고 3,900원짜리 코드를 쓴 셈이라 남는 것이 없다
    expect(g.cancels).toEqual([]);
    expect((rows.get(a) ?? []).every((p) => !p.refunded)).toBe(true);
  });

  it('값이 더 큰 결제(신년운세 6,900원)는 코드 값을 뺀 만큼만 돌려준다', async () => {
    const { store, gifts, rows } = memStore();
    gifts.push({ code: 'FREE-AAAA-AAAA' });
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buyAt(store, g, a, one('year', PRICES.year), NOW);
    const second = await buyAt(store, g, b, one('year', PRICES.year), NOW + 1000);
    await claimGift(store, { code: b });
    gifts[0].used = true;
    expect(await redeem(store, g.gw, { code: b, target: a })).toMatchObject({ ok: true, refund: PRICES.year - PRICES.concern });
    expect(g.cancels).toEqual([{ id: second.paymentId, amount: 3000 }]);
    expect(rows.get(a)?.find((p) => p.paymentId === second.paymentId)?.refunded).toBe(3000);
  });

  it('코드를 썼는지 확인하지 못하면 돌려주지 않고 남겨 둔다 (손으로 확인)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buyAt(store, g, a, one('career'), NOW);
    await buyAt(store, g, b, one('career'), NOW + 1000);
    store.giftUsed = async () => {
      throw new Error('db 500');
    };
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: true, merged: 1, code: a });
    expect(g.cancels).toEqual([]);
  });
});

describe('구매 코드 합치기 — 같은 것을 두 번 산 것만 돌려준다 (정해진 값으로 하나씩 파는 규칙)', () => {
  it('하나씩 다 사서 묶음 가격을 넘겨도 돌려주지 않는다 (한 계정에서 그렇게 사도 돌려주지 않으므로)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buyAt(store, g, a, one('career'), NOW);
    await buyAt(store, g, a, one('love'), NOW + 1);
    await buyAt(store, g, b, one('money'), NOW + 2);
    await buyAt(store, g, b, one('exam'), NOW + 3);
    await buyAt(store, g, b, one('year', PRICES.year), NOW + 4);
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: true, merged: 3, code: a });
    expect(g.cancels).toEqual([]);
  });

  it('하나씩 산 뒤 다른 기기에서 묶음을 샀으면 하나씩 산 결제를 돌려준다 (묶음은 정가 그대로)', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    const first = await buyAt(store, g, a, one('career'), NOW);
    await buyAt(store, g, b, allOf(), NOW + 1000);
    expect(await redeem(store, g.gw, { code: b, target: a })).toMatchObject({ ok: true, merged: 1, refund: 3900 });
    expect(g.cancels).toEqual([{ id: first.paymentId, amount: 3900 }]);
    // 돌려준 결제는 닫혀도 묶음이 그 고민을 열어 둔다
    const e = entOf((await listPurchases(store, a)).purchases as Purchase[], S, Y27);
    expect(isOpen(e, 'career')).toBe(true);
  });

  it('할인 코드로 산 결제가 두 코드에 하나씩 있으면 합치지 않는다 (아무것도 옮기거나 돌려주지 않는다)', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    const promo = (target: string): Purchase => ({ ...allOf(), target, amount: promoPrice(PRICES.all), promo: PROMO.code });
    await buy(store, g, a, promo('sa1'));
    await buy(store, g, b, promo('sb2'));
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: false, merged: 0, reason: 'promo' });
    expect(rows.get(a)).toHaveLength(1);
    expect(rows.get(b)).toHaveLength(1);
    expect((await listPurchases(store, b)).code).toBe(b);
    expect(g.cancels).toEqual([]);
    // 한쪽에만 할인 결제가 있으면 그대로 합친다
    const c = await newAccount(store);
    await buy(store, g, c, one('money'));
    expect(await redeem(store, g.gw, { code: c, target: a })).toEqual({ ok: true, merged: 1, code: a });
  });

  it('기록을 옮기지 못하면 합치기를 물린다 (코드만 바뀌고 기록이 예전 코드에 남지 않게)', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const a = await newAccount(store);
    const b = await newAccount(store);
    await buy(store, g, a, one('career'));
    await buy(store, g, b, one('love'));
    const move = store.movePurchases;
    store.movePurchases = async () => {
      throw new Error('db 409');
    };
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: false, merged: 0, reason: 'busy' });
    expect((await listPurchases(store, b)).code).toBe(b);
    expect(rows.get(b)).toHaveLength(1);
    store.movePurchases = move;
    expect(await redeem(store, g.gw, { code: b, target: a })).toEqual({ ok: true, merged: 1, code: a });
  });

  it('할인 결제를 기록하려는 사이 같은 코드에 다른 할인 결제가 먼저 남았으면 나중 결제는 돌려준다', async () => {
    const { store, rows } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const promo = (target: string): Purchase => ({ ...allOf(), target, amount: promoPrice(PRICES.all), promo: PROMO.code });
    const prep = await prepare(store, { code, purchase: promo(S), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'PAID', total: promoPrice(PRICES.all), currency: 'KRW' });
    // 표의 규칙(할인 결제는 코드마다 한 건)에 걸린 것을 흉내 낸다: 먼저 남은 다른 할인 결제가 있고, 이번 기록은 실패한다
    const add = store.addPurchase;
    store.addPurchase = async (c, p) => {
      store.addPurchase = add;
      await add(c, { ...promo('other9'), at: NOW, paymentId: 'mg-other' });
      void p;
      throw new Error('db 409');
    };
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toEqual({ ok: false, reason: 'price' });
    expect(g.cancels).toEqual([{ id: prep.paymentId, amount: null }]);
    expect(rows.get(code)).toHaveLength(1);
  });
});

describe('결제 확인 답 — 결제사가 알려 준 글은 손님 화면으로 보내지 않는다', () => {
  it('결제가 안 됐을 때 짧은 상태만 돌려준다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const prep = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'FAILED', total: 3900, currency: 'KRW', why: 'PG1234 카드사 응답 글 internal detail' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toEqual({ ok: false, reason: 'not_paid', status: 'FAILED' });
    g.paid.set(prep.paymentId as string, { status: 'HTTP_401', total: -1, currency: '', why: '{"type":"UNAUTHORIZED","message":"…"}' });
    expect(await confirm(store, g.gw, prep.paymentId, NOW)).toEqual({ ok: false, reason: 'not_paid', status: 'HTTP_401' });
  });

  it('승인에 실패해도 포트원의 답을 그대로 돌려주지 않는다', async () => {
    const { store } = memStore();
    const g = fakeGateway();
    const code = await newAccount(store);
    const prep = await prepare(store, { code, purchase: one('career'), season: Y27 }, NOW);
    g.paid.set(prep.paymentId as string, { status: 'READY', total: 0, currency: 'KRW' });
    g.gw.approve = async () => {
      throw new Error('approve 400 {"message":"secret detail"}');
    };
    expect(await confirm(store, g.gw, prep.paymentId, NOW, 'tok')).toEqual({ ok: false, reason: 'not_paid', status: 'APPROVE_FAILED' });
  });
});

describe('무료 코드 — 횟수 제한이 돌지 않을 때는 있는 코드인지 알려 주지 않는다', () => {
  it('이미 쓴 코드·기간 지난 코드도 없는 코드와 같은 답', async () => {
    const m = memStore();
    const code = await newAccount(m.store);
    m.coupons.set(await couponHash('FREE-AB2C-3DEF'), { expires: Date.UTC(2026, 11, 31), used: true });
    m.coupons.set(await couponHash('FREE-AB2C-3DEG'), { expires: NOW - 1, used: false });
    const ask = (coupon: string, detail: boolean) => useCoupon(m.store, { code, coupon, item: 'career', target: S }, NOW, detail);
    // 횟수 제한이 걸린 요청에는 지금처럼 까닭을 알려 준다
    expect(await ask('FREE-AB2C-3DEF', true)).toEqual({ ok: false, reason: 'coupon_used' });
    expect(await ask('FREE-AB2C-3DEG', true)).toEqual({ ok: false, reason: 'coupon_expired' });
    for (const c of ['FREE-AB2C-3DEF', 'FREE-AB2C-3DEG', 'FREE-ZZZZ-ZZZZ']) expect(await ask(c, false)).toEqual({ ok: false, reason: 'coupon' });
  });
});
