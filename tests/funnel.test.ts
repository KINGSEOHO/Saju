import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PRICE_OPTIONS, PRICE_ORDER } from '../src/config/plans.ts';
import { FUNNEL_EVENTS, PAY_STEPS } from '../src/lib/funnel.ts';
import { computeFunnel, withOriginalTime, type RawData } from '../src/lib/stats.ts';

const sent: { type: string; meta: unknown }[] = [];
vi.mock('../src/lib/api.ts', () => ({
  sessionId: () => 'test-device',
  send: async (_kind: string, body: { type: string; meta: unknown }) => {
    sent.push({ type: body.type, meta: body.meta });
    return 'sent';
  },
}));

type Ev = RawData['events'][number];
const ev = (t: string, sid: string, type: string, meta: Ev['meta'] = {}): Ev => ({ created_at: `2026-11-0${t}`, session_id: sid, type, meta });

describe('단계별 측정 — 남기기', () => {
  beforeEach(() => {
    sent.length = 0;
  });

  it('같은 단계·같은 고민은 한 번 방문에 한 번만, 결과 봄·결제 완료는 매번 보낸다', async () => {
    const { track } = await import('../src/lib/funnel.ts');
    track('visit');
    track('visit');
    track('concern_open', { item: 'career' });
    track('concern_open', { item: 'career' });
    track('concern_open', { item: 'love' });
    track('pay_click', { item: 'career', offer: 'first', amount: 1900 });
    track('pay_click', { item: 'career', offer: 'all', amount: 9900 });
    track('analyze', { dayStem: 3 }, false);
    track('analyze', { dayStem: 3 }, false);
    track('paid', { item: 'career', offer: 'first', amount: 1900 }, false);
    expect(sent.map((x) => x.type)).toEqual(['visit', 'concern_open', 'concern_open', 'pay_click', 'pay_click', 'analyze', 'analyze', 'paid']);
  });

  it('보내는 것은 단계와 고민·선택지·금액뿐 — 생년월일이 들어갈 자리가 없다', async () => {
    const { track } = await import('../src/lib/funnel.ts');
    track('lock_view', { item: 'money', amount: 1900 });
    expect(sent).toEqual([{ type: 'lock_view', meta: { item: 'money', amount: 1900 } }]);
  });
});

describe('단계별 측정 — 계산', () => {
  const events: Ev[] = [
    ev('1', 'old', 'analyze'), // 측정 시작(첫 접속) 전 기록은 세지 않는다
    ev('2', 'a', 'visit'),
    ev('2', 'b', 'visit'),
    ev('2', 'c', 'visit'),
    ev('2', 'd', 'visit'),
    ev('3', 'a', 'analyze'),
    ev('3', 'a', 'analyze'),
    ev('3', 'b', 'analyze'),
    ev('3', 'c', 'analyze'),
    ev('4', 'a', 'concern_open', { item: 'career' }),
    ev('4', 'a', 'concern_open', { item: 'match' }),
    ev('4', 'b', 'concern_open', { item: 'career' }),
    ev('5', 'a', 'match_result', { item: 'compat' }),
    ev('5', 'a', 'lock_view', { item: 'career', amount: 1900 }),
    ev('5', 'b', 'lock_view', { item: 'career', amount: 1900 }),
    ev('5', 'a', 'lock_view', { item: 'compat', amount: 4900 }),
    ev('6', 'a', 'pay_click', { item: 'career', offer: 'first', amount: 1900 }),
    ev('6', 'a', 'paid', { item: 'career', offer: 'first', amount: 1900 }),
    ev('7', 'a', 'pay_click', { item: 'compat', offer: 'partner', amount: 4900 }),
    ev('7', 'a', 'paid', { item: 'compat', offer: 'partner', amount: '4900' as unknown as number }),
  ];
  const f = computeFunnel(events);

  it('단계마다 몇 명(기기)이 남았는지 센다', () => {
    expect(f.since).toBe('2026-11-02');
    expect(f.steps.map((s) => [s.key, s.n])).toEqual([
      ['visit', 4],
      ['analyze', 3],
      ['concern_open', 2],
      ['view', 2],
      ['pay_click', 1],
      ['paid', 1],
    ]);
  });

  it('고민마다 펼침·가격 화면·결제를 나누고, 궁합과 재회는 궁합·재회 한 줄로 모은다', () => {
    const career = f.items.find((x) => x.item === 'career')!;
    expect(career).toMatchObject({ open: 2, view: 2, click: 1, paid: 1, revenue: 1900 });
    const match = f.items.find((x) => x.item === 'match')!;
    expect(match).toMatchObject({ open: 1, view: 1, click: 1, paid: 1, revenue: 4900 });
    expect(f.match).toEqual({ open: 1, result: 1 });
    expect(f.offers.map((o) => o.key).sort()).toEqual(['first', 'partner']);
  });

  it('매출과 접속한 사람 1명당 매출', () => {
    expect(f.revenue).toBe(6800);
    expect(f.perVisitor).toBe(1700);
  });

  it('측정 기록이 없으면 비워 둔다', () => {
    const empty = computeFunnel([ev('1', 'x', 'analyze')]);
    expect(empty.since).toBeNull();
    expect(empty.steps.every((s) => s.n === 0)).toBe(true);
    expect(empty.perVisitor).toBeNull();
  });
});

