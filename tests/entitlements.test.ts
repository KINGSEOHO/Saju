import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRICES } from '../src/config/plans.ts';
import { analyze, type BirthInput } from '../src/engine/index.ts';
import {
  checkPurchase,
  concernOffers,
  CORE_CONCERNS,
  entOf,
  isOpen,
  overpaid,
  PAID_CONCERNS,
  partnerKey,
  partnerOffers,
  partnerOpen,
  purchaseOf,
  sajuKey,
  shortKey,
  shortTarget,
  type Purchase,
  type SeasonKey,
} from '../src/lib/entitlements.ts';
import type { ConcernId } from '../src/report/concernList.ts';

/** 이 파일은 첫 결제 혜택·차액 결제를 켠 규칙을 검사한다 (승인 뒤 켤 때를 대비해 그대로 지킨다) */
const ON = { welcome: true, topup: true };

/**
 * 차액·혜택 계산 규칙은 묶음 가격을 9,900원으로 두고 검사한다 — 묶음 가격을 바꿔도 계산 규칙 자체는 같아서,
 * 숫자가 맞아떨어지게 짠 장면(몇백 원짜리 결제를 만들지 않는 경우 등)을 그대로 쓴다. 실제 가격은 '가격'·'출시 규칙'에서 본다.
 */
function withBundle9900() {
  const real = PRICES.all;
  beforeAll(() => void (PRICES.all = 9900));
  afterAll(() => void (PRICES.all = real));
}

const S = 'saju1';
const Y27: SeasonKey = { year: 2027, title: '2027 신년운세' };
const Y28: SeasonKey = { year: 2028, title: '2028 신년운세' };

function buy(list: Purchase[], id: ConcernId, kind: string, season = Y27) {
  const o = concernOffers(entOf(list, S, season), id, undefined, ON).find((x) => x.kind === kind);
  expect(o, `${id} ${kind}`).toBeTruthy();
  return { list: [...list, purchaseOf(o!, S, id, undefined, season.year)], o: o! };
}

describe('가격', () => {
  it('고민 하나 3,900원 · 신년운세 6,900원 · 전부 19,900원 · 궁합 상대 1명 4,900원 · 첫 결제 1,900원', () => {
    expect(PRICES).toEqual({ concern: 3900, year: 6900, all: 19900, partner: 4900, first: 1900, cards: 2900 });
    expect(PAID_CONCERNS).toEqual(['career', 'love', 'money', 'exam', 'year']);
    expect(CORE_CONCERNS).toEqual(['career', 'love', 'money', 'exam']);
  });

  it('무료로 통째로 열어 주는 고민은 없다 — 처음 선택지는 첫 결제 혜택(1,900원)과 전부 열기', () => {
    const career = concernOffers(entOf([], S, Y27), 'career', undefined, ON);
    expect(career.map((o) => o.label)).toEqual(['첫 결제 1,900원에 이 고민 열기', '19,900원에 전부 열기']);
    expect(career[0]).toMatchObject({ kind: 'one', cost: 1900, note: '처음 한 번만이에요 · 다음부터는 3,900원', promo: { name: '첫 결제 혜택', was: 3900 } });
    expect(career[1].note).toBe('2027 신년운세와 고민 4개가 모두 열려요 · 하나씩 사면 22,500원 · 궁합·재회는 따로예요.');
    expect(career.every((o) => o.cost > 0)).toBe(true);
    // 신년운세에서는 신년운세 하나를 주 버튼으로 (전부 열기와 차이가 커서)
    const year = concernOffers(entOf([], S, Y27), 'year', undefined, ON);
    expect(year.map((o) => o.label)).toEqual(['6,900원에 2027 신년운세 열기', '19,900원에 전부 열기']);
  });
});

