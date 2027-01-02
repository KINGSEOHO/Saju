/**
 * 실제 결제 — 포트원 결제창 + 결제 확인 함수(server/pay/supabase.ts). lib/account.ts의 AccountApi와 같은 모양.
 *
 * 순서: 서버가 값을 다시 계산해 주문을 만든다(prepare) → 포트원 결제창 → 서버가 포트원에 직접 물어 확인하고 기록한다(confirm).
 * 휴대폰에서는 결제창이 다른 주소로 넘어갔다가 돌아온다. 그때는 resumePayment()가 돌아온 주소에서 확인을 마저 한다.
 *
 * 서버로 보내는 것: 구매 코드 · 산 항목 · 사주 구분값(양력 생일로 만든 짧은 암호값) · 금액 · 시즌. 이름·생년월일은 보내지 않는다.
 */
import { viaOf } from './next.ts';
import { PAY_API, PAY_LIVE, PAY_PC_REDIRECT, PORTONE_CHANNEL_KEY, PORTONE_STORE_ID } from '../config/backend.ts';
import type { AccountApi, Buyer, CouponResult, Gift, PayResult, RedeemResult } from './account.ts';
import type { Purchase } from './entitlements.ts';
import { PAYWALL_DEMO } from '../config/plans.ts';
import { STORAGE } from './storageKeys.ts';

/** 고장 찾기용 글자(포트원 상태·결제창 응답)는 시안에서만 보인다. 실제 사이트 손님에게는 결제 번호만 */
const tech = (s: string): string | undefined => (PAYWALL_DEMO ? s : undefined);

type Json = Record<string, unknown>;

