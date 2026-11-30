import { describe, expect, it } from 'vitest';
import { analyze } from '../src/engine/index.ts';
import { chartMeta } from '../src/lib/api.ts';

describe('후기·의견에 함께 남기는 요약', () => {
  it('성별·연령대·MBTI·직업 분야만 보내고 사주 값은 보내지 않아요', () => {
    const a = analyze({ name: '김명경', gender: 'female', calendar: 'solar', year: 1995, month: 12, day: 25, hour: 3, minute: 10, longitude: 126.978, timeZone: 'Asia/Seoul', timeCorrection: 'mean', ziHourRule: 'traditional', mbti: 'INFJ', job: '간호사' } as never, new Date('2026-11-30T00:00:00Z'));
    const m = chartMeta(a);
    expect(Object.keys(m).sort()).toEqual(['ageGroup', 'gender', 'jobCat', 'mbti']);
    expect(m).toMatchObject({ gender: 'female', ageGroup: 30, mbti: 'INFJ' });
  });
});
