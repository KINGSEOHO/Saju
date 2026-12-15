/**
 * 궁합 전용 도착 주소 — 주소 꼬리표에 go=match가 있으면(예: /?go=match&utm_source=…) 내 생일을 넣은 뒤 곧바로 궁합 입력 칸을 펼친다.
 * 이번 탭(sessionStorage)에만 표시해 두고, 결과 화면이 한 번 읽고 지운다. 들어온 경로(utm 꼬리표)는 lib/source.ts가 따로 기억한다.
 */
import { STORAGE } from './storageKeys.ts';

export const wantsMatch = (search: string): boolean => new URLSearchParams(search).get('go') === 'match';

/** 사이트를 열 때 한 번 */
export function captureGo(): void {
  try {
    if (wantsMatch(location.search)) sessionStorage.setItem(STORAGE.go, 'match');
  } catch {
    /* 저장이 막힌 브라우저에서는 보통 화면으로 */
  }
}

/** 궁합을 보러 온 방문인지 (아직 궁합 칸을 열어 주지 않았을 때만 참) */
export function goMatchWanted(): boolean {
  try {
    return sessionStorage.getItem(STORAGE.go) === 'match';
  } catch {
    return false;
  }
}

/** 결과 화면이 읽고 지운다 */
export function takeGoMatch(): boolean {
  const on = goMatchWanted();
  try {
    if (on) sessionStorage.removeItem(STORAGE.go);
  } catch {
    /* noop */
  }
  return on;
}
