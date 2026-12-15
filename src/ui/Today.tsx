/**
 * 오늘의 운세 — 리포트를 하나라도 산 사람(이 사주로)에게 날마다 바뀌는 한 칸. 다시 들어올 까닭을 만든다.
 * 사지 않은 사람에게는 내용을 한 줄도 보여 주지 않고, 무엇이 열리는지만 알린다.
 */
import { useMemo } from 'react';
import type { SajuAnalysis } from '../engine/index.ts';
import { readToday } from '../report/today.ts';
import { KeepLater } from './Premium.tsx';

export function TodayCard({ a, open, onBuy }: { a: SajuAnalysis; open: boolean; onBuy: () => void }) {
  const t = useMemo(() => readToday(a), [a]);
  if (!open)
    return (
      <section className="no-print mt-8 rounded-2xl border border-line px-5 py-4" data-today="locked">
        <h2 className="text-ui font-bold text-ink">오늘의 운세 · 행운의 숫자</h2>
        <p className="mt-1 text-label text-sub">리포트를 하나라도 사면 날마다 바뀌는 오늘의 운세가 함께 열려요.</p>
        <button type="button" className="link tap mt-2 text-label" onClick={onBuy}>
          고민 리포트 보러 가기
        </button>
      </section>
    );
  return (
    <section className="panel no-print mt-8" data-today="open">
      <p className="text-label font-semibold text-sub">
        오늘의 운세 · {t.date} <span className="hanja">{t.pillar}</span>일
      </p>
      <h2 className="mt-2 text-title3 text-ink">{t.headline}</h2>
      <dl className="mt-4 space-y-3 text-ui text-ink-2">
        <div className="flex gap-3">
          <dt className="tag-pos mt-0.5 h-fit">좋아요</dt>
          <dd>{t.doIt}</dd>
        </div>
        <div className="flex gap-3">
          <dt className="tag-neg mt-0.5 h-fit">조심</dt>
          <dd>{t.avoid}</dd>
        </div>
      </dl>
      {t.extra && <p className="mt-3 text-ui text-ink-2">{t.extra}</p>}
      <div className="mt-5 flex items-center gap-5 border-t border-paper-edge pt-4">
        <div>
          <p className="text-cap text-sub">행운의 숫자</p>
          <p className="font-serif text-display text-ink tabular-nums">{t.number}</p>
        </div>
        <div>
          <p className="text-cap text-sub">행운의 색</p>
          <p className="mt-1 flex items-center gap-2 text-ui font-semibold text-ink">
            <span aria-hidden className="flex gap-1">
              {t.swatch.slice(0, 2).map((c) => (
                <span key={c} className="size-4 rounded-full border border-line" style={{ background: c }} />
              ))}
            </span>
            {t.color}
          </p>
        </div>
      </div>
      <p className="mt-4 text-cap text-sub">{t.basis}</p>
      <div className="mt-4">
        <KeepLater label="카톡으로 보내 두고 내일도 보기" />
      </div>
    </section>
  );
}
