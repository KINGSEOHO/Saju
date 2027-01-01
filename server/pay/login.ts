/**
 * 카카오 로그인 — 구매 코드를 외우지 않아도 되게, 카카오 계정에 구매 코드를 이어 둔다. 규칙만 여기, 저장소·카카오 호출은 supabase.ts.
 *
 *  - 카카오에서는 회원 번호 하나만 받는다(닉네임·이메일·생일은 받지 않는다). 그 번호도 그대로 두지 않고 비밀값으로 바꾼 값(uid)만 저장한다.
 *  - 처음 로그인하면 이 기기의 구매 코드를 그 카카오 계정에 잇는다. 다른 기기에서 로그인하면 이어 둔 코드를 돌려준다.
 *    그 기기에서 따로 산 것이 있으면 구매 코드를 넣을 때와 똑같이 합친다(redeem — 겹쳐 낸 돈은 환불).
 *  - '내 사주 저장'은 손님이 따로 동의하고 눌렀을 때만. 결과 주소(#/r?…) 하나를 암호화해 저장하고, 언제든 지울 수 있다.
 *  - 탈퇴하면 이어 둔 것과 저장한 사주를 지운다. 구매 기록은 구매 코드로 계속 열 수 있다.
 */
import { normalizeCode } from '../../src/lib/code.ts';
import { createAccount, redeem, resolve, type ApiResult, type Gateway, type Store } from './core.ts';

export interface LoginStore {
  /** 그 카카오 계정에 이어 둔 구매 코드 */
  loginOf(uid: string): Promise<string | null>;
  /** 처음 잇기 — 이미 이어 둔 코드가 있으면 false (동시에 두 번 로그인해도 하나만) */
  claimLogin(uid: string, code: string): Promise<boolean>;
  dropLogin(uid: string): Promise<void>;
  /** 저장한 내 사주 (암호화한 글자) */
  profileOf(uid: string): Promise<string | null>;
  saveProfile(uid: string, blob: string, now: number): Promise<void>;
  dropProfile(uid: string): Promise<void>;
}

export interface Kakao {
  /** 인가 코드를 카카오 회원 번호로 바꾼다 (실패하면 null) */
  userId(code: string, redirectUri: string): Promise<string | null>;
}

/** 로그인 유지 기간 — 지나면 카카오로 다시 로그인한다 */
export const LOGIN_TTL = 180 * 86400_000;
/** 저장하는 결과 주소의 최대 길이 */
const MAX_PROFILE = 1200;

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf as ArrayBuffer)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}

/** 카카오 회원 번호 → 우리가 저장하는 값 (비밀값 없이는 되돌릴 수 없다) */
export const uidOf = (secret: string, kakaoId: string) => hmac(secret, `kakao|${kakaoId}`);

export async function signToken(secret: string, uid: string, exp: number): Promise<string> {
  return `${uid}.${exp}.${await hmac(secret, `token|${uid}.${exp}`)}`;
}

/** 로그인 표를 확인하고 uid를 돌려준다 (고쳤거나 기간이 지났으면 null) */
export async function readToken(secret: string, raw: unknown, now: number): Promise<string | null> {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const [uid, exp, sig] = raw.split('.');
  if (!uid || !sig || !/^\d+$/.test(exp ?? '') || Number(exp) <= now) return null;
  const want = await hmac(secret, `token|${uid}.${exp}`);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? uid : null;
}

async function aesKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(`profile|${secret}`)), 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(secret: string, text: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64(iv)}.${b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(secret), enc.encode(text)))}`;
}
export async function unseal(secret: string, blob: string | null): Promise<string | null> {
  if (!blob) return null;
  try {
    const [iv, data] = blob.split('.');
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(secret), unb64(data)));
  } catch {
    return null;
  }
}

/** 저장할 수 있는 모양인지 — 결과 주소(#/r?…)만 받는다 */
const cleanProfile = (raw: unknown): string | null => (typeof raw === 'string' && raw.startsWith('#/r?') && raw.length <= MAX_PROFILE && !/[\s<>"'`]/.test(raw) ? raw : null);

export interface LoginDeps {
  store: Store;
  logins: LoginStore;
  gw: Gateway;
  kakao: Kakao;
  /** 함수 비밀값 LOGIN_SECRET — 없으면 로그인을 받지 않는다 */
  secret: string;
}

