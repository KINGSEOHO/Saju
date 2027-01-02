/**
 * 구매 기록 — 로그인 없이 '보이지 않는 계정 + 구매 코드'로 관리한다.
 *  - 사이트에 처음 들어오면 이 기기에 보이지 않는 계정이 하나 생긴다 (손님은 아무것도 누르지 않는다).
 *  - 산 기록은 그 계정에 붙고, 계정마다 구매 코드(MG-XXXX-XXXX)가 하나 있다.
 *  - 다른 휴대폰·카카오톡 안 브라우저에서는 구매 코드를 넣으면 같은 계정의 기록이 그대로 열린다.
 *  - 코드를 넣은 기기에서 따로 산 것이 있으면 버리지 않고 넣은 코드 쪽으로 합친다. 예전 코드도 계속
 *    합쳐진 코드로 이어진다(별칭). 그래서 어떤 순서로 코드를 넣어도 산 것이 사라지지 않는다.
 * 기록에는 '무엇을 · 어느 사람의 것인지(암호값) · 얼마에 · 언제'만 남는다. 이름·생년월일은 저장하지 않는다.
 *
 * 중복 결제 막기: 결제는 pay로만 한다. 서버가 계정의 최신 기록으로 다시 계산해(checkPurchase) 이미 열린 것이면
 * 결제하지 않고, 값이 바뀌었으면 다시 고르게 한다. 코드를 합칠 때 겹쳐 낸 돈(overpaid)은 환불한다.
 *
 * 결제 확인 서버 주소(PAY_API)가 있으면 payApi(포트원 결제 + Supabase 결제 확인 함수, lib/payApi.ts),
 * 없으면 시안용 demoApi(이 기기 안에서 서버를 흉내)를 쓴다. 둘은 같은 모양(AccountApi)이다.
 */
import { useEffect, useState } from 'react';
import type { ConcernId } from '../report/concernList.ts';
import { checkPurchase, overpaid, shortTarget, type Purchase, type SeasonKey } from './entitlements.ts';
import { newCode, normalizeCode } from './code.ts';
import { STORAGE } from './storageKeys.ts';
import { PAY_LIVE } from '../config/backend.ts';
import { TOSS } from '../config/toss.ts';
import { payApi } from './payApi.ts';

export interface Account {
  /** 보이지 않는 계정 번호 */
  id: string;
  /** 다른 기기에서 넣는 구매 코드 */
  code: string;
}

export interface RedeemResult {
  /** 못 합친 까닭 — promo: 두 코드 모두 할인 결제가 있음 · busy: 잠시 뒤 다시 */
  reason?: string;
  ok: boolean;
  /** 이 기기에서 따로 산 것을 합친 건수 */
  merged: number;
  /** 앞으로 쓸 구매 코드 */
  code?: string;
  /** 합쳐 보니 겹쳐 낸 돈 — 환불한다 (원) */
  refund?: number;
}

/**
 * 결제할 때 결제대행사(이니시스 V2)가 필수로 받는 구매자 정보 — 회사 서버에는 보내지 않고 결제창으로만 넘긴다.
 * 휴대폰 결제창은 이름만 필수라서 휴대폰 번호·이메일은 비어 있을 수 있다 (컴퓨터에서는 셋 다 필수).
 */
export interface Buyer {
  name: string;
  phone: string;
  email: string;
  /** 결제수단 — 카드(기본) 또는 간편결제사. 결제창으로만 넘기고 서버에는 보내지 않는다 */
  method?: PayMethod;
}

/** 간편결제 버튼을 보일지 — 이니시스가 승인한 결제사만 아래 목록에 둔다 (승인 안 된 결제사는 V104 오류가 난다) */
export const EASY_PAY_READY = true;

