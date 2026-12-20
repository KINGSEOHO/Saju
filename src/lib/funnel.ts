/**
 * 단계별 측정 — 사이트에 들어온 사람이 결제까지 단계마다 몇 명 남는지 센다.
 *   접속 → 결과 봄 → 고민 리포트 펼침 → 상세나 가격 화면까지 봄 → 결제 버튼 → 결제 완료
 *
 * 보내는 것: 단계 이름 · 어느 고민인지(item) · 고른 선택지(offer) · 금액(amount) · 이 기기의 무작위 번호(sessionId),
 * 보낸 시각(lib/api.ts가 붙이는 meta.at — 다시 보낸 기록의 날짜를 맞추려고),
 * 그리고 2026-12-01부터 들어온 경로(lib/source.ts — 주소 꼬리표·앱 종류·넘어온 사이트 도메인)뿐.
 * 2026-12-04부터 결과 화면에서 남기는 기록에는 연령대(만 나이를 10살 단위로 묶은 값)도 붙인다 — 생년월일은 보내지 않는다.
 * 카드·질문·웹툰을 어디까지 봤는지도 같은 방식으로 남긴다 (PLAY_EVENTS).
 * 이름·생년월일·출생 시각·상대 정보는 보내지 않는다.
 * 같은 단계·같은 항목은 한 번 방문(탭)에 한 번만 센다 — 펼쳤다 접었다 해도 한 번.
 * 시안(PAYWALL_DEMO)에서는 어디에도 보내지 않고, 이 기기 안에만 남겨 시안 상자에서 확인한다.
 */
import { cardsLive, PAYWALL_DEMO } from '../config/plans.ts';
import { inApp } from './inapp.ts';
import { send, sessionId } from './api.ts';
import { pixel } from './pixel.ts';
import { sourceMeta } from './source.ts';

export type Step = 'visit' | 'analyze' | 'concern_open' | 'match_result' | 'detail_view' | 'lock_view' | 'pay_click' | 'pay_open' | 'paid' | Drop | Play | LoginStep | ShareStep;
/**
 * 결제 단계 — 결제 버튼(pay_click) → 확인 창에서 '결제하기'를 눌러 결제창을 엶(pay_open) → 결제 완료(paid) 또는 빠져나감(Drop).
 * 이 기록에는 지금 앱 안 브라우저 종류(app)를 꼭 붙인다 — 결제창에서 다른 브라우저로 돌아온 경우도 알 수 있게.
 */
export const PAY_STEPS: Step[] = ['pay_click', 'pay_open', 'paid', 'pay_back', 'pay_cancel', 'pay_fail'];
/** 2026-12-23 00:00 한국 시각 — 고른 결제수단(method)과 결제가 안 된 까닭(why)은 처리방침 시행일부터 남긴다 */
export const PAY_META_FROM = Date.UTC(2026, 11, 22, 15);
/**
 * 무료 화면을 어디까지 즐겼는지 — 질문에 답함(hit_answer: 몇 번째 · 답) · 카드 뒤집음(card_flip) · 카드 풀이 엶(card_open) ·
 * 웹툰 회차 엶(toon_ep) · 그 회차의 마지막 컷까지 봄(toon_end). 단계별 표에는 넣지 않는다.
 */
export type Play = 'hit_answer' | 'card_flip' | 'card_open' | 'toon_ep' | 'toon_end';
export const PLAY_EVENTS: Play[] = ['hit_answer', 'card_flip', 'card_open', 'toon_ep', 'toon_end'];
/** 공유 — 공유 버튼을 눌러 실제로 보냄(share_click: item 어느 버튼 · offer 어느 길 kakao/sheet/link/insta/save) · 궁합 초대 링크로 사이트를 엶(invite_open). 단계별 표에는 넣지 않는다 */
export type ShareStep = 'share_click' | 'invite_open';
export const SHARE_EVENTS: ShareStep[] = ['share_click', 'invite_open'];
/** 카카오 로그인 — 버튼 누름(login_start: 어느 자리) · 마침(login_done) · 다른 창으로 돌아와 끊김(login_fail). 단계별 표에는 넣지 않는다 */
export type LoginStep = 'login_start' | 'login_done' | 'login_fail';
export const LOGIN_EVENTS: LoginStep[] = ['login_start', 'login_done', 'login_fail'];
/** 결제 버튼을 누른 뒤 빠져나간 경우 — 금액 확인 창을 결제 전에 닫음(pay_back) · 결제창을 닫음(pay_cancel) · 결제나 확인이 안 됨(pay_fail). 단계별 표에는 넣지 않고 따로 센다 */
export type Drop = 'pay_back' | 'pay_cancel' | 'pay_fail';
export const DROP_EVENTS: Drop[] = ['pay_back', 'pay_cancel', 'pay_fail'];
/** 서버·시트가 받는 이벤트 종류 (docs/google-apps-script.gs, server/index.mjs와 같게) */
export const FUNNEL_EVENTS: Exclude<Step, Drop | Play | LoginStep | ShareStep>[] = ['visit', 'analyze', 'concern_open', 'match_result', 'detail_view', 'lock_view', 'pay_click', 'paid'];

export type FunnelMeta = Record<string, string | number | boolean>;

export interface FunnelLogItem {
  step: Step;
  meta: FunnelMeta;
  at: number;
}

