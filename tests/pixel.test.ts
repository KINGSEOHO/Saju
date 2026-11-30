import { describe, expect, it } from 'vitest';
import { pixelUrl } from '../src/lib/pixel.ts';

describe('메타 픽셀', () => {
  it('정해진 단계만 메타 표준 이벤트로 보낸다', () => {
    expect(pixelUrl('1234567890', 'visit', {}, 'https://mgsaju.io.kr/', 1)).toContain('ev=PageView');
    expect(pixelUrl('1234567890', 'paid', { item: 'year', amount: 6900 }, 'https://mgsaju.io.kr/', 1)).toContain('ev=Purchase');
    expect(pixelUrl('1234567890', 'concern_open', {}, 'https://mgsaju.io.kr/', 1)).toBeNull();
    expect(pixelUrl('', 'visit', {}, 'https://mgsaju.io.kr/', 1)).toBeNull();
    expect(pixelUrl('abc', 'visit', {}, 'https://mgsaju.io.kr/', 1)).toBeNull();
  });

  it('결제 금액은 원화로, 생년월일 같은 값은 들어갈 자리가 없다', () => {
    const u = new URL(pixelUrl('1234567890', 'paid', { item: 'career', offer: 'one', amount: 3900, dayStem: 3 }, 'https://mgsaju.io.kr/', 1)!);
    expect(u.searchParams.get('cd[value]')).toBe('3900');
    expect(u.searchParams.get('cd[currency]')).toBe('KRW');
    expect(u.searchParams.get('cd[content_ids]')).toBe('["career"]');
    expect([...u.searchParams.keys()].sort()).toEqual(['cd[content_ids]', 'cd[content_type]', 'cd[currency]', 'cd[value]', 'dl', 'ev', 'id', 'if', 'rl', 'ts']);
  });

  it('주소는 받은 그대로만 쓴다 — 부르는 쪽이 해시를 뺀 주소를 넘긴다', () => {
    const u = new URL(pixelUrl('1234567890', 'visit', {}, 'https://mgsaju.io.kr/', 1)!);
    expect(u.searchParams.get('dl')).toBe('https://mgsaju.io.kr/');
  });
});