/** 결제창에서 고를 수 있는 결제수단 (포트원 V2: CARD, 간편결제는 EASY_PAY + easyPayProvider) */
export const PAY_METHODS = [
  // 앞의 넷을 먼저 보여 준다. 맨 앞이 기본 선택 — 앱 안 브라우저에서도 잘 넘어가는 간편결제를 위에 둔다
  { id: 'KAKAOPAY', label: '카카오페이' },
  { id: 'TOSSPAY', label: '토스페이' },
  { id: 'NAVERPAY', label: '네이버페이' },
  { id: 'CARD', label: '카드' },
  { id: 'SAMSUNGPAY', label: '삼성페이' },
  { id: 'PAYCO', label: '페이코' },
  // 이니시스 '간편결제서비스 사용현황'에서 '사용함'인 결제사만 둔다. 그 밖의 포트원 이름: SSGPAY · LPAY · APPLEPAY
] as const;
export type PayMethod = (typeof PAY_METHODS)[number]['id'];

/** 결제 결과 — 성공이면 구매 코드, 아니면 결제하지 않은 까닭 (cancel: 손님이 결제창을 닫음 · fail: 결제나 확인이 안 됨) */
export type PayResult = { ok: true; code: string; /** 결제 이벤트로 받은 무료 코드 (이벤트가 끝났으면 없음) */ gift?: string } | { ok: false; reason: 'owned' | 'price' | 'cancel' | 'fail'; /** 결제가 안 된 까닭을 짧게 (결제사 오류 번호 등 — 측정용, 개인정보 없음) */ why?: string; /** 어느 단계에서 왜 막혔는지 (고객센터·시험 때 알려 주는 용도 — 개인정보는 들어 있지 않다) */ detail?: string };

export interface AccountApi {
  current(): Promise<Account>;
  purchases(): Promise<Purchase[]>;
  /**
   * 결제 — 서버가 계정의 최신 기록으로 다시 확인한 뒤에만 남긴다. 이미 열린 것('owned')이면 승인하지 않아 돈이 빠지지 않고,
   * 그사이 다른 화면에서 산 것이 있어 값이 바뀌었으면('price') 다시 고르게 한다. season: 지금 시즌 (실제 서버는 서버 시각으로 정한다)
   */
  pay(p: Purchase, season: SeasonKey, buyer?: Buyer): Promise<PayResult>;
  /**
   * 다른 기기의 구매 코드로 그 계정의 기록을 불러온다. 이 기기에서 따로 산 것은 그 계정으로 합친다.
   * merged = 합쳐 넣은 기록 수 (실제 서버에서는 결제 확인 서버가 한 번에 옮긴다)
   * refund = 합쳐 보니 겹쳐 낸 돈 (실제 서버는 이만큼 결제를 부분 취소한다)
   */
  redeem(code: string): Promise<RedeemResult>;
  /**
   * 무료 코드(FREE-XXXX-XXXX)로 고민 리포트(3,900원짜리) 하나를 연다. 한 번 쓰면 그 코드는 끝.
   * 전체 묶음 코드(PASS-XXXX-XXXX)는 item 'all'로 부른다 — 고민 4개 · 그해(year) 신년운세 · 카드와 웹툰이 열린다.
   * reason: 'coupon'(없는 코드) · 'used'(이미 쓴 코드) · 'expired'(기간이 지남) · 'owned'(이미 열려 있어 코드를 쓰지 않음) · 'where'(이 리포트에는 못 씀) · 'fail'
   */
  coupon(input: string, item: ConcernId | 'all', target: string, year?: number): Promise<CouponResult>;
  /** 결제 이벤트로 받은 무료 코드들 */
  gifts(): Promise<Gift[]>;
  /** 결제 이벤트로 남은 코드 수 (0이면 이벤트 끝) */
  eventLeft(): Promise<number>;
  /** 결제 이벤트 — 유료 결제 뒤 후기를 남기면 무료 코드 하나 (결제 한 건에 하나) */
  claimGift(): Promise<{ ok: true; gift: string } | { ok: false; reason: 'nopay' | 'done' | 'soldout' | 'fail' }>;
}

export interface Gift {
  code: string;
  used: boolean;
}

export type CouponResult = { ok: true; code: string } | { ok: false; reason: 'coupon' | 'used' | 'expired' | 'owned' | 'where' | 'fail' };

export { newCode, normalizeCode } from './code.ts';

