import { describe, expect, it } from 'vitest';
import { analyze, koreaDate, type BirthInput } from '../src/engine/index.ts';
import { concernReport } from '../src/report/concern.ts';
import { generateReport } from '../src/report/generate.ts';

const base: BirthInput = { gender: 'female', calendar: 'solar', year: 1990, month: 5, day: 15, hour: 10, minute: 30, longitude: 126.978, timeZone: 'Asia/Seoul' };
/** 한국 시각 → UTC ms */
const kst = (y: number, m: number, d: number, h = 0) => Date.UTC(y, m - 1, d, h - 9);

describe('엔진 — 오늘·올해·만 나이는 한국 날짜로 센다', () => {
  it('koreaDate는 UTC 15시가 넘으면 한국의 다음 날', () => {
    expect(koreaDate(Date.UTC(2026, 11, 31, 14, 59))).toEqual({ year: 2026, month: 12, day: 31 });
    expect(koreaDate(Date.UTC(2026, 11, 31, 15, 0))).toEqual({ year: 2027, month: 1, day: 1 });
  });

  it('생일 새벽(한국 0~9시)에도 만 나이가 하나 오른다', () => {
    expect(analyze(base, kst(2026, 5, 15, 1)).age).toBe(36);
    expect(analyze(base, kst(2026, 5, 14, 23)).age).toBe(35);
  });

  it('1월 1일 새벽(한국)에는 새해를 기준으로 세운 목록을 만든다', () => {
    const a = analyze(base, kst(2027, 1, 1, 1));
    expect(a.seun.at(-1)!.year).toBe(2037);
    // 사주의 해는 입춘에 바뀌므로 아직 지난해
    expect(a.currentSajuYear).toBe(2026);
  });
});

describe('엔진 — 미래 출생일(출산 계획 등)', () => {
  const NOW = kst(2026, 12, 15, 12);
  for (const year of [2027, 2040, 2100]) {
    it(`${year}년생도 세운이 비지 않고, 리포트가 멈추지 않는다`, () => {
      const a = analyze({ ...base, year, month: 6, day: 1 }, NOW);
      expect(a.seun.length).toBeGreaterThan(0);
      expect(a.age).toBe(0);
      const r = generateReport(a);
      const i = a.wolun.reduce((acc, w, k) => (w.startMs <= a.now ? k : acc), 0);
      const months = a.wolun.slice(i, i + 12);
      for (const id of ['career', 'love', 'money', 'exam', 'year'] as const) expect(() => concernReport(id, a, r, months)).not.toThrow();
    });
  }

  it('10년 안쪽 미래 출생은 예전과 같은 세운 범위', () => {
    const a = analyze({ ...base, year: 2030, month: 6, day: 1 }, NOW);
    expect(a.seun[0].year).toBe(2030);
    expect(a.seun.at(-1)!.year).toBe(2036);
  });
});

describe('엔진 — 잘린 주소·잘못된 값은 한국어로 알려 준다', () => {
  const bad: [string, Partial<BirthInput>, RegExp][] = [
    ['없는 양력 날짜', { month: 2, day: 31 }, /2월은 28일까지/],
    ['13월', { month: 13 }, /월은 1부터 12/],
    ['숫자가 아닌 연도', { year: NaN }, /태어난 해/],
    ['24시', { hour: 24 }, /시각/],
    ['60분', { minute: 60 }, /시각/],
    ['경도 없음', { longitude: NaN }, /경도/],
    ['경도 범위 밖', { longitude: 200 }, /경도/],
    ['잘린 시간대', { timeZone: 'Asia/Se' }, /시간대/],
  ];
  for (const [label, patch, msg] of bad) {
    it(label, () => {
      expect(() => analyze({ ...base, ...patch })).toThrow(msg);
    });
  }

  it('없는 음력 날짜는 예전 안내 그대로', () => {
    expect(() => analyze({ ...base, calendar: 'lunar', year: 2024, month: 4, day: 1, leapMonth: true })).toThrow(/존재하지 않는 음력 날짜예요/);
  });

  it('시간 모름(null)과 분 없음은 그대로 받는다', () => {
    expect(() => analyze({ ...base, hour: null, minute: null })).not.toThrow();
    expect(() => analyze({ ...base, hour: 7, minute: null })).not.toThrow();
  });
});

describe('엔진 — 야자시 안내', () => {
  it('서울 00:20 출생(경도 보정 후 전날 23:48)은 보정된 태양시라고 밝힌다', () => {
    const a = analyze({ ...base, hour: 0, minute: 20 });
    const zi = a.warnings.find((w) => w.kind === 'zi')!;
    expect(zi.message).toMatch(/^보정된 태양시로는 23시~24시/);
  });

  it('보정 없이 23:30이면 그냥 23시~24시', () => {
    const a = analyze({ ...base, hour: 23, minute: 30, timeCorrection: 'none' });
    expect(a.warnings.find((w) => w.kind === 'zi')!.message).toMatch(/^23시~24시/);
  });
});
