/**
 * 사주 엔진 교차 검증 — 독립 구현(lunar-javascript)과 대조
 * pillars.test.ts는 중국 시간대·보정 없음만 본다. 여기서는 실제로 쓰는 길 전체(한국 표준시·서머타임·경도·균시차·자시 규칙·해외 출생지),
 * 절입 경계, 대운까지 본다.
 */
import lunar from 'lunar-javascript';
import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/index.ts';
import { solarTermInYear } from '../src/engine/astro.ts';
import { BRANCHES, JIE_LONGITUDES, JIE_NAMES, MONTH_BRANCH_ORDER, STEMS } from '../src/engine/constants.ts';
import { computePillars, jieAround, yearMonthPillarsAt, type Pillar } from '../src/engine/pillars.ts';
import { CITIES } from '../src/engine/timezone.ts';

const H = (p: Pillar | null) => (p ? STEMS[p.stem].hanja + BRANCHES[p.branch].hanja : '');

/** mulberry32 — 32비트 정수 곱셈(Math.imul)이라 수가 금방 되풀이되지 않는다 */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 같은 순간을 UTC+8 벽시계로 넣은 기준 구현의 팔자 (기준 구현은 절기를 북경 시각으로 비교한다) */
function refAt(ms: number) {
  const t = new Date(ms + 8 * 3600000);
  return lunar.Solar.fromYmdHms(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds())
    .getLunar()
    .getEightChar();
}

describe('엔진 교차 검증 (lunar-javascript)', () => {
  it('무작위 3,000건 — 모든 출생지 · 보정 3가지 · 자시 규칙 2가지의 4기둥이 일치', () => {
    const rnd = rng(20261215);
    const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
    const bad: string[] = [];
    for (let n = 0; n < 3000; n++) {
      const c = pick(CITIES);
      const y = 1900 + Math.floor(rnd() * 201);
      const m = 1 + Math.floor(rnd() * 12);
      const d = 1 + Math.floor(rnd() * new Date(Date.UTC(y, m, 0)).getUTCDate());
      const h = Math.floor(rnd() * 24);
      const mi = Math.floor(rnd() * 60);
      const tc = pick(['mean', 'true', 'none'] as const);
      const zr = pick(['traditional', 'split'] as const);
      const r = computePillars({ gender: 'male', calendar: 'solar', year: y, month: m, day: d, hour: h, minute: mi, longitude: c.longitude, timeZone: c.timeZone, timeCorrection: tc, ziHourRule: zr });
      // 년·월은 순간으로, 일·시는 우리가 보정한 현지 태양시를 벽시계로 넣어 비교
      const ym = refAt(r.conversion.utcMs);
      const ls = new Date(r.localSolarMs!);
      const dh = lunar.Solar.fromYmdHms(ls.getUTCFullYear(), ls.getUTCMonth() + 1, ls.getUTCDate(), ls.getUTCHours(), ls.getUTCMinutes(), ls.getUTCSeconds())
        .getLunar()
        .getEightChar();
      dh.setSect(zr === 'traditional' ? 1 : 2);
      const ref = [ym.getYear(), ym.getMonth(), dh.getDay(), dh.getTime()].join(' ');
      const mine = [H(r.year), H(r.month), H(r.day), H(r.hour)].join(' ');
      if (ref !== mine) bad.push(`${c.name} ${y}-${m}-${d} ${h}:${mi} ${tc}/${zr} ref=${ref} mine=${mine}`);
    }
    expect(bad).toEqual([]);
  });

  it('1900~2100 모든 절(節) 2,412개 — 1초 앞뒤로 월주가 바뀌고, 년주는 입춘에서만 바뀐다', () => {
    const bad: string[] = [];
    for (let y = 1900; y <= 2100; y++) {
      JIE_LONGITUDES.forEach((lon, i) => {
        const t = solarTermInYear(y, lon).ms;
        const before = yearMonthPillarsAt(t - 1000);
        const after = yearMonthPillarsAt(t + 1000);
        const tag = `${y} ${JIE_NAMES[i]}`;
        if (after.month.branch !== MONTH_BRANCH_ORDER[i] || (after.month.index - before.month.index + 60) % 60 !== 1) bad.push(`${tag} 월주 ${H(before.month)}→${H(after.month)}`);
        if ((after.year.index !== before.year.index) !== (i === 0)) bad.push(`${tag} 년주 ${H(before.year)}→${H(after.year)}`);
        if (jieAround(t + 1000).prev.name !== JIE_NAMES[i]) bad.push(`${tag} 직전 절`);
        // 기준 구현과는 2분 바깥에서 비교 (절기 시각 차이 1분 이내)
        for (const dt of [-120000, 120000]) {
          const e = refAt(t + dt);
          const mine = yearMonthPillarsAt(t + dt);
          if (e.getYear() + e.getMonth() !== H(mine.year) + H(mine.month)) bad.push(`${tag} ${dt > 0 ? '뒤' : '앞'} 2분 ref=${e.getYear()}${e.getMonth()}`);
        }
      });
    }
    expect(bad).toEqual([]);
  });

  it('대운 1,000건 — 순행·역행, 대운 간지 10개, 시작 나이(1개월 이내)가 일치', () => {
    const rnd = rng(4242);
    const bad: string[] = [];
    for (let n = 0; n < 1000; n++) {
      const gender = rnd() < 0.5 ? 'male' : 'female';
      const a = analyze(
        {
          gender,
          calendar: 'solar',
          year: 1900 + Math.floor(rnd() * 200),
          month: 1 + Math.floor(rnd() * 12),
          day: 1 + Math.floor(rnd() * 28),
          hour: Math.floor(rnd() * 24),
          minute: Math.floor(rnd() * 60),
          longitude: 126.978,
          timeZone: 'Asia/Seoul',
        },
        Date.UTC(2026, 11, 15),
      );
      const yun = refAt(a.pillars.conversion.utcMs).getYun(gender === 'male' ? 1 : 0, 2);
      const ref = yun
        .getDaYun(11)
        .slice(1)
        .map((x: { getGanZhi(): string }) => x.getGanZhi())
        .join(' ');
      const mine = a.daeun.list.map((x) => H(x.pillar)).join(' ');
      const months = Math.abs(yun.getStartYear() * 12 + yun.getStartMonth() - (a.daeun.startAgeYears * 12 + a.daeun.startAgeMonths));
      if (yun.isForward() !== a.daeun.forward || ref !== mine || months > 1) bad.push(`${a.input.year}-${a.input.month}-${a.input.day} ${gender} ${ref} | ${mine} | ${months}개월 차이`);
    }
    expect(bad).toEqual([]);
  });
});
