/**
 * 결제 보강(2027-01) — 이용권 계산 쪽 규칙.
 *  - 겹쳐 낸 돈(overpaid)은 목록의 순서와 상관없이 같고, 출시 규칙(차액 결제 끔)에서는 같은 것을 두 번 산 것만 돌려준다.
 *  - 전액 환불한 결제는 아무것도 열지 않는다.
 *  - 고민 4개가 무료 코드로 다 열린 사람에게 묶음(19,900원)을 권하지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { PRICES } from '../src/config/plans.ts';
import { checkPurchase, concernOffers, entOf, isOpen, overpaid, partnerOpen, type Purchase, type SeasonKey } from '../src/lib/entitlements.ts';

const S = 'k1a';
const Y27: SeasonKey = { year: 2027, title: '2027 신년운세' };
const one = (item: Purchase['item'], at: number, amount = item === 'year' ? PRICES.year : PRICES.concern, year = 2027): Purchase => ({ kind: 'one', item, target: S, amount, at, year });
const all = (at: number, year = 2027, amount = PRICES.all): Purchase => ({ kind: 'all', item: 'career', target: S, amount, at, year });
const free = (item: Purchase['item'], at = 0): Purchase => ({ kind: 'free', item, target: S, amount: 0, at });

/** 목록의 모든 순서 */
function orders<T>(list: T[]): T[][] {
  if (list.length <= 1) return [list];
  return list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest]));
}

describe('겹쳐 낸 돈 — 목록의 순서와 상관없이 같다', () => {
  it('고민 4개와 신년운세를 하나씩 정가로 샀으면 어떤 순서로 사도 돌려줄 돈이 없다', () => {
    const items: Purchase['item'][] = ['career', 'love', 'money', 'exam', 'year'];
    // 산 순서를 모두 바꿔 본다 (신년운세를 맨 먼저 산 경우와 맨 나중에 산 경우가 달랐다)
    for (const seq of orders(items)) {
      const list = seq.map((item, n) => one(item, n + 1));
      expect(overpaid(list)).toEqual([0, 0, 0, 0, 0]);
    }
  });

  it('같은 기록이면 목록에 놓인 순서를 바꿔도 기록마다 돌려줄 돈이 같다 (산 시각이 같은 기록이 섞여 있어도)', () => {
    const list: Purchase[] = [
      one('career', 5),
      one('career', 5, 1950),
      one('love', 3),
      all(5),
      one('year', 1),
      { kind: 'partner', item: 'match', target: `${S}>k2b`, amount: PRICES.partner, at: 2 },
      { kind: 'partner', item: 'match', target: `${S}>k2b`, amount: PRICES.partner, at: 9 },
      { kind: 'cards', item: 'cards', target: S, amount: PRICES.cards, at: 4 },
    ];
    const base = overpaid(list);
    const want = new Map(list.map((p, i) => [p, base[i]]));
    for (let n = 0; n < 200; n++) {
      const mixed = [...list].sort(() => Math.random() - 0.5);
      const got = overpaid(mixed);
      mixed.forEach((p, i) => expect(got[i]).toBe(want.get(p)));
    }
    // 묶음은 그대로, 묶음에 든 하나씩 산 결제·두 번째 궁합·(먼저 산 것이 있어 이미 열려 있던) 카드를 돌려준다
    expect(base).toEqual([3900, 1950, 3900, 0, 6900, 0, 4900, 2900]);
  });

  it('같은 것을 두 번 산 것만 돌려준다 — 나중 결제를', () => {
    expect(overpaid([one('career', 2), one('career', 1)])).toEqual([3900, 0]);
    expect(overpaid([one('year', 1), one('year', 2)])).toEqual([0, 6900]);
    // 해가 다른 신년운세는 다른 상품이다
    expect(overpaid([one('year', 1, PRICES.year, 2027), one('year', 2, PRICES.year, 2028)])).toEqual([0, 0]);
    // 묶음 뒤에 산 고민·그해 신년운세는 이미 열려 있던 것
    expect(overpaid([all(1), one('money', 2), one('year', 3)])).toEqual([0, 3900, 6900]);
    // 같은 해 묶음 두 번은 나중 것을 전부, 다음 해 묶음은 그해 신년운세 값만 남긴다
    expect(overpaid([all(1), all(2)])).toEqual([0, PRICES.all]);
    expect(overpaid([all(1, 2027), all(2, 2028)])).toEqual([0, PRICES.all - PRICES.year]);
    // 다른 해 신년운세를 하나 산 뒤의 묶음은 겹치지 않는다
    expect(overpaid([one('year', 1, PRICES.year, 2026), all(2, 2027)])).toEqual([0, 0]);
  });

  it('돌려준 뒤 다시 셈하면 더 돌려줄 것이 없고, 열려 있던 것은 그대로 열려 있다', () => {
    const list = [one('career', 1), one('love', 2), all(3), one('exam', 4)];
    const back = overpaid(list);
    expect(back).toEqual([3900, 3900, 0, 3900]);
    const after = list.map((p, i) => ({ ...p, refunded: back[i] }));
    expect(overpaid(after)).toEqual([0, 0, 0, 0]);
    const e = entOf(after, S, Y27);
    for (const id of ['career', 'love', 'money', 'exam', 'year'] as const) expect(isOpen(e, id)).toBe(true);
    expect(e.cards).toBe(true);
  });
});

