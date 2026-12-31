import { describe, expect, it } from 'vitest';
import { analyze, type BirthInput } from '../src/engine/index.ts';
import { NEXT_LIVE, nextOn, pickNext, type NextId } from '../src/lib/next.ts';
import { teaserOf } from '../src/report/concernList.ts';

const NOW = Date.UTC(2026, 11, 20);
const person = (year: number, month: number, day: number, gender: 'male' | 'female' = 'female') =>
  analyze({ gender, calendar: 'solar', year, month, day, hour: 9, minute: 0, longitude: 126.978, timeZone: 'Asia/Seoul' } as BirthInput, NOW);

describe("'카드 전부 열기' 다음 한 가지", () => {
  it('세 자리 모두 켜져 있어요 (2026-12-21 사용자 결정)', () => {
    expect(NEXT_LIVE).toEqual({ a: true, b: true, c: true });
    expect(nextOn('a') && nextOn('b') && nextOn('c')).toBe(true);
  });

  it('가장 큰 기운에 맞는 고민을 고르고, 까닭을 함께 말해요', () => {
    const seen = new Set<NextId>();
    for (let y = 1970; y < 2004; y++)
      for (const m of [1, 4, 7, 10]) {
        const a = person(y, m, 15, y % 2 ? 'male' : 'female');
        const pick = pickNext(a, () => false)!;
        seen.add(pick.id);
        const gp = a.elements.groupPercent;
        const top = Math.max(...Object.values(gp));
        if (pick.id === 'career') expect(gp['관성']).toBe(top);
        if (pick.id === 'money') expect(gp['재성']).toBe(top);
        if (pick.id !== 'year') expect(pick.why).toMatch(/요\.$/);
      }
    expect([...seen].sort()).toEqual(['career', 'love', 'money', 'year']);
  });

  it('이미 연 리포트는 권하지 않고, 다 열려 있으면 아무것도 권하지 않아요', () => {
    const a = person(1990, 5, 15);
    const first = pickNext(a, () => false)!.id;
    expect(pickNext(a, (id) => id === first)!.id).not.toBe(first);
    expect(pickNext(a, () => true)).toBeNull();
  });

  it('미성년자에게는 신년운세만 권해요', () => {
    const a = person(2012, 5, 15);
    expect(pickNext(a, () => false)!.id).toBe('year');
    expect(pickNext(a, (id) => id === 'year')).toBeNull();
  });

  it('보여 주는 답 한 줄은 답 자리가 빈칸이에요', () => {
    for (const id of ['career', 'money', 'love', 'year'] as const) expect(teaserOf(id, 2027)[0]).toMatch(/\[\?[월년]\]/);
  });
});

describe("카드 결제 상자의 '신년운세까지' 선택지", () => {
  it('스위치 하나로 켜고 꺼요 (2026-12-31 1주일 시험)', async () => {
    const { CARDS_YEAR_LIVE } = await import('../src/lib/next.ts');
    expect(typeof CARDS_YEAR_LIVE).toBe('boolean');
  });
  it('새 상품이 아니에요 — 지금 있는 신년운세 값과 카드 값의 차이만 말해요', async () => {
    const { PRICES } = await import('../src/config/plans.ts');
    expect(PRICES.year - PRICES.cards).toBe(4000);
  });
});
