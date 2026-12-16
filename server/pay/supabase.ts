/**
 * 결제 확인 서버 — Supabase Edge Function(Deno)에 올리는 입구. 규칙은 core.ts, 여기는 저장소·포트원·주소만.
 * scripts/build-pay.mjs가 이 파일을 한 덩어리(supabase/functions/pay/index.js)로 묶는다. 설정: docs/SETUP-PAYMENT.md
 *
 * 주소 (모두 POST, JSON)
 *   /pay/account    새 구매 코드
 *   /pay/purchases  { code } → 그 코드의 구매 기록
 *   /pay/prepare    { code, purchase, season } → { paymentId, amount, orderName }
 *   /pay/confirm    { paymentId } → 결제 확인 뒤 기록
 *   /pay/redeem     { code, target } → 다른 기기의 코드로 합치기
 *   /pay/login      { kakaoCode, redirectUri, code? } → 카카오 로그인 (구매 코드를 카카오 계정에 잇는다) · /pay/me · /pay/profile · /pay/leave
 *   /pay/webhook    포트원 웹훅 (손님이 결제 뒤 창을 닫아도 기록이 남게) — 내용을 믿지 않고 포트원에 다시 묻는다
 *
 * 비밀값은 Supabase의 함수 비밀값(Secrets)에만: PORTONE_API_SECRET · LOGIN_SECRET(로그인 표·저장한 사주 암호화) · KAKAO_REST_KEY · KAKAO_CLIENT_SECRET. SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY는 Supabase가 넣어 준다.
 * 표는 RLS를 켜고 정책을 두지 않아, 사이트의 공개 키로는 읽거나 쓸 수 없다 (이 함수만 쓴다).
 */
import { leave, login, me, setProfile, type Kakao, type LoginStore } from './login.ts';
import { claimGift, confirm, createAccount, eventInfo, listPurchases, prepare, redeem, useCoupon, type Gateway, type Order, type Store, type StoredPurchase } from './core.ts';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (req: Request) => Response | Promise<Response>): void };

const env = (k: string) => Deno.env.get(k) ?? '';
const REST = `${env('SUPABASE_URL')}/rest/v1`;
const KEY = env('SUPABASE_SERVICE_ROLE_KEY');
const ORIGINS = (env('ALLOWED_ORIGINS') || 'https://mgsaju.io.kr').split(',').map((s) => s.trim());