// ---------------------------------------------------------------------------
// 시안용 — 이 기기 안에서 서버를 흉내 낸다 (STORE가 서버의 구매 기록 표 역할)
// ---------------------------------------------------------------------------
const DEVICE = STORAGE.demoDevice;
const STORE = STORAGE.demoPurchases;
const COUPON_USED = STORAGE.demoCoupons;
/** 합쳐진 예전 코드 → 새 코드 */
const ALIAS = STORAGE.demoAlias;
const read = <T>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const write = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 저장이 안 되는 환경에서는 이번 화면에서만 */
  }
};
function device(): Account {
  let a = read<Account | null>(DEVICE, null);
  if (!a) {
    a = { id: Math.random().toString(36).slice(2, 10), code: newCode() };
    write(DEVICE, a);
  }
  return a;
}

/** 합쳐진 코드를 따라가 지금 쓰는 코드를 찾는다 */
function resolve(code: string): string {
  const alias = read<Record<string, string>>(ALIAS, {});
  const seen = new Set<string>();
  while (alias[code] && !seen.has(code)) {
    seen.add(code);
    code = alias[code];
  }
  return code;
}
const mine = () => resolve(device().code);

export const demoApi: AccountApi & { record(p: Purchase): Promise<void> } = {
  current: async () => ({ ...device(), code: mine() }),
  async purchases() {
    return read<Record<string, Purchase[]>>(STORE, {})[mine()] ?? [];
  },
  /** 확인 없이 바로 남긴다 — 시안 시험용 (실제 결제는 pay) */
  async record(p) {
    const code = mine();
    const all = read<Record<string, Purchase[]>>(STORE, {});
    write(STORE, { ...all, [code]: [...(all[code] ?? []), p] });
  },
  async coupon(input, item, target, year) {
    const used = read<string[]>(COUPON_USED, []);
    const c = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (c !== (item === 'all' ? 'PASSTESTTEST' : 'FREETESTTEST') || used.includes(c)) return { ok: false, reason: 'coupon' };
    const code = mine();
    const all = read<Record<string, Purchase[]>>(STORE, {});
    if (item === 'all') {
      write(STORE, { ...all, [code]: [...(all[code] ?? []), { kind: 'all', item: 'career', target, amount: 0, at: Date.now(), ...(year ? { year } : {}) }] });
      write(COUPON_USED, [...used, c]);
      return { ok: true, code };
    }
    if ((all[code] ?? []).some((p) => p.item === item && shortTarget(p.target) === shortTarget(target))) return { ok: false, reason: 'owned' };
    write(STORE, { ...all, [code]: [...(all[code] ?? []), { kind: 'free', item, target, amount: 0, at: Date.now() }] });
    write(COUPON_USED, [...used, c]);
    return { ok: true, code };
  },
  gifts: async () => [],
  eventLeft: async () => 45,
  /** 시안: 이 기기에서 돈을 낸 기록이 있으면 시험용 코드를 준다 */
  async claimGift() {
    const paid = (read<Record<string, Purchase[]>>(STORE, {})[mine()] ?? []).some((p) => p.amount > 0 && p.kind !== 'cards' && !p.promo);
    return paid ? { ok: true, gift: 'FREE-TEST-TEST' } : { ok: false, reason: 'nopay' };
  },
  async pay(p, season) {
    const code = mine();
    // 화면이 아니라 저장된 최신 기록으로 다시 본다 (다른 탭에서 먼저 산 것까지)
    const all = read<Record<string, Purchase[]>>(STORE, {});
    const check = checkPurchase(all[code] ?? [], p, season);
    if (check !== 'ok') return { ok: false, reason: check };
    write(STORE, { ...all, [code]: [...(all[code] ?? []), p] });
    return { ok: true, code };
  },
  async redeem(input) {
    const norm = normalizeCode(input);
    if (!norm) return { ok: false, merged: 0 };
    const target = resolve(norm);
    const all = read<Record<string, Purchase[]>>(STORE, {});
    if (!all[target]) return { ok: false, merged: 0 };
    const own = mine();
    if (own === target) return { ok: true, merged: 0, code: target };
    // 이 기기에서 따로 산 것은 버리지 않고 넣은 코드 쪽으로 합친다
    const mineList = all[own] ?? [];
    let refund = 0;
    if (mineList.length) {
      // 합쳐 보니 겹쳐 낸 돈은 돌려준다 (이미 연 것을 또 샀거나 묶음 가격을 넘겨 낸 만큼)
      const joined = [...all[target], ...mineList];
      const back = overpaid(joined);
      refund = back.reduce((a, b) => a + b, 0);
      const next = { ...all, [target]: joined.map((p, i) => (back[i] ? { ...p, refunded: (p.refunded ?? 0) + back[i] } : p)) };
      delete next[own];
      write(STORE, next);
      write(ALIAS, { ...read<Record<string, string>>(ALIAS, {}), [own]: target });
    }
    write(DEVICE, { ...device(), code: target });
    return { ok: true, merged: mineList.length, code: target, ...(refund ? { refund } : {}) };
  },
};