/** 결과 화면이 알려 준 연령대 (10살 단위) — 그 뒤의 기록에 붙인다. 픽셀에는 보내지 않는다 */
let ageGroup: number | null = null;
/** 태어난 해(양력, 4자리) — 광고를 나이 구간별로 나눠 보려고 연령대보다 잘게 남긴다. 월·일·시각은 보내지 않는다. 픽셀에는 보내지 않는다 */
let birthYear: number | null = null;
export function setFunnelAge(age: number | null, year: number | null = null): void {
  ageGroup = age === null ? null : Math.floor(age / 10) * 10;
  birthYear = year !== null && Number.isInteger(year) && year >= 1900 && year <= 2100 ? year : null;
}

const SENT_KEY = 'mg_funnel_sent';
const LOG_KEY = 'mg_funnel_log';

// 저장이 안 되는 환경(사생활 보호 창 등)에서도 이번 화면 안에서는 한 번만 세도록
const memory = new Set<string>();
/** 시안에서 저장이 안 될 때 쓰는 기록 */
const memLog: FunnelLogItem[] = [];

function seen(key: string): boolean {
  if (memory.has(key)) return true;
  try {
    const list = JSON.parse(sessionStorage.getItem(SENT_KEY) ?? '[]') as string[];
    if (list.includes(key)) {
      memory.add(key);
      return true;
    }
    sessionStorage.setItem(SENT_KEY, JSON.stringify([...list, key].slice(-200)));
  } catch {
    /* 이번 화면에서만 */
  }
  memory.add(key);
  return false;
}

/**
 * 한 단계를 남긴다. once = false면 같은 단계라도 매번 남긴다 (결과 봄 · 결제 완료).
 * 실패해도 화면에는 아무 영향이 없다.
 */
export function track(step: Step, meta: FunnelMeta = {}, once = true): void {
  const key = [step, meta.item, meta.offer, meta.card].filter((x) => x !== undefined && x !== '').join(':');
  // 새 기록(질문 답·카드·웹툰)과 연령대는 처리방침 시행일(2026-12-05)부터
  const live = cardsLive();
  if (!live && (PLAY_EVENTS as Step[]).includes(step)) return;
  if (once && seen(key)) return;
  pixel(step, meta);
  if (PAY_STEPS.includes(step)) {
    const app = inApp();
    if (app) meta = { ...meta, app };
    if (!PAYWALL_DEMO && Date.now() < PAY_META_FROM) {
      meta = { ...meta };
      delete meta.method;
      delete meta.why;
    }
  }
  if (live && ageGroup !== null) meta = { ...meta, ageGroup };
  if (live && birthYear !== null) meta = { ...meta, birthYear };
  if (PAYWALL_DEMO) {
    const item = { step, meta, at: Date.now() };
    memLog.push(item);
    try {
      sessionStorage.setItem(LOG_KEY, JSON.stringify([...funnelLog(), item].slice(-60)));
    } catch {
      /* 이번 화면에서만 (memLog) */
    }
    window.dispatchEvent(new Event('mg-funnel'));
    return;
  }
  // 들어올 때 기억한 경로(sourceMeta)를 붙이되, 결제 단계의 app은 지금 브라우저 것을 쓴다
  void send('events', { sessionId: sessionId(), type: step, meta: { ...sourceMeta(), ...meta } });
}

/** 시안 전용 — 이 기기에서 남긴 단계 (보내지 않은 것) */
export function funnelLog(): FunnelLogItem[] {
  try {
    const raw = sessionStorage.getItem(LOG_KEY);
    return raw ? (JSON.parse(raw) as FunnelLogItem[]) : [];
  } catch {
    return [...memLog];
  }
}

/** 시안 전용 — 처음 들어온 사람처럼 다시 세기 */
export function clearFunnel(): void {
  memory.clear();
  memLog.length = 0;
  try {
    sessionStorage.removeItem(SENT_KEY);
    sessionStorage.removeItem(LOG_KEY);
  } catch {
    /* noop */
  }
  window.dispatchEvent(new Event('mg-funnel'));
}

/** 화면·관리 화면에 쓰는 이름 */
export const STEP_LABEL: Record<Step, string> = {
  visit: '사이트 접속',
  analyze: '결과 봄',
  concern_open: '고민 리포트 펼침',
  match_result: '궁합·재회 결과 봄',
  detail_view: '상세까지 봄',
  lock_view: '가격 화면 봄',
  pay_click: '결제 버튼 누름',
  pay_open: '결제창 엶',
  paid: '결제 완료',
  pay_back: '확인 창 닫음',
  pay_cancel: '결제창 닫음',
  pay_fail: '결제 안 됨',
  hit_answer: '질문에 답함',
  card_flip: '카드 뒤집음',
  card_open: '카드 풀이 엶',
  toon_ep: '웹툰 회차 엶',
  toon_end: '웹툰 마지막 컷',
  login_start: '카카오 로그인 누름',
  login_done: '카카오 로그인 마침',
  login_fail: '카카오 로그인 끊김',
  share_click: '공유함',
  invite_open: '궁합 초대 링크로 엶',
};

export const ITEM_LABEL: Record<string, string> = {
  career: '이직·진로',
  love: '연애·결혼',
  money: '돈',
  exam: '시험·합격',
  year: '신년운세',
  match: '궁합·재회',
  compat: '궁합',
  reunion: '재회',
  cards: '카드 전부 열기',
};
