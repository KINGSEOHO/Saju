/**
 * 과금 구조 설정 (기능 플래그)
 *
 * 현재는 베타 무료(BETA_FREE = true) — 모든 섹션이 열려 있다.
 * 유료 전환 시 BETA_FREE 를 false 로 바꾸면 고민 리포트 상세가 잠기고, 무료 칸에서 '언제' 이야기를 덜어 낸다(TRIM_FREE).
 * 설계 근거는 docs/MONETIZATION.md 참고.
 */
import type { SectionId } from '../report/generate.ts';
import { STORAGE } from '../lib/storageKeys.ts';

/**
 * 정식 판매 중이면 false. 모두 열어 두는 빌드는 VITE_ALL_FREE=1일 때만 — 운영자 전용 미리보기(scripts/preview-artifact.mjs --owner)에서만 쓴다.
 * 실제 사이트 배포(deploy-pages.yml)는 이 값을 넣지 않는다.
 */
export const BETA_FREE = import.meta.env.VITE_ALL_FREE === '1';

/**
 * 무료 풀이 리포트에서 앞부분(이야기 첫 문단 · 핵심 첫 묶음)만 보여 줄 주제 — 나머지는 그 고민 리포트(연애·결혼 · 이직·진로 · 돈)에서.
 * 성향·건강은 다 보여 준다 (건강은 겁을 주고 파는 인상을 주지 않도록). TRIM_FREE일 때만.
 */
export const PREMIUM_SECTIONS: SectionId[] = ['love', 'career', 'wealth'];

/**
 * 궁합 · 재회의 상세 리포트(ui/Premium.tsx로 감싼 부분)도 BETA_FREE를 따른다.
 *  - 궁합: 반복되는 다툼 · 서로에게 하는 말 · MBTI 대화 가이드 · 앞으로 10년 · 오래 가려면
 *  - 재회: 연락하기 좋은 달 · 피할 달 · 지금 할 일 · 다시 만난다면 하는 말
 * 점수·잘 맞는 점·부딪히는 점·띠/MBTI 한 줄은 무료로 둔다.
 */

/**
 * 가격 (원) — 2026년 10월 다른 사주 서비스 가격을 보고 정했다 (docs/MONETIZATION.md 0절).
 *  - 웹 사주 리포트는 한 건 9,900원대가 많고, 신년운세 상품권은 8,800~18,700원, 궁합은 5천 원 안팎.
 *  - 처음 보는 사이트라 단건은 그보다 낮게 둔다.
 *  - '전부 열기'는 처음 9,900원이었다가 2026년 11월 19,900원으로 올렸다 (하나씩 사면 22,500원 — 묶음이 여전히 2,600원 싸다).
 * 무료로 통째로 열어 주는 고민은 없다 (가장 궁금한 고민을 공짜로 풀면 살 이유가 사라진다).
 * 결제를 판 뒤(TRIM_FREE)로는 고민마다 어떤 답이 들어 있는지만 보여 주고, 한 줄 답·이유도 상세 리포트 몫이다 (잠금 화면 규칙, CLAUDE.md 3절).
 */
/**
 * 토스 안 미니앱(VITE_TOSS=1)의 값 — 토스 인앱 결제는 '공급가(10원 단위) + 부가세 10%'로만 값을 정할 수 있어서 웹과 몇십 원 다르다.
 *   공급가 3,500 → 3,850원 · 6,300 → 6,930원 · 18,000 → 19,800원 · 4,500 → 4,950원 · 2,600 → 2,860원 (콘솔에 등록한 상품 값과 같아야 한다)
 */
const TOSS_PRICES = { concern: 3850, year: 6930, all: 19800, partner: 4950, first: 1870, cards: 2860 };
const WEB_PRICES = {
  /** 고민 하나 상세 — 이직·진로, 연애·결혼, 돈, 시험·합격 */
  concern: 3900,
  /** 그해 신년운세(입춘이 지나면 '올해 운세') 상세 — 해마다 따로 산다 */
  year: 6900,
  /** 전부 열기 — 고민 4개 + 그해 신년운세. 하나씩 산 금액은 빼 준다 */
  all: 19900,
  /** 궁합·재회 상세 — 상대 한 명마다 (그 사람과의 궁합·재회가 함께 열린다) */
  partner: 4900,
  /** 첫 결제 혜택 — 아직 한 번도 결제하지 않은 계정이 고민 하나(신년운세 빼고)를 처음 열 때만 */
  first: 1900,
  /** 카드 전부 열기 — 세부 풀이 카드 6장의 나머지와 인생 웹툰 2~4화. 고민 리포트·신년운세·전체 묶음·궁합 가운데 무엇이든 산 사람에게는 함께 열린다 */
  cards: 2900,
};
export const PRICES = import.meta.env.VITE_TOSS === '1' ? TOSS_PRICES : WEB_PRICES;