/** 시안 전용: 이 기기의 기록을 지우고 새 계정으로 시작 */
export function resetDemo() {
  try {
    localStorage.removeItem(DEVICE);
  } catch {
    /* noop */
  }
  window.dispatchEvent(new Event('mg-account'));
}

// 토스 안 미니앱은 토스 인앱 결제만 쓴다 (순환 참조를 피하려고 여기서 늦게 고른다)
let toss: AccountApi | null = null;
const tossOr = (): AccountApi => toss ?? demoApi;
if (import.meta.env.VITE_TOSS === '1')
  void import('./tossApi.ts').then((m) => {
    toss = m.tossApi;
    window.dispatchEvent(new Event('mg-account'));
    // 결제는 됐는데 지급이 끊긴 주문이 있으면 이어서 지급한다 (사려던 기록이 있을 때만 토스에 묻는다)
    void m.recoverTossOrders();
  });
const lazyToss: AccountApi = {
  current: () => tossOr().current(),
  purchases: () => tossOr().purchases(),
  pay: async (p, season, buyer) => (import.meta.env.VITE_TOSS === '1' ? (toss ?? (await import('./tossApi.ts')).tossApi).pay(p, season, buyer) : { ok: false, reason: 'fail' }),
  redeem: async () => ({ ok: false, merged: 0 }),
  coupon: async () => ({ ok: false, reason: 'fail' }),
  gifts: async () => [],
  eventLeft: async () => 0,
  claimGift: async () => ({ ok: false, reason: 'fail' }),
};

export const accountApi: AccountApi = TOSS ? lazyToss : PAY_LIVE ? payApi : demoApi;

/** 계정·구매 기록 — 여러 칸에서 써도 함께 바뀐다 */
export function useAccount() {
  const [account, setAccount] = useState<Account | null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  useEffect(() => {
    let alive = true;
    const sync = async () => {
      const a = await accountApi.current().catch(() => null);
      const list = a ? await accountApi.purchases().catch(() => []) : [];
      if (alive) {
        setAccount(a);
        setPurchases(list);
      }
    };
    // 다른 탭에서 사거나(시안) 다른 화면에 갔다 돌아오면 최신 기록으로 다시 맞춘다 — 옛 화면에서 또 결제하지 않게
    const onShow = () => {
      if (document.visibilityState === 'visible') void sync();
    };
    void sync();
    window.addEventListener('mg-account', sync);
    window.addEventListener('storage', sync);
    document.addEventListener('visibilitychange', onShow);
    return () => {
      alive = false;
      window.removeEventListener('mg-account', sync);
      window.removeEventListener('storage', sync);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  const changed = () => window.dispatchEvent(new Event('mg-account'));
  return {
    account,
    purchases,
    /** 결제 — 이미 열렸거나 값이 바뀌었으면 결제하지 않고 까닭을 돌려준다. 어느 쪽이든 기록을 다시 읽는다 */
    pay: async (p: Purchase, season: SeasonKey, buyer?: Buyer) => {
      const r = await accountApi.pay(p, season, buyer);
      changed();
      return r;
    },
    redeem: async (code: string) => {
      const r = await accountApi.redeem(code);
      if (r.ok) changed();
      return r;
    },
    coupon: async (input: string, item: ConcernId | 'all', target: string, year?: number) => {
      const r = await accountApi.coupon(input, item, target, year);
      if (r.ok) changed();
      return r;
    },
  };
}
