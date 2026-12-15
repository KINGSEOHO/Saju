import { describe, expect, it } from 'vitest';
import { wantsMatch } from '../src/lib/goMatch.ts';
import { readSource } from '../src/lib/source.ts';

describe('궁합 전용 도착 주소 (?go=match)', () => {
  it('go=match일 때만 궁합으로 보낸다', () => {
    expect(wantsMatch('?go=match')).toBe(true);
    expect(wantsMatch('?utm_source=instagram&go=match&utm_campaign=match1')).toBe(true);
    expect(wantsMatch('?go=year')).toBe(false);
    expect(wantsMatch('')).toBe(false);
  });
  it('같은 주소의 광고 꼬리표는 그대로 읽힌다', () => {
    expect(readSource('?go=match&utm_source=instagram&utm_medium=paid&utm_campaign=match1', '', '', 'mgsaju.io.kr')).toEqual({ src: 'instagram', medium: 'paid', camp: 'match1' });
  });
});
