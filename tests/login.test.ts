import { describe, expect, it } from 'vitest';
import type { Gateway, Store, StoredPurchase } from '../server/pay/core.ts';
import { leave, login, me, readToken, seal, setProfile, signToken, unseal, type Kakao, type LoginStore } from '../server/pay/login.ts';

const SECRET = 'test-secret';
const NOW = Date.UTC(2026, 11, 16);
const URI = 'https://mgsaju.io.kr/';

function world() {
  const accounts = new Set<string>();
  const alias = new Map<string, string>();
  const rows = new Map<string, StoredPurchase[]>();
  const cancelled: [string, number | null][] = [];
  const store = {
    async createAccount(code: string) {
      if (accounts.has(code)) return false;
      accounts.add(code);
      return true;
    },
    hasAccount: async (code: string) => accounts.has(code),
    aliasOf: async (code: string) => alias.get(code) ?? null,
    async claimAlias(from: string, to: string) {
      if (alias.has(from)) return false;
      alias.set(from, to);
      return true;
    },
    dropAlias: async (from: string) => void alias.delete(from),
    purchases: async (code: string) => [...(rows.get(code) ?? [])],
    async movePurchases(from: string, to: string) {
      const moved = rows.get(from) ?? [];
      rows.set(to, [...(rows.get(to) ?? []), ...moved]);
      rows.delete(from);
      return moved;
    },
    moveGifts: async () => undefined,
    voidGift: async () => undefined,
    raiseRefund: async () => undefined,
    giftUsed: async () => false,
  } as unknown as Store;
  const linkOf = new Map<string, string>();
  const profiles = new Map<string, string>();
  const logins: LoginStore = {
    loginOf: async (uid) => linkOf.get(uid) ?? null,
    async claimLogin(uid, code) {
      if (linkOf.has(uid)) return false;
      linkOf.set(uid, code);
      return true;
    },
    dropLogin: async (uid) => void linkOf.delete(uid),
    profileOf: async (uid) => profiles.get(uid) ?? null,
    saveProfile: async (uid, blob) => void profiles.set(uid, blob),
    dropProfile: async (uid) => void profiles.delete(uid),
  };
  const gw: Gateway = { getPayment: async () => null, cancel: async (id, amt) => void cancelled.push([id, amt]) };
  // 인가 코드 'k-123' → 카카오 회원 번호 '123'
  const kakao: Kakao = { userId: async (code) => (code.startsWith('k-') ? code.slice(2) : null) };
  const d = { store, logins, gw, kakao, secret: SECRET };
  const buy = (code: string, p: Partial<StoredPurchase>) => rows.set(code, [...(rows.get(code) ?? []), { kind: 'one', item: 'career', target: 'k01', amount: 3900, at: NOW, ...p } as StoredPurchase]);
  return { d, accounts, rows, linkOf, profiles, cancelled, buy };
}

describe('카카오 로그인 — 구매 코드를 카카오 계정에 잇는다', () => {
  it('처음 로그인하면 이 기기의 구매 코드를 잇고, 다른 기기에서는 그 코드를 돌려준다', async () => {
    const w = world();
    w.accounts.add('MG-AAAA-AAAA');
    w.buy('MG-AAAA-AAAA', { paymentId: 'p1' });
    const a = await login(w.d, { kakaoCode: 'k-1', redirectUri: URI, code: 'MG-AAAA-AAAA' }, NOW);
    expect(a).toMatchObject({ ok: true, code: 'MG-AAAA-AAAA', fresh: true, count: 1 });
    // 구매 코드가 없는 새 기기
    const b = await login(w.d, { kakaoCode: 'k-1', redirectUri: URI }, NOW);
    expect(b).toMatchObject({ ok: true, code: 'MG-AAAA-AAAA', fresh: false, count: 1 });
  });

  it('구매 코드가 없는 기기에서 처음 로그인하면 새 코드를 만들어 잇는다', async () => {
    const w = world();
    const a = await login(w.d, { kakaoCode: 'k-2', redirectUri: URI }, NOW);
    expect(a.ok).toBe(true);
    expect(w.accounts.has(a.code as string)).toBe(true);
    expect((await login(w.d, { kakaoCode: 'k-2', redirectUri: URI }, NOW)).code).toBe(a.code);
  });

  it('다른 기기에서 따로 산 것이 있으면 합치고, 겹쳐 낸 돈은 돌려준다', async () => {
    const w = world();
    w.accounts.add('MG-AAAA-AAAA').add('MG-BBBB-BBBB');
    w.buy('MG-AAAA-AAAA', { paymentId: 'p1' });
    await login(w.d, { kakaoCode: 'k-3', redirectUri: URI, code: 'MG-AAAA-AAAA' }, NOW);
    // 두 번째 기기에서 같은 리포트를 또 샀다
    w.buy('MG-BBBB-BBBB', { paymentId: 'p2' });
    const r = await login(w.d, { kakaoCode: 'k-3', redirectUri: URI, code: 'MG-BBBB-BBBB' }, NOW);
    expect(r).toMatchObject({ ok: true, code: 'MG-AAAA-AAAA', merged: 1, refund: 3900, count: 2 });
    expect(w.cancelled).toEqual([['p2', 3900]]);
  });

  it('산 것이 없는 기기의 빈 코드는 합치지 않고 그냥 바꾼다', async () => {
    const w = world();
    w.accounts.add('MG-AAAA-AAAA').add('MG-CCCC-CCCC');
    await login(w.d, { kakaoCode: 'k-4', redirectUri: URI, code: 'MG-AAAA-AAAA' }, NOW);
    const r = await login(w.d, { kakaoCode: 'k-4', redirectUri: URI, code: 'MG-CCCC-CCCC' }, NOW);
    expect(r).toMatchObject({ ok: true, code: 'MG-AAAA-AAAA' });
    expect(r.merged).toBeUndefined();
  });

  it('카카오가 받아 주지 않은 코드나 비밀값이 없는 서버는 로그인시키지 않는다', async () => {
    const w = world();
    expect(await login(w.d, { kakaoCode: 'x', redirectUri: URI }, NOW)).toMatchObject({ ok: false, reason: 'kakao' });
    expect(await login({ ...w.d, secret: '' }, { kakaoCode: 'k-1', redirectUri: URI }, NOW)).toMatchObject({ ok: false, reason: 'off' });
  });

  it('카카오 회원 번호는 그대로 저장하지 않는다', async () => {
    const w = world();
    await login(w.d, { kakaoCode: 'k-987654321', redirectUri: URI }, NOW);
    expect([...w.linkOf.keys()].join()).not.toContain('987654321');
  });
});

