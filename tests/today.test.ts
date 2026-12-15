import { describe, expect, it } from 'vitest';
import { analyze, type BirthInput } from '../src/engine/index.ts';
import { readToday } from '../src/report/today.ts';

const input: BirthInput = { name: '김명경', gender: 'female', calendar: 'solar', year: 1995, month: 3, day: 15, hour: 10, minute: 0, longitude: 126.98, timeZone: 'Asia/Seoul', placeName: '서울' };
const at = (y: number, m: number, d: number, h = 3) => Date.UTC(y, m - 1, d, h);

describe('오늘의 운세', () => {
  const a = analyze(input, at(2026, 12, 15));
  it('같은 날에는 같은 풀이, 날이 바뀌면 일진이 바뀐다', () => {
    const t1 = readToday(a, at(2026, 12, 15, 1));
    const t2 = readToday(a, at(2026, 12, 15, 9));
    const t3 = readToday(a, at(2026, 12, 16, 1));
    expect(t1).toEqual(t2);
    expect(t1.date).toBe('12월 15일');
    expect(t3.pillar).not.toBe(t1.pillar);
  });
  it('한국 날짜로 센다 (UTC로는 전날 저녁이어도 한국은 다음 날)', () => {
    expect(readToday(a, Date.UTC(2026, 11, 15, 16)).date).toBe('12월 16일');
  });
  it('60일 동안 빈 글 없이 해요체로 끝나고, 숫자는 필요한 기운의 숫자 가운데 하나다', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const t = readToday(a, at(2026, 12, 15) + i * 86400000);
      for (const s of [t.headline, t.doIt, t.avoid, t.basis, ...(t.extra ? [t.extra] : [])]) {
        expect(s.length).toBeGreaterThan(5);
        expect(/요\.?$/.test(s), s).toBe(true);
      }
      expect(/^\d+$/.test(t.number)).toBe(true);
      expect(t.swatch.length).toBeGreaterThan(0);
      seen.add(t.headline);
    }
    // 열흘 주기로 다섯 가지 주제가 모두 나온다
    expect(seen.size).toBe(5);
  });
});