describe('전액 환불한 결제는 아무것도 열지 않는다', () => {
  it('고민·신년운세·묶음·궁합·카드 모두 — 일부만 돌려준 결제는 그대로 열려 있다', () => {
    const gone = (p: Purchase): Purchase => ({ ...p, refunded: p.amount });
    const pair: Purchase = { kind: 'partner', item: 'match', target: `${S}>k2b`, amount: PRICES.partner, at: 1 };
    const cards: Purchase = { kind: 'cards', item: 'cards', target: S, amount: PRICES.cards, at: 1 };
    const e = entOf([gone(one('career', 1)), gone(one('year', 1)), gone(pair), gone(cards)], S, Y27);
    expect(isOpen(e, 'career')).toBe(false);
    expect(isOpen(e, 'year')).toBe(false);
    expect(partnerOpen(e, 'k2b')).toBe(false);
    // '무엇이든 돈 내고 산 사람에게는 카드도 열린다'도 환불하면 닫힌다
    expect(e.cards).toBe(false);
    expect(entOf([gone(all(1))], S, Y27)).toMatchObject({ all: false, years: [], cards: false, spent: 0 });
    // 서버의 결제 직전 확인도 같은 셈 — 다시 살 수 있다
    expect(checkPurchase([gone(one('career', 1))], one('career', 0), Y27)).toBe('ok');
    const part = entOf([{ ...one('year', 1), refunded: 3000 }], S, Y27);
    expect(isOpen(part, 'year')).toBe(true);
    expect(part.cards).toBe(true);
    // 무료 코드로 연 기록(0원)은 환불과 상관없다
    expect(isOpen(entOf([free('love')], S, Y27), 'love')).toBe(true);
  });
});

describe('묶음(19,900원)은 고민이 하나라도 잠겨 있을 때만 권한다', () => {
  it('고민 4개를 무료 코드로 다 연 사람에게는 신년운세 하나만 보여 주고, 서버도 묶음 주문을 받지 않는다', () => {
    const list = [free('career'), free('love'), free('money'), free('exam')];
    const e = entOf(list, S, Y27);
    expect(concernOffers(e, 'year')).toMatchObject([{ kind: 'one', cost: PRICES.year }]);
    expect(checkPurchase(list, all(0), Y27)).toBe('price');
    expect(checkPurchase(list, one('year', 0), Y27)).toBe('ok');
    // 하나라도 잠겨 있으면 지금처럼 묶음도 함께 권한다
    const three = entOf(list.slice(0, 3), S, Y27);
    expect(concernOffers(three, 'year').map((o) => o.kind)).toContain('all');
    expect(concernOffers(three, 'exam').map((o) => o.kind)).toEqual(['one', 'all']);
    expect(checkPurchase(list.slice(0, 3), all(0), Y27)).toBe('ok');
  });
});