describe('로그인 표', () => {
  it('고치거나 기간이 지나면 받지 않는다', async () => {
    const t = await signToken(SECRET, 'u1', NOW + 1000);
    expect(await readToken(SECRET, t, NOW)).toBe('u1');
    expect(await readToken(SECRET, t, NOW + 2000)).toBeNull();
    expect(await readToken(SECRET, t.replace('u1', 'u2'), NOW)).toBeNull();
    expect(await readToken('other', t, NOW)).toBeNull();
    expect(await readToken(SECRET, `u1.${NOW + 9999}.${t.split('.')[2]}`, NOW)).toBeNull();
  });
});

describe('내 사주 저장 — 동의했을 때만, 암호화해서', () => {
  const HASH = '#/r?g=f&y=1990&m=5&d=15';
  it('동의 없이는 저장하지 않고, 저장한 것은 암호화돼 있으며 다시 로그인하면 돌려준다', async () => {
    const w = world();
    const a = await login(w.d, { kakaoCode: 'k-5', redirectUri: URI }, NOW);
    expect(await setProfile(w.d, { token: a.token, profile: HASH }, NOW)).toMatchObject({ ok: false, reason: 'agree' });
    expect(w.profiles.size).toBe(0);
    expect(await setProfile(w.d, { token: a.token, profile: HASH, agree: true }, NOW)).toEqual({ ok: true });
    expect([...w.profiles.values()][0]).not.toContain('1990');
    expect((await me(w.d, { token: a.token }, NOW)).profile).toBe(HASH);
    expect((await login(w.d, { kakaoCode: 'k-5', redirectUri: URI }, NOW)).profile).toBe(HASH);
  });

  it('결과 주소가 아닌 것은 받지 않는다', async () => {
    const w = world();
    const a = await login(w.d, { kakaoCode: 'k-6', redirectUri: URI }, NOW);
    for (const bad of ['hello', '#/r?' + 'a'.repeat(1300), '#/r?x=<script>', 123])
      expect(await setProfile(w.d, { token: a.token, profile: bad, agree: true }, NOW)).toMatchObject({ ok: false, reason: 'bad' });
  });

  it('지우기와 탈퇴 — 탈퇴하면 이어 둔 것과 저장한 사주가 사라지고 로그인 표도 더 통하지 않는다', async () => {
    const w = world();
    const a = await login(w.d, { kakaoCode: 'k-7', redirectUri: URI }, NOW);
    await setProfile(w.d, { token: a.token, profile: HASH, agree: true }, NOW);
    expect(await setProfile(w.d, { token: a.token, profile: null }, NOW)).toEqual({ ok: true });
    expect(w.profiles.size).toBe(0);
    await setProfile(w.d, { token: a.token, profile: HASH, agree: true }, NOW);
    expect(await leave(w.d, { token: a.token }, NOW)).toEqual({ ok: true });
    expect(w.profiles.size).toBe(0);
    expect(w.linkOf.size).toBe(0);
    expect(await me(w.d, { token: a.token }, NOW)).toMatchObject({ ok: false, reason: 'login' });
    // 구매 코드는 그대로 남는다
    expect(w.accounts.has(a.code as string)).toBe(true);
  });

  it('암호화한 글자는 다른 비밀값으로 풀리지 않는다', async () => {
    const blob = await seal(SECRET, HASH);
    expect(await unseal(SECRET, blob)).toBe(HASH);
    expect(await unseal('other', blob)).toBeNull();
  });
});