/** 카카오에서 돌아온 인가 코드로 로그인한다. body.code: 이 기기의 구매 코드 (있으면 잇거나 합친다) */
export async function login(d: LoginDeps, body: { kakaoCode?: unknown; redirectUri?: unknown; code?: unknown }, now: number): Promise<ApiResult> {
  if (!d.secret) return { ok: false, reason: 'off' };
  if (typeof body.kakaoCode !== 'string' || !body.kakaoCode || body.kakaoCode.length > 600 || typeof body.redirectUri !== 'string' || body.redirectUri.length > 200)
    return { ok: false, reason: 'bad' };
  const kakaoId = await d.kakao.userId(body.kakaoCode, body.redirectUri);
  if (!kakaoId) return { ok: false, reason: 'kakao' };
  const uid = await uidOf(d.secret, kakaoId);

  const own = typeof body.code === 'string' ? normalizeCode(body.code) : null;
  const mine = own && (await d.store.hasAccount(own)) ? await resolve(d.store, own) : null;

  let linked = await d.logins.loginOf(uid);
  let fresh = false;
  if (!linked) {
    // 처음 로그인 — 이 기기의 구매 코드를 잇는다 (없으면 새로 만든다)
    let code = mine;
    if (!code) {
      const made = await createAccount(d.store);
      if (!made.ok || typeof made.code !== 'string') return { ok: false, reason: 'busy' };
      code = made.code;
    }
    if (await d.logins.claimLogin(uid, code)) {
      linked = code;
      fresh = true;
    } else linked = await d.logins.loginOf(uid);
    if (!linked) return { ok: false, reason: 'busy' };
  }

  let code = await resolve(d.store, linked);
  let merged = 0;
  let refund = 0;
  // 이 기기에서 따로 산 것이 있으면 카카오에 이어 둔 코드로 합친다 (빈 계정은 합칠 것이 없어 그냥 바꾼다)
  if (mine && mine !== code && (await d.store.purchases(mine)).length) {
    const r = await redeem(d.store, d.gw, { code: mine, target: code }, now);
    // promo: 두 코드 모두 할인 코드로 산 결제가 있어 합치지 못한다 — 합치지 않은 채 로그인시키면 이 기기의 기록이 화면에서 사라지므로 로그인도 하지 않는다
    if (!r.ok) return { ok: false, reason: r.reason === 'promo' ? 'promo' : 'busy' };
    if (typeof r.code === 'string') code = r.code;
    merged = Number(r.merged ?? 0);
    refund = Number(r.refund ?? 0);
  }
  const exp = now + LOGIN_TTL;
  const profile = await unseal(d.secret, await d.logins.profileOf(uid));
  const count = (await d.store.purchases(code)).length;
  return { ok: true, code, token: await signToken(d.secret, uid, exp), exp, fresh, count, ...(merged ? { merged } : {}), ...(refund ? { refund } : {}), ...(profile ? { profile } : {}) };
}

/** 로그인해 둔 기기가 다시 물을 때 — 이어 둔 코드와 저장한 사주 */
export async function me(d: Pick<LoginDeps, 'store' | 'logins' | 'secret'>, body: { token?: unknown }, now: number): Promise<ApiResult> {
  const uid = d.secret ? await readToken(d.secret, body.token, now) : null;
  const linked = uid ? await d.logins.loginOf(uid) : null;
  if (!uid || !linked) return { ok: false, reason: 'login' };
  const profile = await unseal(d.secret, await d.logins.profileOf(uid));
  return { ok: true, code: await resolve(d.store, linked), ...(profile ? { profile } : {}) };
}

/** 내 사주 저장·지우기 — 저장은 손님이 동의(agree)했을 때만. profile이 null이면 지운다 */
export async function setProfile(d: Pick<LoginDeps, 'logins' | 'secret'>, body: { token?: unknown; profile?: unknown; agree?: unknown }, now: number): Promise<ApiResult> {
  const uid = d.secret ? await readToken(d.secret, body.token, now) : null;
  if (!uid || !(await d.logins.loginOf(uid))) return { ok: false, reason: 'login' };
  if (body.profile === null) {
    await d.logins.dropProfile(uid);
    return { ok: true };
  }
  const profile = cleanProfile(body.profile);
  if (!profile) return { ok: false, reason: 'bad' };
  if (body.agree !== true) return { ok: false, reason: 'agree' };
  await d.logins.saveProfile(uid, await seal(d.secret, profile), now);
  return { ok: true };
}

/** 탈퇴 — 이어 둔 것과 저장한 사주를 지운다. 구매 기록은 남고 구매 코드로 계속 연다 */
export async function leave(d: Pick<LoginDeps, 'logins' | 'secret'>, body: { token?: unknown }, now: number): Promise<ApiResult> {
  const uid = d.secret ? await readToken(d.secret, body.token, now) : null;
  if (!uid) return { ok: false, reason: 'login' };
  await d.logins.dropProfile(uid);
  await d.logins.dropLogin(uid);
  return { ok: true };
}