async function call(route: string, body: Json = {}): Promise<Json> {
  const r = await fetch(`${PAY_API}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = (await r.json().catch(() => ({ ok: false }))) as Json;
  if (!r.ok && !('reason' in j)) throw new Error(`pay ${r.status}`);
  return j;
}

const readCode = (): string | null => {
  try {
    return (JSON.parse(localStorage.getItem(STORAGE.account) ?? 'null') as { code?: string } | null)?.code ?? null;
  } catch {
    return null;
  }
};
const writeCode = (code: string) => {
  try {
    localStorage.setItem(STORAGE.account, JSON.stringify({ code }));
  } catch {
    /* 저장이 안 되는 브라우저 — 이번 화면에서만 (구매 코드로 다시 불러올 수 있다) */
  }
};

let creating: Promise<string> | null = null;
/** 이 기기의 구매 코드 — 없으면 서버에서 새로 받는다 (여러 칸이 동시에 불러도 한 번만) */
async function myCode(): Promise<string> {
  const have = readCode();
  if (have) return have;
  creating ??= call('account').then((r) => {
    if (!r.ok || typeof r.code !== 'string') throw new Error('account');
    writeCode(r.code);
    return r.code;
  });
  try {
    return await creating;
  } finally {
    creating = null;
  }
}

interface PortOneSdk {
  requestPayment(
    req: Json,
  ): Promise<{ code?: string; message?: string; paymentId?: string; paymentToken?: string; txId?: string; transactionType?: string; pgCode?: string; pgMessage?: string } | undefined>;
}
let sdk: Promise<PortOneSdk> | null = null;
/** 포트원 결제창 스크립트 — 결제할 때만 불러온다 */
function loadSdk(): Promise<PortOneSdk> {
  sdk ??= new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.portone.io/v2/browser-sdk.js';
    s.onload = () => {
      const got = (window as unknown as { PortOne?: PortOneSdk }).PortOne;
      if (got) return ok(got);
      // 스크립트는 왔는데 결제창이 없으면 다음에 다시 불러오게 잊는다
      sdk = null;
      fail(new Error('sdk'));
    };
    s.onerror = () => {
      sdk = null;
      fail(new Error('sdk'));
    };
    document.head.appendChild(s);
  });
  return sdk;
}

/** 휴대폰 결제창에서 돌아올 주소 — 화면 주소(#/r?…)는 따로 적어 두었다가 되돌린다 */
const returnUrl = () => `${location.origin}${location.pathname}?pay_return=1`;

/** 손님이 결제창을 닫았는지 — 이니시스는 닫아도 'PG 실패'로 알려 주고 메시지에 '취소'를 적는다 */
const userCancelled = (res: { code?: string; message?: string; pgMessage?: string } | undefined) =>
  !res || res.code !== 'FAILURE_TYPE_PG' || /취소|cancel/i.test(`${res.message ?? ''}${res.pgMessage ?? ''}`);

const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** 서버에 확인을 맡긴다. 결제창이 막 닫혀 포트원이 아직 '대기(READY)'라고 하면 몇 번 더 물어본다 */
async function confirmPayment(paymentId: string, sdkSaid = '', paymentToken?: string): Promise<PayResult> {
  let r: Json = {};
  for (let i = 0; i < 5; i++) {
    r = await call('confirm', { paymentId, ...(paymentToken ? { paymentToken } : {}) });
    if (r.ok && typeof r.code === 'string') return { ok: true, code: r.code, ...(typeof r.gift === 'string' ? { gift: r.gift } : {}) };
    // 아직 결제창에서 넘어오는 중(READY)이거나, 웹훅이 먼저 기록하는 중(busy)이면 잠깐 뒤 다시 묻는다
    if (!(r.reason === 'busy' || (r.reason === 'not_paid' && (r.status === 'READY' || r.status === 'PAY_PENDING')))) break;
    await wait(2000);
  }
  const why = typeof r.why === 'string' && r.why ? ` (${r.why})` : '';
  return {
    ok: false,
    reason: r.reason === 'owned' || r.reason === 'price' ? r.reason : 'fail',
    why: `confirm ${String(r.reason ?? '')} ${String(r.status ?? '')}`.trim(),
    detail: tech(`결제 확인: ${String(r.reason)}${r.status ? ` ${String(r.status)}` : ''}${why} · 결제 번호 ${paymentId}${sdkSaid ? ` · 결제창 응답 ${sdkSaid}` : ''}`) ?? `결제 번호 ${paymentId}`,
  };
}

export const payApi: AccountApi = {
  async current() {
    const code = await myCode();
    return { id: code, code };
  },
  async purchases() {
    const r = await call('purchases', { code: await myCode() });
    if (!r.ok) return [];
    // 다른 기기에서 코드를 합쳤으면 합쳐진 코드로 바꿔 둔다
    if (typeof r.code === 'string' && r.code !== readCode()) writeCode(r.code);
    return (r.purchases as Purchase[]) ?? [];
  },
  async gifts(): Promise<Gift[]> {
    const r = await call('purchases', { code: await myCode() }).catch(() => ({ ok: false }) as Json);
    return r.ok && Array.isArray(r.gifts) ? (r.gifts as Gift[]) : [];
  },
  async claimGift() {
    try {
      const r = await call('gift', { code: await myCode() });
      if (r.ok && typeof r.gift === 'string') return { ok: true as const, gift: r.gift };
      return { ok: false as const, reason: r.reason === 'nopay' || r.reason === 'done' || r.reason === 'soldout' ? r.reason : ('fail' as const) };
    } catch {
      return { ok: false as const, reason: 'fail' as const };
    }
  },
  async eventLeft() {
    const r = await call('event').catch(() => ({ ok: false }) as Json);
    return r.ok ? Number(r.left) || 0 : 0;
  },
  async pay(p, season, buyer) {
    let step = '구매 코드';
    try {
      return await payFlow(p, season, buyer, (s) => (step = s));
    } catch (e) {
      return { ok: false, reason: 'fail', detail: tech(`${step}: ${e instanceof Error ? e.message : String(e)}`) };
    }
  },
  async coupon(input, item, target, year): Promise<CouponResult> {
    try {
      const r = await call('coupon', { code: await myCode(), coupon: input, item, target, ...(year ? { year } : {}) });
      if (r.ok && typeof r.code === 'string') {
        if (r.code !== readCode()) writeCode(r.code);
        return { ok: true, code: r.code };
      }
      const why =
        r.reason === 'owned' ? 'owned' : r.reason === 'coupon_used' ? 'used' : r.reason === 'coupon_expired' ? 'expired' : r.reason === 'coupon' ? 'coupon' : r.reason === 'bad' ? 'where' : 'fail';
      return { ok: false, reason: why };
    } catch {
      return { ok: false, reason: 'fail' };
    }
  },
  async redeem(target): Promise<RedeemResult> {
    const r = await call('redeem', { code: readCode(), target });
    if (r.ok && typeof r.code === 'string') writeCode(r.code);
    return { ok: !!r.ok, merged: Number(r.merged ?? 0), ...(typeof r.code === 'string' ? { code: r.code } : {}), ...(r.refund ? { refund: Number(r.refund) } : {}), ...(!r.ok && typeof r.reason === 'string' ? { reason: r.reason } : {}) };
  },
};

async function payFlow(p: Purchase, season: { year: number; title: string }, buyer: Buyer | undefined, at: (s: string) => void): Promise<PayResult> {
  {
    const code = await myCode();
    at('주문 준비');
    const prep = await call('prepare', { code, purchase: p, season });
    if (!prep.ok) return { ok: false, reason: prep.reason === 'owned' ? 'owned' : prep.reason === 'price' ? 'price' : 'fail', detail: tech(`주문 준비: ${String(prep.reason)}`) };
    const paymentId = prep.paymentId as string;
    const pending: Pending = {
      paymentId,
      hash: location.hash,
      open: p.item,
      kind: p.kind,
      amount: p.amount,
      y: Math.round(window.scrollY),
      ...(viaOf(p.item) ? { via: viaOf(p.item) } : {}),
      ...(p.promo ? { promo: 1 } : {}),
      ...(buyer?.method ? { method: buyer.method } : {}),
      ...(buyer && !buyer.phone ? { lean: 1 } : {}),
    };
    try {
      sessionStorage.setItem(STORAGE.payReturn, JSON.stringify(pending));
    } catch {
      /* 돌아온 주소에서 결제 번호로 확인한다 */
    }
    keepPending(pending);
    at('결제창 스크립트');
    let PortOne: PortOneSdk;
    try {
      PortOne = await loadSdk();
    } catch (e) {
      // 결제창을 못 열었으면 '결제창에 가 있는 중' 표시를 지운다 (남겨 두면 다음에 열 때 돌아오지 못한 결제로 잘못 센다)
      dropPending();
      throw e;
    }
    at('결제창 열기');
    const res = await PortOne.requestPayment({
      storeId: PORTONE_STORE_ID,
      channelKey: PORTONE_CHANNEL_KEY,
      paymentId,
      orderName: prep.orderName,
      totalAmount: prep.amount,
      currency: 'KRW',
      // 간편결제는 그 결제사 화면을 바로 연다 (포트원 V2 이니시스: payMethod EASY_PAY + easyPay.easyPayProvider)
      ...(buyer?.method && buyer.method !== 'CARD' ? { payMethod: 'EASY_PAY', easyPay: { easyPayProvider: buyer.method } } : { payMethod: 'CARD' }),
      redirectUrl: returnUrl(),
      noticeUrls: [`${PAY_API}/webhook`],
      productType: 'PRODUCT_TYPE_DIGITAL',
      ...(PAY_PC_REDIRECT ? { windowType: { pc: 'REDIRECTION', mobile: 'REDIRECTION' } } : {}),
      // 이니시스 V2는 구매자 이름이 필수, 휴대폰 번호·이메일은 컴퓨터 결제창에서만 필수 — 결제창으로만 넘기고 우리 서버에는 보내지 않는다
      ...(buyer ? { customer: { fullName: buyer.name, ...(buyer.phone ? { phoneNumber: buyer.phone } : {}), ...(buyer.email ? { email: buyer.email } : {}) } } : {}),
    });
    // 컴퓨터에서는 여기로 돌아온다 (휴대폰은 주소가 넘어가서 resumePayment가 마저 한다)
    // 결제창이 이 화면에서 끝났으니 '결제창에 가 있는 중' 표시를 지운다 (남겨 두면 다음에 열 때 돌아오지 못한 결제로 잘못 센다)
    dropPending();
    if (!res || res.code) {
      if (!userCancelled(res)) needFullBuyer(buyer);
      return {
        ok: false,
        reason: userCancelled(res) ? 'cancel' : 'fail',
        ...(userCancelled(res) ? {} : { why: `pg ${res?.pgCode ?? res?.code ?? ''}`.trim() }),
        // 카드사가 알려 준 이유(한도 초과 등)는 손님에게도 도움이 되므로 실제 사이트에서도 보여 준다
        detail: tech(`결제창: ${res?.code ?? '닫힘'} ${res?.pgCode ?? ''} ${res?.message ?? res?.pgMessage ?? ''}`.trim()) ?? (userCancelled(res) ? undefined : res?.pgMessage || res?.message),
      };
    }
    at('결제 확인');
    // 결제창이 돌려준 것을 그대로 적어 둔다 (txId가 없으면 결제창이 결과를 못 돌려준 것)
    const sdkSaid = `${res.txId ? 'tx O' : 'tx X'} · ${res.transactionType ?? '-'} · 받은 항목 ${Object.keys(res).join(',')}`;
    return confirmPayment(paymentId, sdkSaid, res.paymentToken);
  }
}

/** 결제창으로 넘어가기 전에 적어 둔 것 — 결제 번호, 돌아갈 화면, 측정에 쓸 항목·선택·금액·결제수단, 이름만 넣고 결제했는지(lean) */
interface Pending {
  paymentId?: string;
  hash?: string;
  open?: string;
  kind?: string;
  amount?: number;
  promo?: number;
  method?: string;
  lean?: number;
  /** 어느 자리에서 넘어와 샀는지 (lib/next.ts) */
  via?: string;
  /** 결제하러 갈 때 보던 높이 — 카드 결제처럼 펼칠 칸이 없을 때 그 자리로 돌아간다 */
  y?: number;
  /** 적어 둔 시각 (이 브라우저에 남긴 것만) */
  at?: number;
}

/** 결제 앱이 새 탭으로 돌려보내면 탭에 적어 둔 것이 없다 — 같은 브라우저에서 찾을 수 있게 3시간만 함께 적어 둔다 (이름·생일은 주소 # 뒤 그대로, 서버로 가지 않는다) */
const KEEP_MS = 3 * 60 * 60 * 1000;
function keepPending(pending: Pending): void {
  try {
    localStorage.setItem(STORAGE.payReturnKeep, JSON.stringify({ ...pending, at: Date.now() }));
  } catch {
    /* 못 적으면 탭에 적어 둔 것만 쓴다 */
  }
}
function keptPending(paymentId: string | null): Pending {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE.payReturnKeep) ?? '{}') as Pending;
    localStorage.removeItem(STORAGE.payReturnKeep);
    if (!kept.paymentId || !kept.at || Date.now() - kept.at > KEEP_MS) return {};
    return paymentId && paymentId !== kept.paymentId ? {} : kept;
  } catch {
    return {};
  }
}
function dropPending(): void {
  try {
    sessionStorage.removeItem(STORAGE.payReturn);
    localStorage.removeItem(STORAGE.payReturnKeep);
  } catch {
    /* noop */
  }
}

/** 결제 확인이 알려 준 구매 코드가 이 브라우저의 코드와 다르면(다른 브라우저에서 결제를 시작함) 이 브라우저에서도 열리게 잇는다 */
async function adoptCode(code: string): Promise<void> {
  const mine = readCode();
  if (mine === code) return;
  if (!mine) return writeCode(code);
  await payApi.redeem(code).catch(() => null);
}

/** 휴대폰은 결제창에서 돌아오며 화면을 새로 그려서, 단계별 측정(결제 완료·닫음·안 됨)을 여기서 남긴다 */
const markStep = (saved: Pending, step: 'paid' | 'pay_cancel' | 'pay_fail', why?: string) =>
  void import('./funnel.ts').then((m) =>
    m.track(
      step,
      {
        ...(saved.open ? { item: saved.open } : {}),
        ...(saved.kind ? { offer: saved.kind } : {}),
        ...(saved.amount ? { amount: saved.amount } : {}),
        ...(saved.method ? { method: saved.method } : {}),
        ...(why ? { why } : {}),
        ...(saved.via ? { card: saved.via } : {}),
      },
      false,
    ),
  );

/** 이름만 넣은 결제를 결제사가 받아 주지 않았으면, 이번 탭에서는 휴대폰 번호·이메일 칸도 보여 준다 (결제 확인 창이 읽는다) */
function needFullBuyer(buyer?: Buyer): void {
  if (buyer && buyer.phone) return;
  try {
    sessionStorage.setItem(STORAGE.payFull, '1');
  } catch {
    /* noop */
  }
}

/**
 * 결제창으로 넘어갔다가 '뒤로'로 돌아왔을 때 — 돌아온 주소에 결제 결과가 없어서 resumePayment가 모른다.
 * 결제를 마치고 돌아오는 길만 끊겼을 수 있어 서버에 한 번 물어보고, 아니면 '결제창 닫음'으로 남긴다.
 * main.tsx가 사이트를 열 때와, 브라우저가 예전 화면을 그대로 되살렸을 때(pageshow) 부른다.
 */
export function resumeAbandoned(): void {
  if (!PAY_LIVE || new URLSearchParams(location.search).has('pay_return')) return;
  let saved: Pending = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(STORAGE.payReturn) ?? '{}');
    if (!saved.paymentId) return;
    localStorage.removeItem(STORAGE.payReturnKeep);
    if (saved.open) sessionStorage.setItem(STORAGE.payReturn, JSON.stringify({ open: saved.open }));
    else sessionStorage.removeItem(STORAGE.payReturn);
  } catch {
    return;
  }
  // 되살아난 화면은 '결제하는 중…'에 멈춰 있다 — 결제 칸이 다시 누를 수 있게 푼다
  window.dispatchEvent(new Event('mg-pay-abandoned'));
  void call('confirm', { paymentId: saved.paymentId })
    .then((r) => {
      if (!(r.ok && typeof r.code === 'string')) return markStep(saved, 'pay_cancel', 'back');
      markStep(saved, 'paid', 'back');
      const code = r.code;
      void import('../ui/PurchaseCode.tsx').then((m) =>
        m.showPurchaseCode(code, undefined, typeof r.gift === 'string' ? r.gift : undefined, saved.kind !== 'cards' && !saved.promo, saved.kind === 'cards'),
      );
      window.dispatchEvent(new Event('mg-account'));
      window.dispatchEvent(new Event('mg-pay-open'));
    })
    .catch(() => markStep(saved, 'pay_cancel', 'back'));
}

/**
 * 휴대폰 결제창에서 돌아왔을 때 — 주소의 결제 번호로 확인을 마저 하고, 결제하던 화면으로 되돌린다.
 * main.tsx가 화면을 그리기 전에 부른다. 결제 확인 서버가 없거나 돌아온 주소가 아니면 아무것도 하지 않는다.
 */
export function resumePayment(): void {
  if (!PAY_LIVE) return;
  const q = new URLSearchParams(location.search);
  if (!q.has('pay_return')) return;
  let saved: Pending = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(STORAGE.payReturn) ?? '{}');
    sessionStorage.removeItem(STORAGE.payReturn);
  } catch {
    /* 저장된 화면이 없으면 첫 화면으로 */
  }
  // 새 탭으로 돌아왔으면 탭에 적어 둔 것이 없다 — 이 브라우저에 적어 둔 것으로 찾는다
  const kept = keptPending(q.get('paymentId'));
  if (!saved.paymentId && !saved.hash) saved = kept;
  const paymentId = q.get('paymentId') ?? saved.paymentId;
  // 결제하던 고민 리포트를 다시 펼치도록 결과 화면에 남겨 둔다 (ResultPage가 읽고 지운다)
  if (saved.open) {
    try {
      sessionStorage.setItem(STORAGE.payReturn, JSON.stringify({ open: saved.open, ...(saved.y ? { y: saved.y } : {}) }));
    } catch {
      /* 못 남기면 맨 위에서 시작 */
    }
  }
  history.replaceState(null, '', `${location.pathname}${saved.hash ?? ''}`);
  // 화면이 먼저 그려졌을 수 있어 주소가 바뀐 것을 알린다
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  // code가 붙어 오면 결제를 하지 않았거나 실패한 것 — 확인할 것이 없다
  if (!paymentId) return;
  const mark = (step: 'paid' | 'pay_cancel' | 'pay_fail', why?: string) => markStep(saved, step, why);
  if (q.get('code')) {
    const msg = `${q.get('message') ?? ''}${q.get('pgMessage') ?? ''}`;
    if (/취소|cancel/i.test(msg)) return mark('pay_cancel');
    mark('pay_fail', `pg ${q.get('pgCode') ?? q.get('code') ?? ''}`.trim());
    if (saved.lean) needFullBuyer();
    window.alert(`결제를 마치지 못했어요.\n(${tech(`결제창: ${q.get('code')} ${q.get('pgCode') ?? ''} `) ?? ''}${q.get('pgMessage') ?? q.get('message') ?? ''} · 결제 번호 ${paymentId})`);
    return;
  }
  const said = `돌아옴 tx ${q.get('txId') ? 'O' : 'X'}`;
  const token = q.get('paymentToken') ?? undefined;
  // 돌아온 직후에는 통신이 잠깐 끊길 때가 있다 — 한 번 더 물어보고, 그래도 안 되면 손님에게 알린다 (말없이 잠긴 채 두지 않는다)
  const ask = () => confirmPayment(paymentId, said, token);
  const lost = !saved.hash;
  void ask()
    .catch(() => new Promise<void>((ok) => window.setTimeout(ok, 2500)).then(ask))
    .then(async (r) => {
      mark(r.ok ? 'paid' : 'pay_fail', r.ok ? undefined : r.why);
      if (!r.ok) return window.alert(`결제를 마치지 못했어요.\n(${r.detail ?? ''})`);
      if (!r.code) return;
      const code = r.code;
      await adoptCode(code);
      void import('../ui/PurchaseCode.tsx').then((m) =>
        m.showPurchaseCode(
          code,
          undefined,
          r.gift,
          saved.kind !== 'cards' && !saved.promo,
          saved.kind === 'cards',
          undefined,
          lost ? '보던 화면을 찾지 못했어요. 생일을 다시 넣으면 산 리포트가 바로 열려요.' : undefined,
        ),
      );
    })
    .catch(() => {
      mark('pay_fail', 'confirm net');
      window.alert(`결제 확인이 늦어지고 있어요. 돈이 나갔다면 잠시 뒤 화면을 새로 고쳐 주세요. 산 리포트가 열려요.\n(결제 번호 ${paymentId})`);
    })
    .then(() => {
      window.dispatchEvent(new Event('mg-account'));
      window.dispatchEvent(new Event('mg-pay-open'));
    });
}
