/**
 * 궁합 초대 링크 — 결과 화면에서 '친구·연인한테 궁합 물어보기'를 누르면, 보내는 사람의 생일이 든 링크를 만든다.
 * 받은 사람이 열면 보낸 사람이 '상대' 칸에 미리 채워져 있어, 자기 생일만 넣으면 둘의 궁합이 나온다.
 *
 *  - 링크에는 궁합 계산에 꼭 필요한 것만 담는다: 성별 · 양력/음력 · 생년월일 · 태어난 시각 · 태어난 곳(목록에 있는 도시 이름).
 *    이름 · MBTI · 직업은 담지 않는다.
 *  - 주소의 # 뒤(해시)에만 담는다 — 우리 서버(사이트 파일을 주는 곳)로는 가지 않는다. 카카오톡으로 보낼 때는 링크 글자가 카카오를 거친다.
 *  - 받은 쪽에서는 이번 탭(sessionStorage)의 상대 칸에만 넣고, 주소에서 곧바로 지운다.
 *  - 재회 결과와 궁합 결과는 여기에 담지 않는다.
 */
import type { BirthInput } from '../engine/index.ts';
import { CITIES } from '../engine/timezone.ts';
import { emptyPartner, savePartner, type PartnerDraft } from './partnerDraft.ts';
import { STORAGE } from './storageKeys.ts';

const PREFIX = '#iv=';
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** 보내는 사람의 입력 → 링크에 담을 글자 (이름·MBTI·직업은 뺀다) */
export function encodeInvite(i: BirthInput): string {
  const q = new URLSearchParams();
  q.set('g', i.gender === 'male' ? 'm' : 'f');
  q.set('c', i.calendar === 'solar' ? 's' : 'l');
  q.set('b', `${pad(i.year, 4)}${pad(i.month)}${pad(i.day)}`);
  if (i.leapMonth) q.set('lp', '1');
  if (i.hour !== null) q.set('t', `${pad(i.hour)}${pad(i.minute ?? 0)}`);
  if (i.placeName && CITIES.some((c) => c.name === i.placeName)) q.set('p', i.placeName);
  return q.toString();
}

/** 링크의 글자 → 상대 칸에 넣을 값. 읽을 수 없으면 null */
export function decodeInvite(qs: string): Partial<PartnerDraft> | null {
  const q = new URLSearchParams(qs);
  const b = q.get('b') ?? '';
  if (!/^(19|20)\d{6}$/.test(b)) return null;
  const month = Number(b.slice(4, 6));
  const day = Number(b.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const t = q.get('t') ?? '';
  const timeOk = /^\d{4}$/.test(t) && Number(t.slice(0, 2)) < 24 && Number(t.slice(2)) < 60;
  const city = q.get('p') ?? '';
  return {
    gender: q.get('g') === 'f' ? 'female' : 'male',
    calendar: q.get('c') === 'l' ? 'lunar' : 'solar',
    ymd: b,
    leap: q.get('lp') === '1',
    time: timeOk ? t : '',
    timeUnknown: !timeOk,
    city: CITIES.some((c) => c.name === city) ? city : '서울',
  };
}

/** 보낼 주소 — 궁합 전용 도착 주소(?go=match)에 꼬리표를 달고, # 뒤에 보내는 사람 정보를 붙인다 */
export function inviteUrl(base: string, i: BirthInput, source: string): string {
  return `${base}?go=match&utm_source=${source}&utm_medium=invite&utm_campaign=match_invite${PREFIX}${encodeInvite(i)}`;
}

/**
 * 사이트를 열 때 한 번 — 초대 링크로 들어왔으면 보낸 사람을 상대 칸에 넣고 주소에서 지운다.
 * 초대 링크였으면 true (main.tsx가 기록을 남긴다)
 */
export function captureInvite(): boolean {
  try {
    if (!location.hash.startsWith(PREFIX)) return false;
    const patch = decodeInvite(location.hash.slice(PREFIX.length));
    // 생일이 든 글자를 주소창과 방문 기록에 남기지 않는다
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    if (!patch) return false;
    savePartner({ ...emptyPartner(), ...patch, shown: true });
    sessionStorage.setItem(STORAGE.go, 'match');
    sessionStorage.setItem(STORAGE.invite, '1');
    return true;
  } catch {
    return false;
  }
}

/** 초대 링크로 들어온 방문인지 (이번 탭) */
export function invited(): boolean {
  try {
    return sessionStorage.getItem(STORAGE.invite) === '1';
  } catch {
    return false;
  }
}
