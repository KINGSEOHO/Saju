/**
 * 카드 전부 열기 — 잠긴 세부 풀이 카드의 무료 앞부분 뒤에 놓는 결제 상자 (가린 자리는 회색 줄).
 * 결제 흐름(전에 결제한 적 있나요? → 금액 확인 → 결제창)은 고민 리포트와 같은 틀(Premium)을 쓴다.
 * 고민 리포트 · 신년운세 · 전체 묶음 · 궁합 가운데 무엇이든 산 사람에게는 이 상자가 나오지 않는다 (lib/entitlements.ts의 cards).
 */
import type { SajuAnalysis } from '../engine/index.ts';
import { TOSS } from '../config/toss.ts';
import { cardsOffers, concernOffers, sajuKey } from '../lib/entitlements.ts';
import { CARDS_YEAR_LIVE } from '../lib/next.ts';
import { seasonKey } from '../report/season.ts';
import { Premium, useUnlock } from './Premium.tsx';

/** 상자 제목 — 그 카드에서 더 열리는 것 + 나머지 카드 */
const LEAD: Record<string, string> = {
  luck: '이번 달 할 일·피할 일과 나머지 카드 6장 전부 열기',
  webtoon: '인생 웹툰 2~4화와 나머지 카드 6장 전부 열기',
  mbti: '네 가지 축 비교·강점과 약점, 그리고 나머지 카드 6장 전부 열기',
  job: '지금 준비할 것·움직이기 좋은 해와 나머지 카드 6장 전부 열기',
  cross: '종합 요약·상세 교차 포인트와 나머지 카드 6장 전부 열기',
  detail: '힘의 세기·필요한 기운·글자끼리의 사이와 나머지 카드 6장 전부 열기',
  chart: '지장간·12운성·12신살 세부 표와 나머지 카드 6장 전부 열기',
};

export function CardsGate({ a, card }: { a: SajuAnalysis; card: string }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  const offers = u.deal(cardsOffers(u.ent));
  // 보조 선택지 — 신년운세를 사면 카드도 함께 열린다. 할인 코드를 넣었으면 두 값 모두 할인된 값으로 견준다
  const yo = !TOSS && CARDS_YEAR_LIVE ? u.deal(concernOffers(u.ent, 'year')).find((o) => o.kind === 'one') : undefined;
  const year = yo && offers[0] && yo.cost > offers[0].cost ? { name: u.ent.season.title, cost: yo.cost, more: yo.cost - offers[0].cost } : undefined;
  return (
    <Premium
      id="cards"
      title="카드 전부 열기"
      what="카드 전부 열기 — 세부 풀이 카드 6장의 나머지와 인생 웹툰 2~4화"
      items={[]}
      locked={!u.ent.cards}
      offers={offers}
      fresh={u.ent.first}
      onTake={(o, buyer) => u.buy(o, null, undefined, buyer)}
      onRedeem={u.redeem}
      onPass={u.pass}
      cards={{ card, lead: LEAD[card] ?? '나머지 카드 6장 전부 열기', year }}
    >
      {null}
    </Premium>
  );
}