async function db(path: string, init: RequestInit = {}, prefer = 'return=minimal'): Promise<Response> {
  return fetch(`${REST}/${path}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: prefer, ...(init.headers ?? {}) },
  });
}
async function rows<T>(path: string): Promise<T[]> {
  const r = await db(path, {}, '');
  if (!r.ok) throw new Error(`db ${r.status}`);
  return (await r.json()) as T[];
}
const q = encodeURIComponent;

interface PurchaseRow {
  kind: StoredPurchase['kind'];
  item: StoredPurchase['item'];
  target: string;
  amount: number;
  refunded: number;
  year: number | null;
  payment_id: string | null;
  promo?: string | null;
  at: number;
}
const fromRow = (r: PurchaseRow): StoredPurchase => ({
  kind: r.kind,
  item: r.item,
  target: r.target,
  amount: r.amount,
  at: Number(r.at),
  ...(r.refunded ? { refunded: r.refunded } : {}),
  ...(r.year ? { year: r.year } : {}),
  ...(r.payment_id ? { paymentId: r.payment_id } : {}),
  ...(r.promo ? { promo: r.promo } : {}),
});

const store: Store = {
  async createAccount(code) {
    const r = await db('pay_accounts', { method: 'POST', body: JSON.stringify({ code }) });
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`db ${r.status}`);
    return true;
  },
  hasAccount: async (code) => (await rows<{ code: string }>(`pay_accounts?code=eq.${q(code)}&select=code`)).length > 0,
  aliasOf: async (code) => (await rows<{ new_code: string }>(`pay_aliases?old_code=eq.${q(code)}&select=new_code`))[0]?.new_code ?? null,
  async claimAlias(from, to) {
    // old_code가 기본 키라 이미 있으면 409 — 먼저 맡은 쪽만 합친다
    const r = await db('pay_aliases', { method: 'POST', body: JSON.stringify({ old_code: from, new_code: to }) });
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`db ${r.status}`);
    return true;
  },
  async dropAlias(from) {
    const r = await db(`pay_aliases?old_code=eq.${q(from)}`, { method: 'DELETE' });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  purchases: async (code) => (await rows<PurchaseRow>(`pay_purchases?code=eq.${q(code)}&select=kind,item,target,amount,refunded,year,payment_id,promo,at&order=id`)).map(fromRow),
  async addPurchase(code, p) {
    const body = {
      code,
      kind: p.kind,
      item: p.item,
      target: p.target,
      amount: p.amount,
      refunded: p.refunded ?? 0,
      year: p.year ?? null,
      payment_id: p.paymentId ?? null,
      at: p.at,
      ...(p.promo ? { promo: p.promo } : {}),
    };
    const r = await db('pay_purchases', { method: 'POST', body: JSON.stringify(body) });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async movePurchases(from, to) {
    // 옮긴 줄만 돌려받는다 — 동시에 두 번 옮겨도 두 번째는 빈 목록
    const r = await db(
      `pay_purchases?code=eq.${q(from)}&select=kind,item,target,amount,refunded,year,payment_id,promo,at,id`,
      { method: 'PATCH', body: JSON.stringify({ code: to }) },
      'return=representation',
    );
    if (!r.ok) throw new Error(`db ${r.status}`);
    return ((await r.json()) as (PurchaseRow & { id: number })[]).sort((a, b) => a.id - b.id).map(fromRow);
  },
  async addRefund(code, paymentId, amount) {
    // 읽은 값이 그대로일 때만 고친다 (그사이 다른 환불이 더해졌으면 다시 읽어 더한다)
    for (let tries = 0; tries < 5; tries++) {
      const cur = await rows<{ id: number; refunded: number }>(`pay_purchases?code=eq.${q(code)}&payment_id=eq.${q(paymentId)}&select=id,refunded`);
      if (!cur.length) throw new Error('refund row missing');
      const { id, refunded } = cur[0];
      const r = await db(`pay_purchases?id=eq.${id}&refunded=eq.${refunded}`, { method: 'PATCH', body: JSON.stringify({ refunded: refunded + amount }) }, 'return=representation');
      if (!r.ok) throw new Error(`db ${r.status}`);
      if (((await r.json()) as unknown[]).length === 1) return;
    }
    throw new Error('refund busy');
  },
  async moveGifts(from, to) {
    const r = await db(`pay_coupons?gift_to=eq.${q(from)}`, { method: 'PATCH', body: JSON.stringify({ gift_to: to }) });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async voidGift(paymentId, now) {
    const r = await db(`pay_coupons?gift_payment_id=eq.${q(paymentId)}&used_at=is.null`, { method: 'PATCH', body: JSON.stringify({ expires_at: new Date(now).toISOString() }) });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async saveOrder(o) {
    const r = await db('pay_orders', { method: 'POST', body: JSON.stringify({ payment_id: o.paymentId, code: o.code, purchase: o.purchase, season: o.season, status: o.status }) });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async getOrder(paymentId) {
    const r = (
      await rows<{ payment_id: string; code: string; purchase: Order['purchase']; season: Order['season']; status: Order['status']; created_at: string }>(`pay_orders?payment_id=eq.${q(paymentId)}`)
    )[0];
    return r ? { paymentId: r.payment_id, code: r.code, purchase: r.purchase, season: r.season, status: r.status, at: Date.parse(r.created_at) } : null;
  },
  async claimOrder(paymentId) {
    const r = await db(`pay_orders?payment_id=eq.${q(paymentId)}&status=eq.ready`, { method: 'PATCH', body: JSON.stringify({ status: 'confirming' }) }, 'return=representation');
    return r.ok && ((await r.json()) as unknown[]).length === 1;
  },
  async setOrderStatus(paymentId, status) {
    const r = await db(`pay_orders?payment_id=eq.${q(paymentId)}`, { method: 'PATCH', body: JSON.stringify({ status }) });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async takeCoupon(hash, now, use) {
    const at = new Date(now).toISOString();
    const r = await db(
      `pay_coupons?code_hash=eq.${q(hash)}&used_at=is.null&expires_at=gt.${q(at)}`,
      { method: 'PATCH', body: JSON.stringify({ used_at: at, used_by: use.code, used_item: use.item }) },
      'return=representation',
    );
    return r.ok && ((await r.json()) as unknown[]).length === 1;
  },
  async takeGift(paymentId, code) {
    const r = await db('rpc/pay_take_gift', { method: 'POST', body: JSON.stringify({ p_payment: paymentId, p_code: code }) }, '');
    if (!r.ok) throw new Error(`db ${r.status}`);
    const v = (await r.json()) as string | null;
    return typeof v === 'string' && v ? v : null;
  },
  async giftsOf(code) {
    const list = await rows<{ code_plain: string; used_at: string | null; expires_at: string; gift_payment_id: string }>(
      `pay_coupons?gift_to=eq.${q(code)}&select=code_plain,used_at,expires_at,gift_payment_id&order=gift_issued_at`,
    );
    // 기간이 지났거나 결제를 돌려받아 끝난 코드는 더 쓸 수 없으니 쓴 것으로 보인다
    return list.map((r) => ({ code: r.code_plain, used: !!r.used_at || Date.parse(r.expires_at) <= Date.now(), paymentId: r.gift_payment_id }));
  },
  async giftsLeft() {
    const r = await db('rpc/pay_gifts_left', { method: 'POST', body: '{}' }, '');
    if (!r.ok) throw new Error(`db ${r.status}`);
    return Number(await r.json()) || 0;
  },
  async couponState(hash, now) {
    const r = await db(`pay_coupons?code_hash=eq.${q(hash)}&select=used_at,expires_at`, {}, '');
    if (!r.ok) throw new Error(`db ${r.status}`);
    const [c] = (await r.json()) as { used_at: string | null; expires_at: string }[];
    if (!c) return 'none';
    if (c.used_at) return 'used';
    return Date.parse(c.expires_at) <= now ? 'expired' : 'ok';
  },
  async releaseCoupon(hash) {
    await db(`pay_coupons?code_hash=eq.${q(hash)}`, { method: 'PATCH', body: JSON.stringify({ used_at: null, used_by: null, used_item: null }) });
  },
};

const logins: LoginStore = {
  async loginOf(uid) {
    return (await rows<{ code: string }>(`pay_logins?uid=eq.${q(uid)}&select=code`))[0]?.code ?? null;
  },
  async claimLogin(uid, code) {
    const r = await db('pay_logins', { method: 'POST', body: JSON.stringify({ uid, code }) });
    if (r.status === 409) return false;
    if (!r.ok) throw new Error(`db ${r.status}`);
    return true;
  },
  async dropLogin(uid) {
    const r = await db(`pay_logins?uid=eq.${q(uid)}`, { method: 'DELETE' });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async profileOf(uid) {
    return (await rows<{ data: string }>(`pay_profiles?uid=eq.${q(uid)}&select=data`))[0]?.data ?? null;
  },
  async saveProfile(uid, blob, now) {
    const r = await db(
      'pay_profiles?on_conflict=uid',
      { method: 'POST', body: JSON.stringify({ uid, data: blob, updated_at: new Date(now).toISOString() }) },
      'resolution=merge-duplicates,return=minimal',
    );
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
  async dropProfile(uid) {
    const r = await db(`pay_profiles?uid=eq.${q(uid)}`, { method: 'DELETE' });
    if (!r.ok) throw new Error(`db ${r.status}`);
  },
};

/** 카카오 로그인 — 인가 코드를 회원 번호로 바꾼다. 받은 카카오 토큰은 저장하지 않고 바로 버린다 */
const kakao: Kakao = {
  async userId(code, redirectUri) {
    // 돌아올 주소는 우리 사이트여야 한다 (카카오 콘솔에 등록한 주소와도 같아야 카카오가 받아 준다)
    let origin = '';
    try {
      origin = new URL(redirectUri).origin;
    } catch {
      return null;
    }
    if (!ORIGINS.includes(origin) || !env('KAKAO_REST_KEY')) return null;
    const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: env('KAKAO_REST_KEY'), redirect_uri: redirectUri, code });
    if (env('KAKAO_CLIENT_SECRET')) form.set('client_secret', env('KAKAO_CLIENT_SECRET'));
    const t = await fetch('https://kauth.kakao.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: form });
    if (!t.ok) return null;
    const { access_token } = (await t.json()) as { access_token?: string };
    if (!access_token) return null;
    const u = await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: `Bearer ${access_token}` } });
    if (!u.ok) return null;
    const { id } = (await u.json()) as { id?: number | string };
    return id ? String(id) : null;
  },
};

const PORTONE = 'https://api.portone.io';
const portone = (path: string, init: RequestInit = {}) =>
  fetch(`${PORTONE}${path}`, { ...init, headers: { Authorization: `PortOne ${env('PORTONE_API_SECRET')}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });

const gateway: Gateway = {
  allowTest: env('PAY_ALLOW_TEST') === '1',
  async getPayment(paymentId) {
    const r = await portone(`/payments/${q(paymentId)}`);
    if (!r.ok) return { status: `HTTP_${r.status}`, total: -1, currency: '', why: (await r.text().catch(() => '')).slice(0, 200) };
    const p = (await r.json()) as {
      status?: string;
      amount?: { total?: number };
      currency?: string;
      channel?: { type?: string };
      paidAt?: string;
      failure?: { reason?: string; pgCode?: string; pgMessage?: string };
    };
    const f = p.failure;
    const why = f ? [f.pgCode, f.pgMessage, f.reason].filter(Boolean).join(' ').slice(0, 200) : '';
    const paidAt = p.paidAt ? Date.parse(p.paidAt) : NaN;
    return {
      status: p.status ?? '',
      total: p.amount?.total ?? -1,
      currency: p.currency ?? '',
      ...(p.channel?.type === 'TEST' ? { test: true } : {}),
      ...(why ? { why } : {}),
      ...(Number.isFinite(paidAt) ? { paidAt } : {}),
    };
  },
  async cancel(paymentId, amount, reason) {
    const r = await portone(`/payments/${q(paymentId)}/cancel`, { method: 'POST', body: JSON.stringify({ reason, ...(amount ? { amount } : {}) }) });
    if (!r.ok) throw new Error(`cancel ${r.status}`);
  },
  async approve(paymentId, token, amount) {
    const r = await portone(`/payments/${q(paymentId)}/confirm`, { method: 'POST', body: JSON.stringify({ paymentToken: token, totalAmount: amount, currency: 'KRW' }) });
    if (!r.ok) throw new Error(`approve ${r.status} ${(await r.text().catch(() => '')).slice(0, 160)}`);
  },
};

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('Origin') ?? '';
  // 시험용: 같은 와이파이의 휴대폰에서 개발 서버(컴퓨터 주소:5173)로 들어온 것도 받는다. 주소를 아는 것만으로는 아무것도 못 한다(결제는 포트원에 다시 확인).
  const lan = /^http:\/\/(192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}):5173$/.test(o);
  return ORIGINS.includes(o) || lan ? { 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' } : {};
}

