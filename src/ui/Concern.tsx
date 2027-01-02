/**
 * 고민 리포트 — 결과 화면 아래 '고민 리포트' 칸에서 고민 한 줄을 펼치면 그 고민에 맞춰 '한 줄 답'부터 보여 준다.
 * 다섯 고민이 모두 같은 모양(report/concern.ts의 ConcernReport)이라 화면도 하나로 그린다.
 * 궁합·재회 줄은 상대 정보를 넣는 화면(Match.tsx)을 그대로 쓴다.
 */
import { TOSS } from '../config/toss.ts';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { analyze, type BirthInput, type SajuAnalysis } from '../engine/index.ts';
import { generateReport } from '../report/generate.ts';
import { popSheetState, pushSheetState, Sheet } from './Sheet.tsx';
import { PAYWALL_DEMO, PRICES, PROMO, promoPrice } from '../config/plans.ts';
import { accountApi, resetDemo, type Gift } from '../lib/account.ts';
import { GiftBox } from './PurchaseCode.tsx';
import { clearFunnel, funnelLog, ITEM_LABEL, STEP_LABEL } from '../lib/funnel.ts';
import { formatYm } from '../lib/partnerDraft.ts';
import { concernOffers, isOpen, purchaseLabel, sajuKey } from '../lib/entitlements.ts';
import { concernReport, examMonthOf, LOVE_STATUS_LABEL, type ConcernReport, type LoveStatus, type MonthRow, type MonthSign } from '../report/concern.ts';
import { concernMeta, teaserOf, type ConcernId } from '../report/concernList.ts';
import type { Report, Statement, YearSignal } from '../report/generate.ts';
import { seasonKey } from '../report/season.ts';
import { Gloss, Lead, TONE_STYLE, Veil } from './common.tsx';
import { GaeunDetail, GaeunTaste } from './Gaeun.tsx';
import { monthLabel, monthTitle, upcomingMonths } from './Luck.tsx';
import { CAN_PAY, Premium, useUnlock } from './Premium.tsx';
import { PAY_LIVE } from '../config/backend.ts';
import { LOGIN_ON, useLogin } from '../lib/login.ts';

type Unlock = ReturnType<typeof useUnlock>;

const SIG_TAG = { positive: 'tag-pos', negative: 'tag-neg', caution: 'tag-mute', neutral: 'tag-mute' } as const;

/** 이 탭 안에서만 기억하는 선택 (연애 상태 · 시험 달) */
function useTabState<T>(key: string, initial: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  return [
    v,
    (next: T) => {
      setV(next);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* 이번 화면에서만 */
      }
    },
  ];
}