describe('다시 보낸 기록의 날짜', () => {
  it('원래 시각(meta.at)이 있으면 들어온 시각 대신 그것으로 센다', () => {
    const late: Ev[] = [
      { created_at: '2026-11-23T02:00:00.000Z', session_id: 'a', type: 'visit', meta: { at: '2026-11-22T14:00:00.000Z' } },
      { created_at: '2026-11-23T02:00:01.000Z', session_id: 'b', type: 'visit', meta: {} },
    ];
    expect(withOriginalTime(late).map((e) => e.created_at)).toEqual(['2026-11-22T14:00:00.000Z', '2026-11-23T02:00:01.000Z']);
  });
});

describe('받는 쪽(시트 스크립트·자체 서버)과 이름이 같다', () => {
  const gas = readFileSync(new URL('../docs/google-apps-script.gs', import.meta.url), 'utf8');
  const server = readFileSync(new URL('../server/index.mjs', import.meta.url), 'utf8');
  const listIn = (src: string, name: string) => {
    const m = src.match(new RegExp(`${name} = \\[([^\\]]*)\\]`));
    expect(m, name).toBeTruthy();
    return [...m![1].matchAll(/'([\w]+)'/g)].map((x) => x[1]);
  };

  it('측정 단계 이름을 시트 스크립트와 서버가 모두 받는다', () => {
    const gasEvents = listIn(gas, 'var EVENTS');
    const serverEvents = listIn(server, 'const FUNNEL_TYPES');
    for (const e of FUNNEL_EVENTS) {
      expect(gasEvents).toContain(e);
      expect(serverEvents).toContain(e);
    }
  });

  it('결제 단계 기록(결제창 엶 포함)을 시트 스크립트와 서버가 모두 받고, 결제수단·까닭 열이 있다', () => {
    const gasEvents = listIn(gas, 'var EVENTS');
    for (const e of PAY_STEPS) {
      expect(gasEvents, e).toContain(e);
      expect(server.includes(`'${e}'`), e).toBe(true);
    }
    for (const k of ['method', 'why']) {
      expect(gas.includes(`['${k}',`), k).toBe(true);
      expect(server.slice(server.indexOf('const META_KEYS')).includes(`'${k}'`), k).toBe(true);
    }
  });

  it('측정에 쓰는 항목·선택·금액 열은 맨 뒤에 붙인다 (예전 행의 열 위치가 그대로)', () => {
    const keys = [...gas.slice(gas.indexOf('var META'), gas.indexOf('];', gas.indexOf('var META'))).matchAll(/\['(\w+)',/g)].map((x) => x[1]);
    expect(keys.slice(0, 13)).toEqual(['dayStem', 'dayPillar', 'gender', 'ageGroup', 'strength', 'gyeokguk', 'yongsin', 'yongsinMethod', 'confidence', 'timeKnown', 'calendar', 'mbti', 'jobCat']);
    expect(keys.slice(13)).toEqual(['item', 'offer', 'amount', 'src', 'medium', 'app', 'ref', 'at', 'camp', 'content', 'card', 'method', 'why', 'birthYear']);
    expect(listIn(server, 'const META_KEYS')).toEqual(expect.arrayContaining(['item', 'offer', 'amount', 'src', 'medium', 'app', 'ref', 'at', 'camp', 'content']));
  });

  it('리뷰에서 묻는 가격을 시트 스크립트와 서버가 모두 받는다', () => {
    const gasPrices = listIn(gas, 'var PRICES');
    const serverPrices = listIn(server, 'const PRICE_ORDER');
    for (const p of PRICE_OPTIONS) {
      expect(gasPrices).toContain(p.id);
      expect(serverPrices).toContain(p.id);
      expect(PRICE_ORDER).toContain(p.id);
    }
    expect(serverPrices).toEqual(PRICE_ORDER);
  });
});