describe('첫 결제 혜택', () => {
  withBundle9900();
  it('첫 결제 1,900원 → 연애 3,900원 더 → 나머지는 차액 4,100원 (몇백 원짜리 결제는 만들지 않는다)', () => {
    let r = buy([], 'career', 'one');
    expect(r.o.cost).toBe(1900);
    expect(r.list[0]).toMatchObject({ kind: 'one', item: 'career', amount: 1900 });
    const love = concernOffers(entOf(r.list, S, Y27), 'love', undefined, ON);
    expect(love.map((o) => o.label)).toEqual(['3,900원 더 내고 이 고민 열기', '8,000원 더 내고 나머지 전부 열기']);
    expect(love[0].note).toBe('지금까지 1,900원 · 열면 합계 5,800원');
    r = buy(r.list, 'love', 'one');
    // 하나 더 사면 9,700원이 되어 나머지가 200원만 남으므로, 하나 대신 나머지 전부만 남는다
    const money = concernOffers(entOf(r.list, S, Y27), 'money', undefined, ON);
    expect(money.map((o) => o.label)).toEqual(['4,100원 더 내고 나머지 전부 열기']);
    expect(money[0].note).toBe('2027 신년운세와 고민 2개가 모두 열려요 · 합계 9,900원 · 궁합·재회는 따로예요.');
    r = buy(r.list, 'money', 'all');
    const e = entOf(r.list, S, Y27);
    expect(PAID_CONCERNS.every((id) => isOpen(e, id))).toBe(true);
    expect(e.spent).toBe(9900);
  });

  it('신년운세와 궁합은 정가, 혜택은 계정에서 한 번뿐이고 다른 사주로 바꿔도 다시 나오지 않는다', () => {
    expect(concernOffers(entOf([], S, Y27), 'year', undefined, ON).some((o) => o.promo)).toBe(false);
    expect(partnerOffers(entOf([], S, Y27), 'p1')[0].cost).toBe(4900);
    const r = buy([], 'career', 'one');
    expect(entOf(r.list, S, Y27).first).toBe(false);
    expect(concernOffers(entOf(r.list, 'saju2', Y27), 'career', undefined, ON).map((o) => o.label)).toEqual(['3,900원에 이 고민 열기', '9,900원에 전부 열기']);
    // 궁합을 먼저 산 계정도 이미 결제한 계정이다
    const p = [purchaseOf(partnerOffers(entOf([], S, Y27), 'p1')[0], S, null, 'p1')];
    expect(concernOffers(entOf(p, S, Y27), 'career', undefined, ON)[0].label).toBe('3,900원에 이 고민 열기');
    // 예전 시안의 무료 기록만 있으면 아직 결제한 적이 없다
    expect(entOf([{ kind: 'free', item: 'love', target: S, amount: 0, at: 1 }], S, Y27).first).toBe(true);
  });
});

describe('하나씩 사도 9,900원보다 더 내지 않는다', () => {
  withBundle9900();
  // 이미 결제한 적이 있는 계정 (첫 결제 혜택 없음)
  const paidBefore = [purchaseOf({ kind: 'partner', cost: 4900, label: '' }, S, null, 'p0')];

  it('이직 3,900 → 연애 3,900 더 → 나머지는 차액 2,100원', () => {
    let r = buy(paidBefore, 'career', 'one');
    expect(r.o.cost).toBe(3900);
    const love = concernOffers(entOf(r.list, S, Y27), 'love', undefined, ON);
    expect(love.map((o) => o.label)).toEqual(['3,900원 더 내고 이 고민 열기', '6,000원 더 내고 나머지 전부 열기']);
    expect(love[0].note).toBe('지금까지 3,900원 · 열면 합계 7,800원');
    r = buy(r.list, 'love', 'one');
    // 하나 더 사면 11,700원이 되어 '전부 열기'보다 비싸지므로, 나머지 전부만 남는다
    const money = concernOffers(entOf(r.list, S, Y27), 'money', undefined, ON);
    expect(money.map((o) => o.label)).toEqual(['2,100원 더 내고 나머지 전부 열기']);
    expect(money[0].note).toBe('2027 신년운세와 고민 2개가 모두 열려요 · 합계 9,900원 · 궁합·재회는 따로예요.');
    r = buy(r.list, 'money', 'all');
    const e = entOf(r.list, S, Y27);
    expect(PAID_CONCERNS.every((id) => isOpen(e, id))).toBe(true);
    expect(e.spent).toBe(9900);
  });

  it('신년운세 6,900원을 산 뒤에는 3,000원만 더 내면 전부 열린다', () => {
    const r = buy([], 'year', 'one');
    expect(r.o.cost).toBe(6900);
    const career = concernOffers(entOf(r.list, S, Y27), 'career', undefined, ON);
    expect(career.map((o) => [o.kind, o.cost])).toEqual([['all', 3000]]);
    expect(career[0].note).toBe('고민 4개가 모두 열려요 · 합계 9,900원 · 궁합·재회는 따로예요.');
  });

  it('다른 사주에는 이용권이 넘어가지 않는다', () => {
    const r = buy([], 'career', 'all');
    expect(isOpen(entOf(r.list, 'saju2', Y27), 'career')).toBe(false);
  });
});

