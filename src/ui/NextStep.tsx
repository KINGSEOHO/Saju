/**
 * '카드 전부 열기'를 산 사람을 고민 리포트로 잇는 자리 (lib/next.ts의 스위치가 켜진 곳에서만).
 *  - ToonNext: 웹툰 2화·3화의 마지막 컷 뒤 상자
 *  - NextReco: 결제 완료 창이 읽을 '다음 한 가지'를 그 사람 사주로 채워 둔다 (화면에는 아무것도 그리지 않는다)
 */
import { useEffect } from 'react';
import { PRICES, promoLive, promoPrice } from '../config/plans.ts';
import type { SajuAnalysis } from '../engine/index.ts';
import { concernOffers, isOpen, promoUsed, sajuKey } from '../lib/entitlements.ts';
import { nextOn, pickNext, setNextCtx, type NextId, type Via } from '../lib/next.ts';
import { concernMeta, concernsFor, teaserOf } from '../report/concernList.ts';
import { seasonKey } from '../report/season.ts';
import { CAN_PAY, useUnlock } from './Premium.tsx';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 웹툰 회차 → 이어지는 리포트 (2화 일과 나 → 이직·진로, 3화 인생 연대기 → 신년운세) */
const TOON: Record<number, { id: NextId; via: Via; lead: (year: number) => string; sub: string }> = {
  2: { id: 'career', via: 'toon_ep2_end', lead: () => '지금 버틸 자리일까요, 옮길 자리일까요?', sub: '옮기기 좋은 달과 사표를 미뤄야 할 달을 이직·진로 리포트에서 짚어 드려요.' },
  3: { id: 'year', via: 'toon_ep3_end', lead: (y) => `${y}년, 기회의 달과 조심할 달은 언제일까요?`, sub: '열두 달 흐름을 달마다 짚고, 연애·일·돈·건강을 나눠 알려 드려요.' },
};

export function ToonNext({ a, ep, onGo }: { a: SajuAnalysis; ep: number; onGo: (id: NextId, via: Via) => void }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  const t = TOON[ep];
  if (!t || !CAN_PAY || !nextOn('a') || !concernsFor(a).some((c) => c.id === t.id) || (a.age < 20 && t.id !== 'year')) return null;
  const c = concernMeta(t.id, a);
  const open = isOpen(u.ent, t.id);
  const cost = u.deal(concernOffers(u.ent, t.id)).find((o) => o.kind === 'one')?.cost;
  return (
    <aside className="no-print panel mt-8 text-center" aria-label={`${c.title} 리포트로 가기`} data-toon-next={t.id}>
      <p className="font-serif text-title3 font-bold text-ink">{t.lead(seasonKey(a).year)}</p>
      <p className="mt-2 text-label text-sub">{t.sub}</p>
      <button type="button" className="btn-primary mt-4 w-full" onClick={() => onGo(t.id, t.via)}>
        {open ? '열린 리포트 보기' : `${c.title} 리포트 보기`}
      </button>
      {!open && cost !== undefined && <p className="mt-2 text-cap text-sub">{won(cost)} · 누르면 어떤 답이 들어 있는지 먼저 볼 수 있어요.</p>}
    </aside>
  );
}

const ASK: Record<NextId, (year: number) => string> = {
  career: () => '카드에서는 어떤 일이 맞는지까지 봤어요. 그래서 언제 움직이면 좋은지는 이직·진로 리포트에 있어요.',
  money: () => '카드에서는 돈을 다루는 성향까지 봤어요. 그래서 어느 달에 모이고 어느 달에 새는지는 돈 리포트에 있어요.',
  love: () => '카드에서는 사람을 대하는 방식까지 봤어요. 그래서 인연이 언제 들어오는지는 연애·결혼 리포트에 있어요.',
  year: (y) => `카드에서는 내가 어떤 사람인지까지 봤어요. 그래서 ${y}년을 달마다 어떻게 보낼지는 신년운세에 있어요.`,
};

/** 결과 화면에 한 번 둔다 — 결제 완료 창(App)이 이 사람의 '다음 한 가지'를 읽을 수 있게 */
export function NextReco({ a, onGo }: { a: SajuAnalysis; onGo: (id: NextId, via: Via) => void }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  const on = CAN_PAY && (nextOn('b') || nextOn('c'));
  const pick = on ? pickNext(a, (id) => isOpen(u.ent, id)) : null;
  const id = pick?.id;
  const why = pick?.why ?? '';
  const cost = id ? concernOffers(u.ent, id).find((o) => o.kind !== 'all')?.cost : undefined;
  const canHalf = nextOn('c') && promoLive() && !promoUsed(u.purchases);
  useEffect(() => {
    if (!id || cost === undefined) return setNextCtx(null);
    const year = seasonKey(a).year;
    setNextCtx({
      id,
      title: concernMeta(id, a).title,
      why,
      ask: ASK[id](year),
      teaser: teaserOf(id, year)[0] ?? '',
      cost,
      half: canHalf ? promoPrice(id === 'year' ? PRICES.year : PRICES.concern) : null,
      go: (v) => onGo(id, v),
    });
    return () => setNextCtx(null);
    // onGo는 그릴 때마다 새로 만들어져서 빼 둔다 (같은 일을 한다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, id, why, cost, canHalf]);
  return null;
}
