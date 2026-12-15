import { describe, expect, it } from 'vitest';
import type { Element } from '../src/engine/constants.ts';
import { analyze, type BirthInput } from '../src/engine/index.ts';
import { computeSeun, evaluateLuck, type Daeun, type DaeunInfo } from '../src/engine/luck.ts';
import type { GodRole } from '../src/engine/strength.ts';
import { readLuck } from '../src/report/luckReading.ts';

/** 원국 글자를 마음대로 고른 가짜 사주 — 대운·세운 규칙만 따로 보려고 */
function ctxOf(score: Partial<Record<Element, number>>, branches: { pos: 'year' | 'month' | 'day' | 'hour'; idx: number }[] = []) {
  const elementScore = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0, ...score };
  const role = (v: number): GodRole => (v >= 2 ? '용신' : v >= 1 ? '희신' : v <= -2 ? '기신' : v <= -1 ? '구신' : '한신');
  const roles = Object.fromEntries(Object.entries(elementScore).map(([e, v]) => [e, role(v)])) as Record<Element, GodRole>;
  return { dayStem: 0, roles, elementScore, stems: [], branches };
}

function daeunOf(ctx: ReturnType<typeof ctxOf>, stem: number, branch: number): DaeunInfo {
  const d: Daeun = { ...evaluateLuck(ctx, stem, branch, 'daeun', 0.4), startAge: 30, startYear: 2020, endYear: 2029 };
  return { forward: true, diffDays: 0, daeunsu: 1, startMs: 0, startAgeYears: 0, startAgeMonths: 0, list: [d], basisJie: '' };
}

/** 예전 셈 — 세운 55% + 대운 45% */
const naive = (s: { score: number; daeun: Daeun | null }) => Math.round(s.score * 0.55 + s.daeun!.score * 0.45);

describe('대운과 그해(세운)의 관계', () => {
  it('그해가 나를 받쳐 주던 대운을 충하면 종합 점수가 내려간다 (2026 丙午 × 甲子 대운)', () => {
    const ctx = ctxOf({ water: 2 });
    const [y] = computeSeun(ctx, daeunOf(ctx, 0, 0), 1990, 2026, 2026);
    expect(y.withDaeun.map((x) => x.kind)).toContain('육충');
    expect(y.combined).toBeLessThan(naive(y));
    expect(y.flags.some((f) => f.startsWith('대운충'))).toBe(true);
  });

  it('그해가 짐이던 대운을 충하면 종합 점수가 올라간다', () => {
    const ctx = ctxOf({ water: -2 });
    const [y] = computeSeun(ctx, daeunOf(ctx, 0, 0), 1990, 2026, 2026);
    expect(y.combined).toBeGreaterThan(naive(y));
  });

  it('그해가 원국·대운과 삼합을 이루면 합으로 생긴 기운만큼 점수가 따라간다 (申 원국 + 子 대운 + 2036 丙辰)', () => {
    const ctx = ctxOf({ water: 2, earth: -2 }, [{ pos: 'year', idx: 8 }]);
    const [y] = computeSeun(ctx, daeunOf(ctx, 0, 0), 1990, 2036, 2036);
    const hap = y.withDaeun.find((x) => x.kind === '삼합');
    expect(hap?.element).toBe('water');
    expect(y.combined).toBeGreaterThan(naive(y));
  });

  it('대운과 얽힌 것이 없으면 예전 셈과 같다', () => {
    let checked = 0;
    for (let i = 0; i < 60; i++) {
      const input: BirthInput = {
        gender: i % 2 ? 'male' : 'female',
        calendar: 'solar',
        year: 1960 + i,
        month: 1 + (i % 12),
        day: 1 + ((i * 7) % 28),
        hour: (i * 5) % 24,
        minute: 0,
        longitude: 126.978,
        timeZone: 'Asia/Seoul',
      };
      for (const s of analyze(input, Date.UTC(2026, 11, 15)).seun) {
        if (!s.daeun || s.withDaeun.some((x) => ['육충', '천간충', '천간합', '육합', '삼합', '방합', '반합'].includes(x.kind))) continue;
        expect(s.combined).toBe(naive(s));
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('대운을 충하는 해는 풀이 글에도 그 까닭이 나온다', () => {
    let seen = 0;
    for (let i = 0; i < 200 && seen < 3; i++) {
      const input: BirthInput = {
        gender: i % 2 ? 'male' : 'female',
        calendar: 'solar',
        year: 1960 + (i % 45),
        month: 1 + (i % 12),
        day: 1 + ((i * 11) % 28),
        hour: (i * 7) % 24,
        minute: 0,
        longitude: 126.978,
        timeZone: 'Asia/Seoul',
      };
      const a = analyze(input, Date.UTC(2026, 11, 15));
      for (const s of a.seun) {
        if (!s.withDaeun.some((x) => x.kind === '육충') || !s.daeun) continue;
        const r = readLuck(a, s, '해', s.combined);
        const all = [...r.good, ...r.caution].join(' ');
        expect(all).toContain('큰 흐름(대운)');
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
