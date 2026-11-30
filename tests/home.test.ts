import { describe, expect, it } from 'vitest';
import { ipchunMs } from '../src/engine/pillars.ts';

describe('첫 화면 입춘 D-day', () => {
  it('2027년 입춘 시각이 엔진 값과 같다 (분 단위)', () => {
    const IPCHUN_2027 = Date.UTC(2027, 1, 4, 1, 46);
    expect(Math.abs(ipchunMs(2027) - IPCHUN_2027)).toBeLessThan(60_000);
  });
});