describe('신년운세는 해마다 따로', () => {
  withBundle9900();
  it('2027 신년운세를 사도 2028 신년운세는 닫혀 있다. 고민 4개는 계속 열려 있다', () => {
    const r = buy([], 'career', 'all'); // 2027 시즌에 전부 열기
    const e27 = entOf(r.list, S, Y27);
    expect(isOpen(e27, 'year') && isOpen(e27, 'career')).toBe(true);
    const e28 = entOf(r.list, S, Y28);
    expect(isOpen(e28, 'career')).toBe(true);
    expect(isOpen(e28, 'year')).toBe(false);
    // 다음 해에는 그해 신년운세만 사면 된다 (지난해에 낸 돈으로 깎아 주지 않는다)
    expect(concernOffers(e28, 'year', undefined, ON).map((o) => [o.kind, o.cost])).toEqual([['one', 6900]]);
  });

  it('지난해 신년운세 값은 올해 묶음 차액에 넣지 않는다', () => {
    const r = buy([], 'year', 'one', Y27);
    const e28 = entOf(r.list, S, Y28);
    expect(e28.spent).toBe(0);
    expect(concernOffers(e28, 'career', undefined, ON).find((o) => o.kind === 'all')?.cost).toBe(9900);
  });
});

describe('궁합·재회', () => {
  it('상대 한 명마다 4,900원 — 첫 상대도 유료', () => {
    const first = partnerOffers(entOf([], S, Y27), 'p1');
    expect(first).toEqual([{ kind: 'partner', cost: 4900, label: '4,900원에 이 사람과의 상세 리포트 열기', note: '이 사람과의 궁합·재회 상세가 함께 열려요.' }]);
    const list = [purchaseOf(first[0], S, null, 'p1')];
    expect(partnerOpen(entOf(list, S, Y27), 'p1')).toBe(true);
    expect(partnerOpen(entOf(list, S, Y27), 'p2')).toBe(false);
  });

  it('예전 시안의 무료 기록도 그대로 열려 있다', () => {
    const legacy: Purchase[] = [
      { kind: 'free', item: 'love', target: S, amount: 0, at: 1 },
      { kind: 'partnerFree', item: 'match', target: `${S}>p9`, amount: 0, at: 2 },
    ];
    const e = entOf(legacy, S, Y27);
    expect(isOpen(e, 'love') && partnerOpen(e, 'p9')).toBe(true);
  });
});