/**
 * 할인 코드 — 누구나 같은 글자를 넣는 공개 코드. 전체 묶음(PRICES.all)만 반값이고, 구매 코드 하나에 결제 한 건만 할인된다.
 * 카드·고민 하나·신년운세·궁합·재회는 정가 그대로다 (2027-01 사용자 결정 — 그전에는 모든 상품 반값이었다).
 * 2027년 1월 31일(한국 시각)까지. 토스 안 미니앱에서는 쓰지 않는다. 값은 서버가 다시 계산한다 (lib/entitlements.ts checkPurchase).
 */
export const PROMO = { code: 'MG50', name: '50% 할인 코드', until: Date.UTC(2027, 0, 31, 15), untilLabel: '2027년 1월 31일' };
/** 할인된 값 — 10원 단위로 맞춘다 */
export const promoPrice = (list: number) => Math.round(list / 2 / 10) * 10;
export const promoLive = (now = Date.now()) => now < PROMO.until;
/** 'mg 50' → 'MG50' (그 코드가 아니면 null) */
export const normalizePromo = (raw: string) => (raw.toUpperCase().replace(/[^0-9A-Z]/g, '') === PROMO.code ? PROMO.code : null);
/**
 * 결제 규칙 스위치 — PG 심사에 맞춰 출시 때는 '정해진 상품표' 그대로 판다 (2026-10 결정).
 *  - welcome: 첫 결제 1,900원 혜택. PG 승인 뒤에 켠다 (켤 때 정가 3,900원도 함께 보여 준다).
 *  - topup: '전부 열기'에서 이미 산 금액을 빼 주는 차액 결제. 출시 때는 끈다 — 결제 금액이 사람마다 달라지지 않게.
 */
export const OFFER_RULES = { welcome: false, topup: false };
export type OfferRules = typeof OFFER_RULES;

/**
 * 심사용 접속 — 결제대행사·카드사 심사 담당자가 사이트에서 구매 버튼을 직접 눌러 볼 수 있게 한다.
 * 심사용 주소(`?review=○○○`, ○○○는 저장소 변수 REVIEW_TOKEN)로 들어온 브라우저에서만 켜지고(이후 그 브라우저에는 계속),
 * 결제는 포트원 **테스트 채널**로만 한다 (config/backend.ts). 일반 방문자에게는 아무것도 달라지지 않는다.
 * 토큰이 비어 있으면 이 기능은 꺼져 있다.
 */
export function reviewOn(search: string, stored: string | null, token: string): boolean {
  if (!token) return false;
  return new URLSearchParams(search).get('review') === token || stored === token;
}
function detectReview(): boolean {
  if (typeof location === 'undefined') return false;
  const token = ((import.meta.env as Record<string, string | undefined>).VITE_REVIEW_TOKEN ?? '').trim();
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(STORAGE.review);
  } catch {
    /* 저장이 안 되는 브라우저 — 주소에 토큰이 있을 때만 */
  }
  const on = reviewOn(location.search, stored, token);
  if (on && stored !== token) {
    try {
      localStorage.setItem(STORAGE.review, token);
    } catch {
      /* 이번 화면에서만 */
    }
  }
  return on;
}
/** 결제를 정식으로 연 뒤(BETA_FREE=false)에는 꺼진다 — 테스트 채널로 리포트를 여는 길이 되지 않게 */
export const REVIEW = BETA_FREE && detectReview();

/** 미리보기·심사용 접속에서 결제 흐름을 보여 준다 (미리보기: node scripts/preview-artifact.mjs --paywall) */
export const PAYWALL_DEMO = import.meta.env.VITE_PAYWALL_DEMO === '1' || REVIEW;

