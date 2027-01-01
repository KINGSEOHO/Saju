/**
 * 횟수 제한(server/pay/rate.ts) — 같은 곳에서 10분 동안 부를 수 있는 횟수.
 * IP를 그대로 남기지 않고, 세는 곳이 고장 나면 막지 않는다(결제가 이것 때문에 막히면 안 된다).
 */
import { describe, expect, it } from 'vitest';
import { clientIp, RATE_LIMITS, RATE_WINDOW, rateCheck, rateKey, type RateStore } from '../server/pay/rate.ts';

function memRate() {
  const counts = new Map<string, number>();
  const rs: RateStore = {
    async hit(key, win) {
      const k = `${key}|${win}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
      return counts.get(k) as number;
    },
  };
  return { rs, counts };
}

const NOW = Date.UTC(2027, 0, 1);
const SALT = 'test-salt';

describe('횟수 제한', () => {
  it('한도까지는 받고, 넘으면 막고, 다음 구간에는 다시 받는다', async () => {
    const { rs } = memRate();
    const max = RATE_LIMITS.coupon[1];
    for (let i = 0; i < max; i++) expect(await rateCheck(rs, SALT, 'coupon', '203.0.113.7', NOW)).toBe('ok');
    expect(await rateCheck(rs, SALT, 'coupon', '203.0.113.7', NOW)).toBe('limited');
    // 다른 곳에서 온 요청·다른 주소 묶음은 따로 센다
    expect(await rateCheck(rs, SALT, 'coupon', '203.0.113.8', NOW)).toBe('ok');
    expect(await rateCheck(rs, SALT, 'purchases', '203.0.113.7', NOW)).toBe('ok');
    expect(await rateCheck(rs, SALT, 'coupon', '203.0.113.7', NOW + RATE_WINDOW)).toBe('ok');
  });

  it('코드를 넣어 보는 곳이 읽기만 하는 곳보다 훨씬 빡빡하다', () => {
    for (const r of ['coupon', 'redeem', 'gift']) expect(RATE_LIMITS[r][1] * 10).toBeLessThanOrEqual(RATE_LIMITS.purchases[1]);
    for (const r of ['account', 'prepare']) expect(RATE_LIMITS[r][1]).toBeLessThan(RATE_LIMITS.purchases[1]);
    // 결제 확인 함수의 주소는 모두 한도가 있다
    for (const r of ['account', 'purchases', 'prepare', 'confirm', 'redeem', 'coupon', 'event', 'gift', 'login', 'me', 'profile', 'leave', 'webhook']) expect(RATE_LIMITS[r]).toBeTruthy();
  });

  it('세는 곳이 고장 나거나 IP를 모르면 막지 않는다', async () => {
    const broken: RateStore = {
      hit: async () => {
        throw new Error('db 404');
      },
    };
    expect(await rateCheck(broken, SALT, 'prepare', '203.0.113.7', NOW)).toBe('open');
    expect(await rateCheck({ hit: async () => NaN }, SALT, 'prepare', '203.0.113.7', NOW)).toBe('open');
    const { rs, counts } = memRate();
    expect(await rateCheck(rs, SALT, 'prepare', null, NOW)).toBe('open');
    expect(await rateCheck(rs, SALT, 'nothing', '203.0.113.7', NOW)).toBe('open');
    expect(await rateCheck(rs, SALT, 'constructor', '203.0.113.7', NOW)).toBe('open');
    expect(counts.size).toBe(0);
  });

  it('IP는 그대로 남지 않는다 — 비밀값·구간과 섞은 암호값만', async () => {
    const { rs, counts } = memRate();
    await rateCheck(rs, SALT, 'account', '203.0.113.7', NOW);
    const [stored] = [...counts.keys()];
    expect(stored).not.toContain('203.0.113.7');
    const key = await rateKey(SALT, 'account', '203.0.113.7', 1);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    // 비밀값이 다르거나 구간이 바뀌면 같은 IP도 다른 값
    expect(await rateKey('other', 'account', '203.0.113.7', 1)).not.toBe(key);
    expect(await rateKey(SALT, 'account', '203.0.113.7', 2)).not.toBe(key);
    expect(await rateKey(SALT, 'account', '203.0.113.7', 1)).toBe(key);
  });

  it("'x-forwarded-for'의 첫 주소만 쓴다", () => {
    expect(clientIp('203.0.113.7, 10.0.0.1, 10.0.0.2')).toBe('203.0.113.7');
    expect(clientIp(' 2001:DB8::1 ')).toBe('2001:db8::1');
    expect(clientIp('')).toBeNull();
    expect(clientIp(null)).toBeNull();
    expect(clientIp('<script>, 1.2.3.4')).toBeNull();
  });
});