describe('중복 결제 막기', () => {
  withBundle9900();
  const NOW = Date.UTC(2026, 9, 9);
  const base: BirthInput = { gender: 'female', calendar: 'solar', year: 1992, month: 5, day: 17, hour: null, minute: null, longitude: 126.978, timeZone: 'Asia/Seoul' };
  const key = (x: Partial<BirthInput>) => sajuKey(analyze({ ...base, ...x }, NOW));

  it('이용권은 사람(양력 생일) 단위 — 시간·태어난 곳·음력 입력·성별을 고쳐 넣어도 이미 산 것이 그대로 열린다', () => {
    const me = key({});
    const lunar = analyze(base, NOW).pillars.lunarDate;
    expect(key({ hour: 14, minute: 30 })).toBe(me);
    expect(key({ hour: 23, minute: 50 })).toBe(me);
    expect(key({ longitude: 129.075 })).toBe(me);
    expect(key({ calendar: 'lunar', year: lunar.year, month: lunar.month, day: lunar.day, leapMonth: lunar.leap })).toBe(me);
    expect(key({ gender: 'male' })).toBe(me);
    // 다른 날 태어난 사람에게는 넘어가지 않는다
    expect(key({ day: 18 })).not.toBe(me);
    // 상대 값은 내 값과 섞이지 않는다
    expect(partnerKey(analyze(base, NOW))).not.toBe(me);
  });

  it('서버에 남는 구분값으로는 생일을 알아낼 수 없다 — 값 하나에 날짜가 수백 개', () => {
    const born = (y: number, m: number, d: number) => ({ pillars: { solarDate: { year: y, month: m, day: d } } });
    const mine = new Map<string, number>();
    const theirs = new Map<string, number>();
    for (let t = Date.UTC(1900, 0, 1); t <= Date.UTC(2100, 11, 31); t += 86400000) {
      const d = new Date(t);
      const b = born(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
      const k = sajuKey(b);
      const pk = partnerKey(b);
      expect(k).toMatch(/^k[0-9a-f]{2}$/);
      mine.set(k, (mine.get(k) ?? 0) + 1);
      theirs.set(pk, (theirs.get(pk) ?? 0) + 1);
    }
    expect(mine.size).toBe(256);
    expect(Math.min(...mine.values())).toBeGreaterThan(200);
    expect(Math.min(...theirs.values())).toBeGreaterThan(200);
  });

  it('예전(긴 값)으로 산 기록도 그대로 열린다 — 예전 화면이 보낸 값도 같은 칸으로 읽는다', () => {
    // 2026-12-15 전 sajuKey: 생일 글자의 FNV-1a 32비트 값을 36진수로
    const fnv = (str: string) => {
      let h = 0x811c9dc5;
      for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
      }
      return (h >>> 0).toString(36);
    };
    const me = key({});
    const old = fnv('1992-5-17');
    const oldPartner = fnv('p|1990-1-2');
    expect(shortKey(old)).toBe(me);
    expect(shortKey(me)).toBe(me);
    const list: Purchase[] = [
      { kind: 'one', item: 'career', target: old, amount: PRICES.concern, at: 1 },
      { kind: 'partner', item: 'match', target: `${old}>${oldPartner}`, amount: PRICES.partner, at: 2 },
    ];
    const e = entOf(list, me, Y27);
    expect(isOpen(e, 'career')).toBe(true);
    expect(e.cards).toBe(true);
    expect(partnerOpen(e, partnerKey({ pillars: { solarDate: { year: 1990, month: 1, day: 2 } } }))).toBe(true);
    expect(shortTarget(`${old}>${oldPartner}`)).toMatch(/^k[0-9a-f]{2}>k[0-9a-f]{2}$/);
    // 예전 화면이 긴 값으로 다시 사려 해도 이미 열린 것으로 본다
    expect(checkPurchase(list, { kind: 'one', item: 'career', target: old, amount: PRICES.concern, at: 0 }, Y27)).toBe('owned');
  });

  it('결제 직전 확인 — 이미 열렸으면 owned, 화면에 남은 옛 값이면 price', () => {
    const one = buy([], 'career', 'one');
    expect(checkPurchase([], one.list[0], Y27, undefined, ON)).toBe('ok');
    expect(checkPurchase(one.list, one.list[0], Y27, undefined, ON)).toBe('owned');
    // 첫 결제 혜택을 쓴 뒤 다른 고민을 1,900원으로 결제하려 하면 값이 틀렸다
    expect(checkPurchase(one.list, { ...one.list[0], item: 'love' }, Y27, undefined, ON)).toBe('price');
    const all = buy(one.list, 'love', 'all');
    expect(all.o.cost).toBe(8000);
    expect(checkPurchase(one.list, { ...all.list[1], amount: 9900 }, Y27, undefined, ON)).toBe('price');
    expect(checkPurchase(all.list, all.list[1], Y27, undefined, ON)).toBe('owned');
    const p1 = purchaseOf(partnerOffers(entOf([], S, Y27), 'p1')[0], S, null, 'p1');
    expect(checkPurchase([p1], p1, Y27, undefined, ON)).toBe('owned');
  });

  it('한 계정 안에서 화면이 권하는 대로 사면 겹친 결제가 없다', () => {
    let r = buy([], 'career', 'one');
    r = buy(r.list, 'love', 'one');
    r = buy(r.list, 'money', 'all');
    const p = purchaseOf(partnerOffers(entOf(r.list, S, Y27), 'p1')[0], S, null, 'p1');
    const next = buy([...r.list, p], 'year', 'one', Y28);
    // 실제 기록은 산 시각이 서로 다르다 (시험에서는 같은 밀리초에 만들어져서 산 순서대로 시각을 매긴다)
    expect(
      overpaid(
        next.list.map((p, i) => ({ ...p, at: i })),
        undefined,
        ON,
      ),
    ).toEqual([0, 0, 0, 0, 0]);
  });

  it('두 기기에서 따로 산 기록을 합치면 겹쳐 낸 만큼만 돌려준다 (차액 결제를 켠 규칙)', () => {
    const at = (n: number, p: Purchase): Purchase => ({ ...p, at: n });
    const one = (item: Purchase['item'], amount: number, year = 2027): Purchase => ({ kind: 'one', item, target: S, amount, at: 0, year });
    const all = (amount: number, year = 2027): Purchase => ({ kind: 'all', item: 'career', target: S, amount, at: 0, year });
    // A에서 고민 둘(7,800원) 뒤 B에서 모르고 전부 열기 9,900원 → 그때 낼 값은 2,100원이라 7,800원 환불
    expect(overpaid([at(1, one('career', 3900)), at(2, one('love', 3900)), at(3, all(9900))], undefined, ON)).toEqual([0, 0, 7800]);
    // A에서 전부 열기 뒤 B에서 같은 고민 1,900원 → 전부 환불
    expect(overpaid([at(1, all(9900)), at(2, one('career', 1900))], undefined, ON)).toEqual([0, 1900]);
    // 지난 시즌에 전부 연 사람이 다음 시즌에 모르고 전부 열기 → 그해 신년운세 값(6,900원)만 남기고 환불
    expect(overpaid([at(1, all(9900, 2027)), at(2, all(9900, 2028))], undefined, ON)).toEqual([0, 3000]);
    // 같은 상대 궁합을 두 번
    const pair = (n: number): Purchase => ({ kind: 'partner', item: 'match', target: `${S}>p1`, amount: 4900, at: n });
    expect(overpaid([pair(1), pair(2)], undefined, ON)).toEqual([0, 4900]);
    // 합친 기록의 순서와 상관없이 먼저 산 쪽을 남긴다
    expect(overpaid([at(2, one('career', 1900)), at(1, all(9900))], undefined, ON)).toEqual([1900, 0]);
  });

  it('돌려준 몫은 다시 세지 않고, 이용권 계산에서도 뺀다', () => {
    const list: Purchase[] = [
      { kind: 'one', item: 'career', target: S, amount: 3900, at: 1, year: 2027 },
      { kind: 'one', item: 'career', target: S, amount: 3900, at: 2, year: 2027 },
    ];
    const back = overpaid(list);
    expect(back).toEqual([0, 3900]);
    const after = list.map((p, i) => ({ ...p, refunded: back[i] }));
    expect(overpaid(after)).toEqual([0, 0]);
    const e = entOf(after, S, Y27);
    expect(e.spent).toBe(3900);
    expect(isOpen(e, 'career')).toBe(true);
  });
});