function Block({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section>
      <h4 className="text-title3 text-ink">{title}</h4>
      {desc && <p className="mt-1 text-label text-sub">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function YearRow({ label, y }: { label: string; y: YearSignal }) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-3.5">
      <dt className="w-24 shrink-0">
        <span className="block text-label font-semibold text-ink">{label}</span>
        <span className="block text-micro text-sub tabular-nums">
          {y.year} {y.pillar}
        </span>
      </dt>
      <dd className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <span className={SIG_TAG[y.tone]}>{y.verdict}</span>
        <span className="text-cap text-sub tabular-nums">운의 힘 {y.score}</span>
      </dd>
    </div>
  );
}

function StatementList({ items }: { items: Statement[] }) {
  return (
    <ul className="border-t border-line">
      {items.map((s) => (
        <li key={s.text} className="border-b border-line py-4">
          {s.tone !== 'neutral' && <span className={TONE_STYLE[s.tone].tag}>{TONE_STYLE[s.tone].label}</span>}
          <p className={`read ${s.tone !== 'neutral' ? 'mt-2' : ''}`}>
            <Lead text={s.text} />
          </p>
        </li>
      ))}
    </ul>
  );
}

function MonthList({ a, list, empty }: { a: SajuAnalysis; list: MonthSign[]; empty: string }) {
  if (!list.length) return <p className="mt-2 text-ui text-sub">{empty}</p>;
  return (
    <ul className="mt-2 border-t border-line">
      {list.map((m) => (
        <li key={m.w.startMs} className="border-b border-line py-4">
          <p className="font-serif text-[1.0625rem] font-bold text-ink">{monthTitle(a, m.w)}</p>
          <p className="mt-1 text-ui text-ink-2">{m.why}</p>
          {m.more && <p className="mt-1 text-label text-sub">{m.more}</p>}
        </li>
      ))}
    </ul>
  );
}

/** 열두 달을 한눈에 — 칸을 누르면 그 달 풀이가 아래에 나온다. 달마다의 긴 목록은 '달마다 모두 보기'에 */
function Calendar({ a, rows }: { a: SajuAnalysis; rows: MonthRow[] }) {
  const [sel, setSel] = useState(() =>
    Math.max(
      0,
      rows.findIndex((r) => r.now),
    ),
  );
  const [all, setAll] = useState(false);
  const cur = rows[sel];
  const cell = (r: MonthRow) => (r.tone === 'positive' ? 'bg-accent text-on-accent' : r.tone === 'negative' ? 'bg-ink text-bg' : 'bg-fill text-ink');
  return (
    <div>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="열두 달 한눈에 보기">
        {rows.map((r, i) => (
          <button
            key={r.w.startMs}
            type="button"
            aria-pressed={i === sel}
            onClick={() => setSel(i)}
            className={`rounded-xl px-1 py-2.5 text-center ${cell(r)} ${r.past ? 'opacity-45' : ''} ${i === sel ? 'ring-2 ring-accent ring-offset-2 ring-offset-bg' : ''}`}
          >
            <span className="block text-ui font-bold tabular-nums">{monthLabel(a, r.w).title.split('월')[0]}월</span>
            <span className="mt-0.5 block text-cap font-semibold">{r.tag}</span>
          </button>
        ))}
      </div>
      {cur && (
        <div className="panel mt-4" aria-live="polite">
          <p className="text-label font-semibold text-ink">
            {monthTitle(a, cur.w)} {cur.now && <span className="text-accent">· 지금</span>}
          </p>
          <p className="mt-2 text-ui text-ink">{cur.text}</p>
        </div>
      )}
      <button type="button" className="no-print tap mt-4 flex items-center gap-1 text-label font-semibold text-accent" aria-expanded={all} onClick={() => setAll((v) => !v)}>
        {all ? '접기' : '달마다 모두 보기'}
      </button>
      <ul className={`mt-3 border-t border-line ${all ? '' : 'hidden print:block'}`}>
        {rows.map((r) => (
          <li key={r.w.startMs} className={`border-b border-line py-3.5 ${r.past ? 'opacity-45' : ''}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-label font-semibold text-ink">{monthTitle(a, r.w)}</span>
              {r.now && <span className="text-micro font-bold text-accent">지금</span>}
              <span className={`${SIG_TAG[r.tone]} ml-auto`}>{r.tag}</span>
            </div>
            <p className="mt-1 text-ui text-ink-2">{r.text}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 시험이 있는 달 — 넣으면 그달의 기운을 본다 */
function ExamMonth({ a }: { a: SajuAnalysis }) {
  const [ym, setYm] = useTabState<string>('mg_exam_month', '');
  const digits = ym.replace(/\D/g, '');
  const parsed = digits.length === 6 ? { year: Number(digits.slice(0, 4)), month: Number(digits.slice(4)) } : null;
  const valid = parsed && parsed.month >= 1 && parsed.month <= 12;
  const r = valid ? examMonthOf(a, parsed) : null;
  return (
    <Block title="시험이 있는 달" desc="시험 연월을 넣으면 그달의 기운을 봐요.">
      <input className="field" inputMode="numeric" placeholder="예) 202703" value={formatYm(ym)} onChange={(e) => setYm(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="off" />
      {digits.length === 6 && !valid && <p className="mt-2 text-label font-semibold text-ink">월은 01부터 12 사이로 넣어 주세요.</p>}
      {r && !r.ok && <p className="mt-3 text-ui text-sub">{r.text}</p>}
      {r && r.ok && (
        <div className="panel mt-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-serif text-[1.0625rem] font-bold text-ink">{monthTitle(a, r.w)}</span>
            <span className={SIG_TAG[r.tone]}>{r.tag}</span>
          </div>
          <p className="read mt-2">{r.text}</p>
          <p className="mt-2 text-cap text-sub">
            <Gloss text={`근거 · ${r.basis}`} />
          </p>
        </div>
      )}
    </Block>
  );
}

function ConcernDetail({ a, c }: { a: SajuAnalysis; c: ConcernReport }) {
  const d = c.detail;
  return (
    <>
      {c.id === 'exam' && <ExamMonth a={a} />}
      {d.months && (
        <Block title={d.months.title} desc={d.months.desc}>
          <p className="text-label font-semibold text-accent">{d.months.goLabel}</p>
          <MonthList a={a} list={d.months.list.filter((m) => m.kind === 'go')} empty={d.months.noGo} />
          <p className="mt-6 text-label font-semibold text-ink">{d.months.avoidLabel}</p>
          <MonthList a={a} list={d.months.list.filter((m) => m.kind === 'avoid')} empty={d.months.noAvoid} />
        </Block>
      )}
      {d.calendar && (
        <Block title={d.calendar.title} desc={d.calendar.desc}>
          <Calendar a={a} rows={d.calendar.rows} />
        </Block>
      )}
      {d.fields && d.fields.rows.length > 0 && (
        <Block title={d.fields.title} desc={d.fields.desc}>
          <dl className="border-t border-line">
            {d.fields.rows.map((r) => (
              <div key={r.label}>
                <YearRow label={r.label} y={r.y} />
                {r.y.notes.length > 0 && (
                  <p className="-mt-1 border-b border-line pb-3 text-label text-ink-2">
                    <Gloss text={r.y.notes.join(' · ')} />
                  </p>
                )}
              </div>
            ))}
          </dl>
        </Block>
      )}
      {d.timeline && (
        <Block title={d.timeline.title} desc={d.timeline.desc}>
          <ul className="border-t border-line">
            {d.timeline.items.map((y) => (
              <li key={y.year} className="flex gap-4 border-b border-line py-4">
                <span className="w-12 shrink-0 font-serif text-title3 font-bold text-ink tabular-nums">{y.year}</span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={SIG_TAG[y.tone]}>{y.verdict}</span>
                    <span className="text-micro text-sub tabular-nums">
                      {y.pillar} · 운의 힘 {y.score}
                    </span>
                  </div>
                  {y.notes.length > 0 && (
                    <p className="mt-1.5 text-label text-ink-2">
                      <Gloss text={y.notes.join(' · ')} />
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {d.lists.map((l) =>
        l.items.length ? (
          <Block key={l.title} title={l.title}>
            {l.numbered ? (
              <ol className="space-y-4">
                {l.items.map((t, i) => (
                  <li key={t} className="flex gap-4">
                    <span className="w-4 shrink-0 font-serif text-title3 font-bold text-accent tabular-nums">{i + 1}</span>
                    <p className="read">{t}</p>
                  </li>
                ))}
              </ol>
            ) : (
              <ul className="space-y-3">
                {l.items.map((t) => (
                  <li key={t} className="flex gap-2.5 text-ui text-ink-2">
                    <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                    {t}
                  </li>
                ))}
              </ul>
            )}
          </Block>
        ) : null,
      )}
      {c.gaeun && (
        <Block title={c.gaeun.title} desc="같은 기운이라도 고민마다 쓰는 법이 달라요. 이 고민에 맞춰 골랐어요.">
          <GaeunDetail id={c.id} g={c.gaeun} />
        </Block>
      )}
      {d.statements.map((s) => (
        <Block key={s.title} title={s.title}>
          <StatementList items={s.items} />
        </Block>
      ))}
      {d.story && (
        <Block title={d.story.title} desc={d.story.desc}>
          {d.story.paras.map((p) => (
            <section key={p.title} className="mb-8">
              <h5 className="font-serif text-[1.0625rem] font-bold text-ink">{p.title}</h5>
              <p className="read mt-2">
                <Lead text={p.text} />
              </p>
            </section>
          ))}
        </Block>
      )}
    </>
  );
}

/** 잠겼을 때 보여 줄 상세의 제목들 — ConcernDetail과 같은 순서 */
function detailOutline(c: ConcernReport): string[] {
  const d = c.detail;
  return [
    c.id === 'exam' ? '시험이 있는 달' : '',
    d.months?.title ?? '',
    d.calendar?.title ?? '',
    d.fields && d.fields.rows.length ? d.fields.title : '',
    d.timeline?.title ?? '',
    ...d.lists.filter((l) => l.items.length).map((l) => l.title),
    // 개운법은 무료 부분에 제목이 이미 있어 여기서는 빼 둔다
    ...d.statements.map((s) => s.title),
    d.story?.title ?? '',
  ].filter(Boolean);
}

/**
 * 신년운세 잠금 화면의 미리보기 — 조심할 달 하나를 실제 달 이름과 그 달의 한 줄 제목까지 보여 준다.
 * 왜 조심해야 하는지·그때 할 일은 잠가 둔다. 기회의 달은 그대로 빈칸.
 */
function yearPeek(a: SajuAnalysis, c: ConcernReport, id: ConcernId): string[] | null {
  if (id !== 'year') return null;
  const year = seasonKey(a).year;
  const avoid = c.detail.months?.list.find((m) => m.kind === 'avoid');
  if (!avoid) return null;
  return [`${year}년 기회의 달은 [?월]이에요.`, `${year}년 조심할 달 하나는 ${monthTitle(a, avoid.w)}이에요 — ‘${avoid.why}’. 왜 조심해야 하는지와 그때 할 일은 리포트에 있어요.`];
}

/** 답의 첫 마디 — 잠겼을 때 큰 글씨는 여기까지만 ('올해는', '지금은' …) */
const firstWords = (t: string) => t.split(' ')[0];

function ConcernView({ a, report, id, u }: { a: SajuAnalysis; report: Report; id: ConcernId; u: Unlock }) {
  const months = useMemo(() => upcomingMonths(a, 12), [a]);
  const [love, setLove] = useTabState<LoveStatus>('mg_love_status', 'single');
  const c = useMemo(() => concernReport(id, a, report, months, { love }), [id, a, report, months, love]);
  if (!c) return <p className="text-ui text-sub">이 고민의 풀이를 만들지 못했어요.</p>;
  const title = concernMeta(id, a).title;
  /**
   * 결제를 팔 때 아직 안 산 고민은 무료 부분도 제목만 — 답은 첫 마디, 이유·신호·맞는 방식·개운법은 흐린 줄로.
   * 무엇을 알려 주는지만 보여 주고, 실제 글은 화면에 넣지 않는다. 실제 사이트(결제 전)는 지금처럼 다 보여 준다.
   */
  const sealed = CAN_PAY && !isOpen(u.ent, id);
  const [sample, setSample] = useState(false);
  /** 잠긴 고민은 '들어 있는 답'과 결제 버튼이 맨 위로 온다. 열린 고민은 무료 부분 아래에 상세가 이어진다 */
  const premium = (
    <Premium
      lead={sealed}
      id={id}
      title={c.detail.title}
      what={title}
      keep={c.answer}
      price={`${(id === 'year' ? PRICES.year : PRICES.concern).toLocaleString('ko-KR')}원`}
      items={c.detail.items}
      locked={CAN_PAY ? sealed : undefined}
      outline={detailOutline(c)}
      teaser={yearPeek(a, c, id) ?? teaserOf(id, seasonKey(a).year)}
      offers={u.deal(concernOffers(u.ent, id))}
      fresh={u.ent.first}
      onTake={(o, buyer) => u.buy(o, id, undefined, buyer)}
      onRedeem={u.redeem}
      onPass={u.pass}
      onCoupon={id === 'career' || id === 'love' || id === 'money' || id === 'exam' ? (c) => u.coupon(c, id) : undefined}
      onSample={
        sealed
          ? () => {
              pushSheetState();
              setSample(true);
            }
          : undefined
      }
    >
      <ConcernDetail a={a} c={c} />
    </Premium>
  );
  return (
    <>
      {sample && (
        <Sheet kicker="견본 · 지어낸 인물" title={`${title} 상세 리포트 견본`} onClose={() => popSheetState() || setSample(false)} onGone={() => setSample(false)}>
          <SampleReport id={id} now={a.now} love={love} />
        </Sheet>
      )}
      {id === 'love' && (
        <div className="mb-6">
          <p className="text-label font-semibold text-ink-2">지금은</p>
          <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="지금 연애 상태">
            {(Object.keys(LOVE_STATUS_LABEL) as LoveStatus[]).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={love === s}
                onClick={() => setLove(s)}
                className={`min-h-11 rounded-xl border px-2 py-2 text-label leading-snug transition-colors ${love === s ? 'border-accent bg-accent-soft font-bold text-accent' : 'border-line text-ink active:bg-fill'}`}
              >
                {LOVE_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
      )}

      {sealed && premium}

      <section aria-labelledby={`concern-${id}`} className={sealed ? 'mt-14 border-t-2 border-ink pt-6' : undefined}>
        <p className="kicker">
          {title} · {c.ask}
        </p>
        <h3 id={`concern-${id}`} className="mt-2 text-title1 text-ink">
          {sealed ? firstWords(c.answer) : c.answer}
        </h3>
        {sealed && <Veil rows={2} className="mt-3" />}
        <div className="mt-4 grid grid-cols-4 gap-1" aria-label={sealed ? `${c.stances.join(' · ')} 가운데 지금 어디인지는 상세 리포트에서` : `지금은 ${c.stances[c.stance]}`}>
          {c.stances.map((s, i) => (
            <span
              key={s}
              aria-hidden
              className={`rounded-lg px-0.5 py-1.5 text-center text-cap leading-tight ${!sealed && i === c.stance ? 'bg-accent font-bold text-on-accent' : 'bg-fill text-sub'}`}
            >
              {s}
            </span>
          ))}
        </div>
        {sealed ? (
          <Veil rows={4} className="mt-6" />
        ) : (
          <>
            <p className="read mt-6">
              <Lead text={c.why.text} />
            </p>
            <p className="mt-2 text-cap text-sub">
              <Gloss text={`근거 · ${c.why.basis}`} />
            </p>
          </>
        )}
      </section>

      {sealed ? (
        <Veil rows={3} className="mt-8" />
      ) : (
        <>
          <dl className="mt-8 border-t border-line">
            {c.signals.map((s) => (
              <YearRow key={s.label} label={s.label} y={s.y} />
            ))}
          </dl>
          <p className="mt-4 text-ui font-semibold text-accent">{c.teaser}</p>
        </>
      )}

      <section className="mt-12">
        <h4 className="text-title2 text-ink">{c.free.title}</h4>
        {sealed && <Veil rows={4} />}
        {!sealed && c.free.note && <p className="panel mt-4 text-label text-ink-2">{c.free.note}</p>}
        {!sealed && (
          <ul className="mt-2">
            {c.free.items.map((s, i) => (
              <li key={s.text} className="border-b border-line py-4 last:border-b-0">
                {c.free.labels ? <span className={SIG_TAG[s.tone]}>{c.free.labels[i]}</span> : s.tone !== 'neutral' && <span className={TONE_STYLE[s.tone].tag}>{TONE_STYLE[s.tone].label}</span>}
                <p className={`read ${s.tone !== 'neutral' || c.free.labels ? 'mt-2' : ''}`}>
                  <Lead text={s.text} />
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {c.gaeun && <GaeunTaste g={c.gaeun} sealed={sealed} />}

      {c.notice && <p className="mt-6 rounded-xl bg-fill px-4 py-3 text-label text-sub">{c.notice}</p>}

      {!sealed && premium}
    </>
  );
}

/** 견본 인물 — 지어낸 사람이에요 (첫 화면 예시와 같은 사람) */
const SAMPLE_PERSON: BirthInput = { name: '김명경', gender: 'female', calendar: 'solar', year: 1995, month: 12, day: 25, hour: 3, minute: 10, longitude: 126.978, timeZone: 'Asia/Seoul', placeName: '서울' };

/**
 * 결제 전에 보는 견본 — 지어낸 인물 김명경의 실제 계산 결과로 만든 그 고민의 상세 리포트 전체.
 * 내 리포트는 결제 전에 한 줄도 보여 주지 않고, 견본은 남의 사주라 무엇이 얼마나 들어 있는지만 알 수 있다.
 */
function SampleReport({ id, now, love }: { id: ConcernId; now: number; love: LoveStatus }) {
  const c = useMemo(() => {
    const s = analyze(SAMPLE_PERSON, now);
    return { s, r: concernReport(id, s, generateReport(s), upcomingMonths(s, 12), { love }) };
  }, [id, now, love]);
  if (!c.r) return <p className="text-ui text-sub">견본을 만들지 못했어요.</p>;
  return (
    <div>
      <p className="panel text-label text-ink-2">
        <b className="text-ink">김명경(지어낸 인물)</b> · 1995년 12월 25일 03:10 서울 출생의 리포트예요. 결제하면 같은 짜임으로 <b className="text-ink">내 사주</b>의 리포트가 열려요. 달·해·문장은 사람마다
        달라요.
      </p>
      <h3 className="mt-8 text-title2 text-ink">{c.r.answer}</h3>
      <div className="mt-6 space-y-12">
        <ConcernDetail a={c.s} c={c.r} />
      </div>
    </div>
  );
}

/** 내 구매 코드 — 산 게 있으면 늘 보여 준다. 다른 휴대폰에서 이 코드를 넣으면 그대로 열린다 */
function CodeBox({ u }: { u: Unlock }) {
  const [copied, setCopied] = useState(false);
  const [gifts, setGifts] = useState<Gift[]>([]);
  const login = useLogin();
  const n = u.purchases.length;
  useEffect(() => {
    if (!n) return;
    let live = true;
    void accountApi
      .gifts()
      .then((g) => live && setGifts(g))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [n]);
  // 토스 미니앱에서는 구매 코드를 쓰지 않는다 (토스 계정으로 구분)
  if (TOSS || !u.account || !u.purchases.length) return null;
  // 카카오로 로그인한 사람은 구매 기록이 계정에 이어져 있다 — 코드를 외우라고 하지 않고 작은 글씨로만 남긴다
  if (LOGIN_ON && login)
    return (
      <div className="mb-6" data-code-linked>
        <p className="text-label text-ink-2">
          <b className="text-ink">카카오 계정에 이어져 있어요.</b> 어느 휴대폰에서든 카카오로 로그인하면 산 리포트가 그대로 열려요.
        </p>
        <p className="mt-1 text-cap text-sub">
          구매 코드 <span className="font-mono select-all">{u.account.code}</span> · 로그인이 안 될 때만 쓰면 돼요.
        </p>
        {gifts.map((g) => (
          <GiftBox key={g.code} code={g.code} used={g.used} />
        ))}
      </div>
    );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(u.account!.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* 길게 눌러 복사 */
    }
  };
  return (
    <div className="panel mb-6">
      <p className="flex flex-wrap items-center gap-2 text-label font-semibold text-ink">
        <span className="tag-neg">내 것</span>
        내 구매 코드
      </p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="font-mono text-title3 font-bold tracking-wider text-ink select-all">{u.account.code}</span>
        <button type="button" className="btn-small shrink-0" onClick={copy}>
          {copied ? '복사됨' : '복사'}
        </button>
      </div>
      <p className="mt-2 text-cap text-sub">코드는 한 사람에 하나예요. 더 사도 같은 코드에 쌓여요. 다른 휴대폰이나 카카오톡 안에서 열 때 이 코드를 넣으면 산 리포트가 그대로 열려요. 캡처해 두고, 남에게는 주지 마세요.</p>
      {gifts.map((g) => (
        <GiftBox key={g.code} code={g.code} used={g.used} />
      ))}
    </div>
  );
}

/** 시안 전용 — 이 기기에서 남긴 측정 단계 (시안이라 어디에도 보내지 않는다) */
function FunnelLog() {
  const [log, setLog] = useState(funnelLog);
  useEffect(() => {
    const on = () => setLog(funnelLog());
    window.addEventListener('mg-funnel', on);
    return () => window.removeEventListener('mg-funnel', on);
  }, []);
  return (
    <details className="mt-2 border-t border-line pt-2" data-funnel-log>
      <summary className="cursor-pointer text-label font-semibold text-ink-2">측정 기록 {log.length}개 보기</summary>
      <p className="mt-1 text-cap text-sub">실제 사이트에서는 이 단계들이 이름·생년월일 없이 통계 시트로 가요. 시안에서는 보내지 않고 여기에만 남겨요.</p>
      {log.length > 0 && (
        <ol className="mt-2 space-y-0.5 text-label text-ink-2">
          {log.map((x, i) => (
            <li key={`${x.at}-${i}`} className="tabular-nums">
              {i + 1}. {STEP_LABEL[x.step]}
              {x.meta.item ? ` · ${ITEM_LABEL[String(x.meta.item)] ?? x.meta.item}` : ''}
              {typeof x.meta.amount === 'number' ? ` · ${x.meta.amount.toLocaleString('ko-KR')}원` : ''}
              {x.meta.offer === 'first' ? ' (첫 결제 혜택)' : ''}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

/** 시안 전용 — 지금까지 연 것과 처음부터 다시 */
function DemoBox({ u }: { u: Unlock }) {
  return (
    <div className="mb-4 rounded-xl border border-dashed border-line-strong px-4 py-3">
      <p className="text-cap font-semibold text-sub">시안 · 결제 흐름 체험 (실제로 결제되지 않아요)</p>
      <p className="mt-1 text-label text-ink-2">
        이번 묶음에 낸 돈 {u.ent.spent.toLocaleString('ko-KR')}원 · 기록 {u.purchases.length}건 · 전부 열기 {PRICES.all.toLocaleString('ko-KR')}원까지만 · 첫 결제 혜택{' '}
        {u.ent.first ? '남아 있음' : '씀'}
      </p>
      {u.purchases.length > 0 && (
        <ul className="mt-2 border-t border-line text-label">
          {u.purchases.map((p) => (
            <li key={`${p.at}-${p.target}`} className="flex justify-between gap-3 border-b border-line py-1.5">
              <span className="min-w-0 text-ink-2">{purchaseLabel(p)}</span>
              <span className="shrink-0 text-sub tabular-nums">
                {p.amount ? `${p.amount.toLocaleString('ko-KR')}원` : '무료'}
                {p.refunded ? ` · 환불 ${p.refunded.toLocaleString('ko-KR')}원` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        className="link mt-2 text-label"
        onClick={() => {
          resetDemo();
          clearFunnel();
        }}
      >
        새 휴대폰처럼 처음부터 (코드 입력 시험용)
      </button>
      <FunnelLog />
    </div>
  );
}

/** 고민 하나 — 고민 리포트 칸의 줄을 펼치면 보인다 */
export function ConcernBody({ a, report, id }: { a: SajuAnalysis; report: Report; id: ConcernId }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  return <ConcernView a={a} report={report} id={id} u={u} />;
}

/** '전체 묶음' 카드의 아래 줄 — 지금 묶음으로 살 수 있으면 구매 버튼, 아니면 왜 안 되는지 한 줄 (설명 글 아래에 온 너비로) */
export function BundleCta({ a, onBuy }: { a: SajuAnalysis; onBuy: () => void }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  const all = u.deal(concernOffers(u.ent, 'year')).find((o) => o.kind === 'all');
  if (all)
    return (
      <button type="button" data-bundle-buy onClick={onBuy} className="btn-primary mt-4 w-full">
        {all.label}
      </button>
    );
  const allOpen = u.ent.all && isOpen(u.ent, 'year');
  return (
    <p className="mt-3 border-t border-line pt-3 text-label text-ink-2" data-bundle-note>
      {allOpen ? '모두 열려 있어요.' : '산 리포트가 있어서 나머지는 하나씩 살 수 있어요.'}
    </p>
  );
}

/** 고민 리포트 칸 맨 위 — 내 구매 코드(산 것이 있을 때)와 시안 체험 상자. 궁합·재회에서 산 것도 같은 코드에 쌓인다 */
export function ConcernTop({ a }: { a: SajuAnalysis }) {
  const u = useUnlock(sajuKey(a), seasonKey(a));
  return (
    <>
      {PAYWALL_DEMO && !PAY_LIVE && !TOSS && <DemoBox u={u} />}
      <CodeBox u={u} />
      {u.promo && (
        <p className="panel mb-6 text-label text-ink-2" data-promo-on>
          <b className="text-ink">{PROMO.name}를 넣었어요.</b> 전체 묶음이 반값이에요({PRICES.all.toLocaleString('ko-KR')}원 → {promoPrice(PRICES.all).toLocaleString('ko-KR')}원). 고민 4개와 신년운세,
          세부 풀이 카드와 웹툰이 함께 열려요. 하나씩 살 때와 궁합·재회는 정가예요. {PROMO.untilLabel}까지 쓸 수 있어요.
        </p>
      )}
    </>
  );
}
