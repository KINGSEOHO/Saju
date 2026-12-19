/**
 * 카드 전부 열기(2,900원) — 세부 풀이 카드의 나머지와 인생 웹툰 2~4화.
 * 다른 리포트를 하나라도 돈 내고 산 사람에게는 함께 열리고, 묶음 값 셈·결제 이벤트·첫 결제 혜택과 섞이지 않는다.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { effectiveDate } from '../src/config/business.ts';
import { CARDS_FROM, cardsLive, OFFER_RULES, PRICES } from '../src/config/plans.ts';
import { cardsOffers, checkPurchase, concernOffers, entOf, overpaid, purchaseLabel, purchaseOf, type Purchase, type SeasonKey } from '../src/lib/entitlements.ts';
import { LOGIN_EVENTS, PLAY_EVENTS, SHARE_EVENTS } from '../src/lib/funnel.ts';
import { cleanPurchase, orderName } from '../server/pay/core.ts';
import { headOf } from '../src/ui/Luck.tsx';

const S = 'abc123';
const Y27: SeasonKey = { year: 2027, title: '2027 신년운세' };
const cards = (at = 1, target = S): Purchase => ({ kind: 'cards', item: 'cards', target, amount: PRICES.cards, at });
const one = (item: Purchase['item'], at = 1, amount = PRICES.concern): Purchase => ({ kind: 'one', item, target: S, amount, at, year: 2027 });

describe('카드 이용권', () => {
  it('아무것도 안 샀으면 잠겨 있고, 2,900원 선택지 하나만 보인다', () => {
    const e = entOf([], S, Y27);
    expect(e.cards).toBe(false);
    expect(cardsOffers(e)).toEqual([{ kind: 'cards', cost: 2900, label: '2,900원에 전부 열기' }]);
  });

  it('카드를 사면 열리고, 선택지가 사라진다. 다른 사람(다른 생일)의 카드는 그대로 잠겨 있다', () => {
    const list = [cards()];
    expect(entOf(list, S, Y27).cards).toBe(true);
    expect(cardsOffers(entOf(list, S, Y27))).toEqual([]);
    expect(entOf(list, 'other', Y27).cards).toBe(false);
  });

  it('고민 리포트 · 신년운세 · 전체 묶음 · 궁합 가운데 무엇이든 돈 내고 샀으면 카드도 열린다', () => {
    expect(entOf([one('career')], S, Y27).cards).toBe(true);
    expect(entOf([one('year', 1, PRICES.year)], S, Y27).cards).toBe(true);
    expect(entOf([{ kind: 'all', item: 'career', target: S, amount: PRICES.all, at: 1, year: 2027 }], S, Y27).cards).toBe(true);
    expect(entOf([{ kind: 'partner', item: 'match', target: `${S}>pk1`, amount: PRICES.partner, at: 1 }], S, Y27).cards).toBe(true);
  });

  it('무료 코드로 연 것, 전액 돌려받은 결제로는 열리지 않는다', () => {
    expect(entOf([{ kind: 'free', item: 'career', target: S, amount: 0, at: 1 }], S, Y27).cards).toBe(false);
    expect(entOf([{ ...one('career'), refunded: PRICES.concern }], S, Y27).cards).toBe(false);
  });

  it("카드 값은 '전부 열기' 셈에 넣지 않는다 — 카드만 산 사람도 고민 하나·묶음을 정가로 고른다", () => {
    const e = entOf([cards()], S, Y27);
    expect(e.spent).toBe(0);
    expect(e.paid).toEqual([]);
    expect(concernOffers(e, 'career').map((o) => [o.kind, o.cost])).toEqual([
      ['one', PRICES.concern],
      ['all', PRICES.all],
    ]);
  });
});

describe('카드 결제 확인', () => {
  it('정해진 값으로만, 아직 안 열렸을 때만 결제된다', () => {
    expect(checkPurchase([], cards(), Y27)).toBe('ok');
    expect(checkPurchase([], { ...cards(), amount: 100 }, Y27)).toBe('price');
    expect(checkPurchase([cards()], cards(2), Y27)).toBe('owned');
    // 고민 리포트를 산 사람은 카드가 이미 열려 있어 결제되지 않는다
    expect(checkPurchase([one('love')], cards(2), Y27)).toBe('owned');
  });

  it('화면이 고른 선택지가 그대로 구매 기록이 된다', () => {
    const p = purchaseOf(cardsOffers(entOf([], S, Y27))[0], S, null);
    expect(p).toMatchObject({ kind: 'cards', item: 'cards', target: S, amount: 2900 });
    expect(purchaseLabel(p)).toBe('카드 전부 열기');
  });

  it('서버는 종류와 항목이 짝이 맞을 때만 받고, 결제창 이름을 붙인다', () => {
    expect(cleanPurchase(cards())).toMatchObject({ kind: 'cards', item: 'cards', amount: 2900 });
    expect(cleanPurchase({ ...cards(), item: 'career' })).toBeNull();
    expect(cleanPurchase({ ...one('career'), item: 'cards' })).toBeNull();
    expect(orderName(cards(), Y27)).toBe('명경사주 카드 전부 열기');
  });

  it('기록을 합쳤을 때 — 다른 것을 먼저 산 뒤의 카드 결제는 전부 돌려주고, 카드를 먼저 샀으면 돌려주지 않는다', () => {
    expect(overpaid([one('career', 1), cards(2)])).toEqual([0, 2900]);
    expect(overpaid([cards(1), one('career', 2)])).toEqual([0, 0]);
    expect(overpaid([cards(1), cards(2)])).toEqual([0, 2900]);
  });
});

describe('다른 규칙과 섞이지 않게', () => {
  it('첫 결제 혜택(1,900원)은 카드 값보다 싼 채로 켜지 않는다 — 켜면 1,900원 고민이 카드까지 열어 2,900원이 뜻이 없어진다', () => {
    expect(OFFER_RULES.welcome && PRICES.first < PRICES.cards).toBe(false);
  });

  it('새 기록 이름을 시트 스크립트와 자체 서버가 모두 받는다', () => {
    const gas = readFileSync(new URL('../docs/google-apps-script.gs', import.meta.url), 'utf8');
    const server = readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');
    for (const e of [...PLAY_EVENTS, ...LOGIN_EVENTS, ...SHARE_EVENTS]) {
      expect(gas, e).toContain(`'${e}'`);
      expect(server, e).toContain(`'${e}'`);
    }
  });

  it("가린 화면의 '이렇게 하세요'는 첫 문장의 앞부분만 보여 준다", () => {
    const full = '새로운 사람을 만나는 자리에 나가 보세요. 뜻밖의 도움이 들어와요.';
    const head = headOf(full);
    expect(head.endsWith('…')).toBe(true);
    expect(head.length).toBeLessThan('새로운 사람을 만나는 자리에 나가 보세요.'.length);
    expect(full.startsWith(head.slice(0, -1))).toBe(true);
  });
});

describe('시행일 — 2026년 12월 5일(한국 시각)부터 켠다', () => {
  it('시행일 0시 전에는 꺼져 있고, 0시부터 켜진다', () => {
    expect(new Date(CARDS_FROM).toISOString()).toBe('2026-12-04T15:00:00.000Z');
    expect(cardsLive(CARDS_FROM - 1)).toBe(false);
    expect(cardsLive(CARDS_FROM)).toBe(true);
  });

  it("화면의 '시행일'은 앞날의 판을 건너뛰고, 그날이 오면 새 날짜로 바뀐다", () => {
    const before = Date.UTC(2026, 11, 4);
    expect(effectiveDate(false, before)).toBe('2026년 11월 19일');
    expect(effectiveDate(true, before)).toBe('2026년 12월 1일');
    expect(effectiveDate(false, CARDS_FROM)).toBe('2026년 12월 5일');
    expect(effectiveDate(true, CARDS_FROM)).toBe('2026년 12월 5일');
  });
});
