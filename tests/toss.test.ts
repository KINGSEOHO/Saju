import { describe, expect, it } from 'vitest';
import { PRICES } from '../src/config/plans.ts';
import { TOSS, TOSS_SKU } from '../src/config/toss.ts';
import { skuOf } from '../src/lib/tossApi.ts';

describe('토스 미니앱 스위치', () => {
  it('웹사이트 빌드에서는 꺼져 있고 값도 그대로예요', () => {
    expect(TOSS).toBe(false);
    expect(PRICES).toEqual({ concern: 3900, year: 6900, all: 19900, partner: 4900, first: 1900, cards: 2900 });
  });

  it('살 것마다 맞는 인앱 상품으로 이어져요 (무료로 여는 것은 상품이 없어요)', () => {
    expect(skuOf({ kind: 'one', item: 'career' })).toBe(TOSS_SKU.concern);
    expect(skuOf({ kind: 'one', item: 'year' })).toBe(TOSS_SKU.year);
    expect(skuOf({ kind: 'all', item: 'year' })).toBe(TOSS_SKU.all);
    expect(skuOf({ kind: 'partner', item: 'match' })).toBe(TOSS_SKU.partner);
    expect(skuOf({ kind: 'free', item: 'career' })).toBeNull();
  });
});