describe('출시 규칙 (PG 심사용 고정 상품표)', () => {
  it('첫 결제 혜택이 없고, 값은 3,900 · 6,900 · 19,900 · 4,900 중 하나뿐이다', () => {
    const career = concernOffers(entOf([], S, Y27), 'career');
    expect(career.map((o) => [o.kind, o.cost])).toEqual([
      ['one', 3900],
      ['all', 19900],
    ]);
    expect(career.some((o) => o.promo)).toBe(false);
    expect(concernOffers(entOf([], S, Y27), 'year').map((o) => o.cost)).toEqual([6900, 19900]);
    // 묶음이 고민 하나 값 이내로만 더 비쌀 때는 신년운세에서도 묶음이 주 버튼이다
    expect(concernOffers(entOf([], S, Y27), 'year', { ...PRICES, all: 9900 }).map((o) => o.cost)).toEqual([9900, 6900]);
  });
  it('하나를 산 뒤에는 차액 결제 없이 하나씩만 판다', () => {
    const one: Purchase = { kind: 'one', item: 'career', target: S, amount: 3900, at: 1, year: 2027 };
    expect(concernOffers(entOf([one], S, Y27), 'love').map((o) => [o.kind, o.cost])).toEqual([['one', 3900]]);
    expect(checkPurchase([one], { ...one, kind: 'all', item: 'love', amount: 6000 }, Y27)).toBe('price');
  });
});

describe('할인 코드 — 전체 묶음만 값이 반이 되고 원래 값을 함께 보여 준다', () => {
  it('버튼 글의 값도 함께 바뀌고, 구매 기록에 코드가 붙는다', async () => {
    const { withPromo, concernOffers: offers, entOf: ent, purchaseOf: toPurchase, promoUsed: used } = await import('../src/lib/entitlements.ts');
    const e = ent([], 's1', { year: 2027, title: '2027 신년운세' });
    const [a, b] = withPromo(offers(e, 'career'));
    // 하나씩 사는 값은 정가 그대로다
    expect(a).toMatchObject({ kind: 'one', cost: 3900, label: '3,900원에 이 고민 구매하기' });
    expect(a.promo).toBeUndefined();
    expect(toPurchase(a, 's1', 'career').promo).toBeUndefined();
    expect(b).toMatchObject({ kind: 'all', cost: 9950, label: '9,950원에 전부 구매하기', promo: { was: 19900, code: 'MG50' } });
    const p = toPurchase(b, 's1', 'career');
    expect(p).toMatchObject({ kind: 'all', amount: 9950, promo: 'MG50' });
    expect(used([])).toBe(false);
    expect(used([p])).toBe(true);
  });
});