/**
 * 결제를 팔 때(과 그 시안) 무료 칸에서 고민 리포트·신년운세와 겹치는 '언제' 이야기를 덜어 낸다.
 *  - 풀이 리포트: 연애·일·돈은 앞부분만 (PREMIUM_SECTIONS)
 *  - 운의 흐름: 다음 달 풀이, 올해 뒤 해마다의 한 줄 풀이를 빼고 점수만
 * 지금 실제 사이트(베타·결제 전)는 다 보여 준다 — 살 수 없는데 무료만 줄이면 이용자에게 손해라서.
 */
export const TRIM_FREE = PAYWALL_DEMO || !BETA_FREE;

/**
 * 세부 풀이 카드의 무료 범위 — 결제를 팔 때(과 그 시안)는 카드마다 앞부분만 무료이고, 나머지는 '카드 전부 열기'(PRICES.cards)로 연다.
 *  - 무료: 결론과 근거, '평소의 나' 질문, 풀이 리포트 카드 전체, 인생 웹툰 1화, 나머지 카드 6장의 앞부분, 만세력의 원국표·시간 보정 내역·용어 사전
 *  - 잠금: 운의 흐름 · MBTI×사주 · 지금 하는 일과 나 · 교차 검증 · 전문 분석 · 만세력(세부 표)의 나머지, 인생 웹툰 2~4화
 * 가린 글은 결제 전에는 화면에 넣지 않는다 (회색 줄만 그린다).
 * 시행일(CARDS_FROM, 2026-12-05 한국 시각 0시)부터 켜져 있다 — 예고 기간 없이 바로 켜기로 사용자가 정했다. 시안에서는 늘 켜져 있다.
 */
export const CARDS_FROM = Date.UTC(2026, 11, 4, 15);
export const CARDS_FROM_LABEL = '12월 5일';
/** 카드 상품을 파는 중인지 — 새 기록(질문 답·카드·웹툰·연령대)도 이때부터 남긴다 (처리방침 시행일이 같다) */
export const cardsLive = (now = Date.now()) => PAYWALL_DEMO || now >= CARDS_FROM;
export const CARDS_LOCK = TRIM_FREE && cardsLive();

/**
 * 리뷰에서 지불 의향을 물을 가격 (원) — 실제로 팔 가격과 같은 칸으로 묻는다
 * (첫 결제 1,900원 · 고민 하나 3,900원 · 신년운세 6,900원 · 전부 열기 9,900원)
 */
export const PRICE_OPTIONS = [
  { id: 'free_only', label: '무료' },
  { id: 'p1900', label: '1,900원' },
  { id: 'p3900', label: '3,900원' },
  { id: 'p6900', label: '6,900원' },
  { id: 'p9900', label: '9,900원' },
] as const;

/** 가격 표시 이름 — 예전에 받은 응답(990원~29,900원)도 통계에서 읽을 수 있게 남겨 둔다 */
export const PRICE_LABEL: Record<string, string> = {
  free_only: '무료',
  p990: '990원',
  p1900: '1,900원',
  p1990: '1,990원',
  p2900: '2,900원',
  p3900: '3,900원',
  p4900: '4,900원',
  p6900: '6,900원',
  p9900: '9,900원',
  p19900: '19,900원',
  p29900: '29,900원 이상',
};
/** 통계에서 가격 순서 */
export const PRICE_ORDER = ['free_only', 'p990', 'p1900', 'p1990', 'p2900', 'p3900', 'p4900', 'p6900', 'p9900', 'p19900', 'p29900'];

/** 유료화 후보 기능 — 리뷰에서 수요 조사 */
export const FEATURE_OPTIONS = [
  { id: 'monthly', label: '월별 상세 운세 (매달 업데이트)' },
  { id: 'compat', label: '궁합 (두 사람 비교 분석)' },
  { id: 'daeun_detail', label: '대운별 10년 상세 해설' },
  { id: 'pdf', label: 'PDF 리포트 저장·인쇄' },
  { id: 'expert', label: '전문가 1:1 상담 연결' },
  { id: 'career_deep', label: '직업·이직 심층 분석' },
  { id: 'date_pick', label: '택일 (이사·계약·결혼 날짜)' },
  { id: 'name', label: '작명·개명 분석' },
] as const;