Deno.serve(async (req) => {
  const head = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: head });
  if (req.method !== 'POST') return new Response('', { status: 405 });
  const route = new URL(req.url).pathname.split('/').pop();
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const now = Date.now();
  try {
    let out: Record<string, unknown>;
    if (route === 'account') out = await createAccount(store);
    else if (route === 'purchases') out = await listPurchases(store, body.code);
    else if (route === 'prepare') out = await prepare(store, body, now);
    else if (route === 'confirm') out = await confirm(store, gateway, body.paymentId, now, body.paymentToken);
    else if (route === 'redeem') out = await redeem(store, gateway, body);
    else if (route === 'coupon') out = await useCoupon(store, body, now);
    else if (route === 'event') out = await eventInfo(store);
    else if (route === 'gift') out = await claimGift(store, body);
    else if (route === 'login') out = await login({ store, logins, gw: gateway, kakao, secret: env('LOGIN_SECRET') }, body, now);
    else if (route === 'me') out = await me({ store, logins, secret: env('LOGIN_SECRET') }, body, now);
    else if (route === 'profile') out = await setProfile({ logins, secret: env('LOGIN_SECRET') }, body, now);
    else if (route === 'leave') out = await leave({ logins, secret: env('LOGIN_SECRET') }, body, now);
    else if (route === 'webhook') {
      const data = body.data as { paymentId?: unknown } | undefined;
      // 웹훅에는 성공 여부만 답한다 (구매 코드·선물 코드는 손님 화면에만)
      out = data?.paymentId ? { ok: (await confirm(store, gateway, data.paymentId, now)).ok } : { ok: true };
    } else return new Response('', { status: 404, headers: head });
    return new Response(JSON.stringify(out), { headers: { ...head, 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(route, e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ ok: false, reason: 'server' }), { status: 500, headers: { ...head, 'Content-Type': 'application/json' } });
  }
});
