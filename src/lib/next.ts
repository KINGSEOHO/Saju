/**
 * '카드 전부 열기'(2,900원)를 산 사람을 고민 리포트로 잇는 세 자리 (2026-12, 마케팅 요청).
 *  - a: 웹툰 2화·3화의 마지막 컷 뒤 상자
 *  - b: 결제 완료 창의 맞춤 고민 한 가지
 *  - c: 결제 완료 창에서만 보여 주는 '다음 리포트 하나 반값'(기존 할인 코드)
 * 아직 실제 사이트에서는 켜지 않았다 — 시안에서만 보인다 (시안에서는 주소에 ?p7=ab 처럼 붙여 골라 볼 수 있다).
 * 켤 때는 NEXT_LIVE의 그 글자를 true로 바꾼다. 토스 안 미니앱에서는 쓰지 않는다.
 */
import { useSyncExternalStore } from 'react';
import { PAYWALL_DEMO } from '../config/plans.ts';
import { TOSS } from '../config/toss.ts';
import type { SajuAnalysis } from '../engine/index.ts';
import type { ConcernId } from '../report/concernList.ts';
import { STORAGE } from './storageKeys.ts';

export type NextPart = 'a' | 'b' | 'c';
export const NEXT_LIVE: Record<NextPart, boolean> = { a: false, b: false, c: false };

/** 주소에 ?p7=ab 처럼 붙여 들어오면 이번 탭에서 그 파트를 미리 본다 (결제창에 다녀와도 이어지게 탭에 적어 둔다) */
export function captureNextPreview(): void {
  try {
    const v = new URLSearchParams(location.search).get('p7');
    if (v !== null) sessionStorage.setItem(STORAGE.nextPreview, v.toLowerCase().replace(/[^abc]/g, ''));
  } catch {
    /* 저장이 안 되는 브라우저 — 미리보기만 안 된다 */
  }
}

export function nextOn(p: NextPart): boolean {
  if (TOSS) return false;
  if (NEXT_LIVE[p]) return true;
  // 실제 사이트에서는 ?p7= 미리보기도 아직 열지 않았다 (사용자 허락 전) — 시안에서만 본다
  if (!PAYWALL_DEMO) return false;
  try {
    // 시안에서는 모두 켜 두되, ?p7= 로 골라 볼 수도 있다
    const v = sessionStorage.getItem(STORAGE.nextPreview);
    return v === null ? PAYWALL_DEMO : v.includes(p);
  } catch {
    return PAYWALL_DEMO;
  }
}

/** 어느 자리에서 그 리포트로 넘어왔는지 — 가격 화면 봄·결제 버튼·결제 완료 기록의 '카드' 칸에 남긴다 */
export type Via = 'toon_ep2_end' | 'toon_ep3_end' | 'pay_done_reco' | 'pay_done_mg50';
const via = new Map<string, Via>();
export function setVia(item: string, v?: Via): void {
  if (v) via.set(item, v);
  else via.delete(item);
}
export const viaOf = (item: string): Via | undefined => via.get(item);

/** 사주에서 가장 두드러진 고민 한 가지와 그 까닭 — 이미 연 리포트는 건너뛴다. 모두 열려 있으면 null */
export type NextId = Extract<ConcernId, 'career' | 'money' | 'love' | 'year'>;
export function pickNext(a: SajuAnalysis, open: (id: NextId) => boolean): { id: NextId; why: string } | null {
  const gp = a.elements.groupPercent;
  const top = (Object.keys(gp) as (keyof typeof gp)[]).reduce((x, y) => (gp[y] > gp[x] ? y : x));
  const order: { id: NextId; why: string; hit: boolean }[] = [
    { id: 'career', why: '사주에서 자리와 책임의 기운(관성)이 가장 커요.', hit: top === '관성' },
    { id: 'money', why: '사주에서 돈과 결과의 기운(재성)이 가장 커요.', hit: top === '재성' },
    { id: 'love', why: '사주에 사람을 끄는 기운(도화)이 있어요.', hit: a.sinsal.some((s) => s.name.startsWith('도화')) },
    { id: 'year', why: '', hit: true },
  ];
  // 미성년자에게는 이직·연애를 권하지 않는다
  const ok = (id: NextId) => !open(id) && (a.age >= 20 || id === 'year');
  const first = order.find((o) => o.hit && ok(o.id));
  if (first) return { id: first.id, why: first.why };
  const rest = (['year', 'career', 'money', 'love'] as NextId[]).find(ok);
  return rest ? { id: rest, why: '' } : null;
}

/** 결제 완료 창(App에 하나)이 읽는 '다음 한 가지' — 결과 화면이 그 사람 사주로 채워 둔다 */
export interface NextCtx {
  id: NextId;
  title: string;
  why: string;
  ask: string;
  /** 그 리포트에 들어 있는 답 하나 (답 자리는 빈칸) */
  teaser: string;
  cost: number;
  /** 할인 코드를 아직 쓸 수 있으면 반값 */
  half: number | null;
  go: (v: Via) => void;
}
let ctx: NextCtx | null = null;
const subs = new Set<() => void>();
export function setNextCtx(next: NextCtx | null): void {
  ctx = next;
  subs.forEach((f) => f());
}
export const useNextCtx = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => ctx,
  );
