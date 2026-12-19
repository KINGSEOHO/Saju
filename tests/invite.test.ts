import { describe, expect, it } from 'vitest';
import type { BirthInput } from '../src/engine/index.ts';
import { decodeInvite, encodeInvite, inviteUrl } from '../src/lib/invite.ts';
import { partnerInput, emptyPartner } from '../src/lib/partnerDraft.ts';

const me: BirthInput = {
  name: '김명경',
  gender: 'female',
  calendar: 'solar',
  year: 1995,
  month: 12,
  day: 25,
  leapMonth: false,
  hour: 3,
  minute: 10,
  longitude: 126.978,
  timeZone: 'Asia/Seoul',
  placeName: '서울',
  mbti: 'INFJ',
  job: '디자이너',
};

describe('궁합 초대 링크', () => {
  it('이름·MBTI·직업은 링크에 담지 않는다', () => {
    const s = decodeURIComponent(encodeInvite(me));
    expect(s).not.toContain('김명경');
    expect(s).not.toContain('INFJ');
    expect(s).not.toContain('디자이너');
  });

  it('받은 쪽에서 보낸 사람의 사주를 그대로 되살린다', () => {
    const patch = decodeInvite(encodeInvite(me))!;
    const back = partnerInput({ ...emptyPartner(), ...patch })!;
    expect([back.gender, back.calendar, back.year, back.month, back.day, back.hour, back.minute, back.placeName]).toEqual(['female', 'solar', 1995, 12, 25, 3, 10, '서울']);
    expect(back.name).toBeFalsy();
  });

  it('태어난 시각을 모르면 모르는 채로 간다', () => {
    const patch = decodeInvite(encodeInvite({ ...me, hour: null, minute: null }))!;
    expect(patch.timeUnknown).toBe(true);
    expect(patch.time).toBe('');
  });

  it('음력·윤달도 그대로 간다', () => {
    const patch = decodeInvite(encodeInvite({ ...me, calendar: 'lunar', leapMonth: true }))!;
    expect([patch.calendar, patch.leap]).toEqual(['lunar', true]);
  });

  it('읽을 수 없는 글자는 버린다', () => {
    expect(decodeInvite('b=abc')).toBeNull();
    expect(decodeInvite('b=19951325')).toBeNull();
    expect(decodeInvite('')).toBeNull();
    // 목록에 없는 도시·엉뚱한 시각은 기본값으로
    const p = decodeInvite('g=m&c=s&b=19900515&t=9999&p=%EC%97%86%EB%8A%94%EA%B3%B3')!;
    expect([p.city, p.timeUnknown]).toEqual(['서울', true]);
  });

  it('주소는 궁합 전용 도착 주소에 꼬리표를 달고, 생일은 # 뒤에만 둔다', () => {
    const u = inviteUrl('https://mgsaju.io.kr/', me, 'kakao');
    const [front, hash] = u.split('#');
    expect(front).toBe('https://mgsaju.io.kr/?go=match&utm_source=kakao&utm_medium=invite&utm_campaign=match_invite');
    expect(front).not.toContain('1995');
    expect(hash.startsWith('iv=')).toBe(true);
  });
});
