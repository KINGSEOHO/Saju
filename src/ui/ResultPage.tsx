/** 결과 화면 — 사주 계산·풀이 엔진과 함께 따로 불러온다 (첫 화면을 가볍게) */
import { TOSS } from '../config/toss.ts';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { takeGoMatch } from '../lib/goMatch.ts';
import { TodayCard } from './Today.tsx';
import { BETA_FREE, CARDS_FROM_LABEL, CARDS_LOCK, PAYWALL_DEMO, PRICES, PROMO, promoLive, promoPrice, TRIM_FREE } from '../config/plans.ts';
import { useAccount } from '../lib/account.ts';
import { entOf, isOpen, promoUsed, sajuKey } from '../lib/entitlements.ts';
import { readPromo } from '../lib/promo.ts';
import { EventGate } from './PurchaseCode.tsx';
import { analyze, BRANCHES, pillarHanja, STEMS, type BirthInput, type SajuAnalysis } from '../engine/index.ts';
import { groupOf } from '../engine/tenGods.ts';
import { clearFreshResult, isFreshResult } from '../lib/freshResult.ts';
import { setFunnelAge, track } from '../lib/funnel.ts';
import { inApp } from '../lib/inapp.ts';
import { requestBuyAll } from '../lib/buyAll.ts';
import { STORAGE } from '../lib/storageKeys.ts';
import { inputToDraft, saveDraft } from '../lib/birthDraft.ts';
import { encodeInput } from '../lib/share.ts';
import { SaveMine, SaveMineOffer } from './KakaoLogin.tsx';
import { CONCERNS, concernsFor, type ConcernId } from '../report/concernList.ts';
import { crossReport } from '../report/cross.ts';
import { generateReport, type Report } from '../report/generate.ts';
import { AXES, sajuAxes } from '../report/mbti.ts';
import { readLuck } from '../report/luckReading.ts';
import { seasonKey, seasonOf } from '../report/season.ts';
import { elWord, LEVEL_PLAIN } from '../report/plain.ts';
import { DECADE_THEME } from '../report/storyKb.ts';
import { ElementsPanel, InteractionsPanel, StrengthPanel } from './Analysis.tsx';
import { Analyzing } from './Analyzing.tsx';
import { goToStep } from './BirthForm.tsx';
import { ElementWheel } from './Charts.tsx';
import { copySiteLink } from '../lib/kakao.ts';
import { Chevron, Disclosure, Gloss, GLOSSARY, Lead, scrollMotion, Term } from './common.tsx';
import { ConcernBridge } from './ConcernBridge.tsx';
import { NextReco, ToonNext } from './NextStep.tsx';
import { setVia, type Via } from '../lib/next.ts';
import { DetailCards } from './DetailCards.tsx';
import { popSheetState, pushSheetState, Sheet } from './Sheet.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { ReviewForm } from './Feedback.tsx';
import { HitsCard } from './Hits.tsx';
import { LuckPanel, monthLabel, SwitchNote, upcomingMonths } from './Luck.tsx';
import { Manseryeok, PillarTable } from './Manseryeok.tsx';
import { ReportView } from './ReportView.tsx';
import { ShareSection, type StoryData } from './StoryShare.tsx';

// 웹툰 그림·대본과 교차 분석 화면은 크기가 커서 펼칠 때 따로 불러온다.
// 페이지를 열어 둔 사이 새 버전이 배포되면 예전 파일을 못 찾을 수 있어, 그때는 새로고침을 안내한다.
function ChunkError() {
  return (
    <p className="py-6 text-ui text-sub">
      사이트가 업데이트되어 이 내용을 불러오지 못했어요.{' '}
      <button type="button" className="link" onClick={() => window.location.reload()}>
        새로고침
      </button>
    </p>
  );
}
const WebtoonPanel = lazy(() =>
  import('./Webtoon.tsx').then(
    (m) => ({ default: m.WebtoonPanel }),
    () => ({ default: ChunkError }),
  ),
);
const ConcernBody = lazy(() =>
  import('./Concern.tsx').then(
    (m) => ({ default: m.ConcernBody }),
    () => ({ default: ChunkError }),
  ),
);
const BundleCta = lazy(() =>
  import('./Concern.tsx').then(
    (m) => ({ default: m.BundleCta }),
    () => ({ default: (() => null) as unknown as typeof import('./Concern.tsx').BundleCta }),
  ),
);
const ConcernTop = lazy(() =>
  import('./Concern.tsx').then(
    (m) => ({ default: m.ConcernTop }),
    () => ({ default: ChunkError }),
  ),
);
const MatchPanel = lazy(() =>
  import('./Match.tsx').then(
    (m) => ({ default: m.MatchPanel }),
    () => ({ default: ChunkError }),
  ),
);
const CardsGate = lazy(() =>
  import('./CardsGate.tsx').then(
    (m) => ({ default: m.CardsGate }),
    () => ({ default: ChunkError as unknown as typeof import('./CardsGate.tsx').CardsGate }),
  ),
);
const CrossTabs = lazy(() =>
  import('./CrossTabs.tsx').then(
    (m) => ({ default: m.CrossTabs }),
    () => ({ default: ChunkError }),
  ),
);

type Sec = 'report' | 'luck' | 'cross' | 'mbti' | 'job' | 'webtoon' | 'chart' | 'detail';
/** 펼치는 줄 — 세부 풀이의 칸이거나 고민 리포트의 고민 하나. 한 번에 하나만 펼친다 */
type RowId = Sec | ConcernId;
const DETAILS: { id: Sec; title: string; desc: string }[] = [
  { id: 'report', title: '풀이 리포트', desc: '나는 어떤 사람인지 — 성향 · 연애 · 일 · 돈 · 건강' },
  { id: 'luck', title: '운의 흐름', desc: '이번 달 · 올해 · 10년 대운' },
  { id: 'webtoon', title: '인생 웹툰', desc: '내 사주로 그린 개그 웹툰 4화' },
  { id: 'mbti', title: 'MBTI × 사주', desc: '겉(MBTI)과 속(사주)이 같은 점과 다른 점' },
  { id: 'job', title: '지금 하는 일과 나', desc: '지금 하는 일과의 궁합, 지금 준비할 것' },
  { id: 'cross', title: '교차 검증', desc: '사주·운·띠·MBTI·직업이 함께 가리키는 것' },
  { id: 'detail', title: '전문 분석', desc: '다섯 기운 · 힘의 세기 · 필요한 기운 · 신살' },
  { id: 'chart', title: '만세력', desc: '원국 상세표 · 시간 보정 내역 · 용어 사전' },
];

function Loading({ children }: { children: ReactNode }) {
  return <p className="py-6 text-ui text-sub">{children}</p>;
}

/** 결제를 팔 때 앞부분만 무료인 카드 — 풀이 리포트는 전부 무료, 인생 웹툰은 1화만 무료 */
const GATED: Sec[] = ['luck', 'webtoon', 'mbti', 'job', 'cross', 'detail', 'chart'];

/**
 * onConcern — 풀이 끝의 '그래서 언제?' 카드가 고민 리포트의 그 고민을 연다.
 * locked — 카드가 잠겼을 때: 무료 앞부분 뒤에 '카드 전부 열기' 상자를 놓고, 나머지는 그리지 않는다.
 *   그 창에서는 고민 리포트(3,900원) 안내를 함께 보이지 않는다 — 값이 다른 두 버튼이 한 화면에 놓이지 않게.
 */
function DetailContent({ id, a, report, onConcern, locked }: { id: Sec; a: SajuAnalysis; report: Report; onConcern: (c: ConcernId, via?: Via) => void; locked: boolean }) {
  const gate =
    locked && GATED.includes(id) ? (
      <Suspense fallback={null}>
        <CardsGate a={a} card={id} />
      </Suspense>
    ) : undefined;
  switch (id) {
    case 'report':
      return <ReportView a={a} onConcern={onConcern} />;
    case 'luck':
      return (
        <>
          <LuckPanel a={a} gate={gate} />
          {!gate && <ConcernBridge a={a} report={report} id="year" lead={seasonOf(a).newYear ? `${seasonOf(a).year}년은 어떤 해일까요?` : '올해 남은 달은 어떻게 보내면 좋을까요?'} onGo={onConcern} />}
        </>
      );
    case 'cross':
    case 'mbti':
    case 'job':
      return (
        <Suspense fallback={<Loading>교차 분석을 계산하는 중…</Loading>}>
          <CrossTabs a={a} report={report} tab={id} gate={gate} />
          {!gate && id === 'mbti' && <ConcernBridge a={a} report={report} id="match" lead="그 사람과는 얼마나 잘 맞을까요?" onGo={onConcern} />}
          {!gate && id === 'job' && <ConcernBridge a={a} report={report} id="career" lead="그래서 지금 옮겨도 될까요?" onGo={onConcern} />}
        </Suspense>
      );
    case 'webtoon':
      return (
        <Suspense fallback={<Loading>웹툰을 그리는 중…</Loading>}>
          <WebtoonPanel a={a} report={report} gate={gate} after={gate ? undefined : (ep) => <ToonNext a={a} ep={ep} onGo={onConcern} />} />
        </Suspense>
      );
    case 'chart':
      return (
        <>
          <Manseryeok a={a} gate={gate} />
          <Glossary />
        </>
      );
    case 'detail':
      return (
        <div className="space-y-14">
          <ElementsPanel a={a} gate={gate} />
          {!gate && <StrengthPanel a={a} />}
          {!gate && <InteractionsPanel a={a} />}
        </div>
      );
  }
}

function ConcernContent({ id, a, report }: { id: ConcernId; a: SajuAnalysis; report: Report }) {
  if (id === 'match')
    return (
      <Suspense fallback={<Loading>궁합 화면을 불러오는 중…</Loading>}>
        <MatchPanel a={a} />
      </Suspense>
    );
  return (
    <Suspense fallback={<Loading>고민 리포트를 불러오는 중…</Loading>}>
      <ConcernBody a={a} report={report} id={id} />
    </Suspense>
  );
}

/** 세부 풀이와 고민 리포트가 함께 쓰는 펼침 줄. 펼친 줄의 제목은 화면 위에 붙어 다닌다 */
function Row({
  id,
  title,
  desc,
  price,
  owned,
  open,
  onToggle,
  children,
}: {
  id: RowId;
  title: string;
  desc: string;
  price?: string;
  /** 이미 산 리포트 — 값 대신 '열림' */ owned?: boolean;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className="border-b border-line">
      <button
        type="button"
        data-row={id}
        data-sticky-tabs={open ? '' : undefined}
        aria-expanded={open}
        onClick={onToggle}
        className={`flex items-center justify-between gap-3 py-4 text-left ${open ? 'sticky top-[6.25rem] z-20 -mx-5 w-[calc(100%+2.5rem)] border-b border-line bg-bg px-5' : 'w-full'}`}
      >
        <span className="min-w-0">
          <span className="block font-serif text-title3 font-bold text-ink">{title}</span>
          <span className="mt-0.5 block text-cap text-sub">{open ? '접으려면 다시 누르세요' : desc}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {owned ? <span className="text-label font-semibold text-accent">열림</span> : price && <span className="text-label text-ink-2 tabular-nums">{price}</span>}
          <Chevron open={open} />
        </span>
      </button>
      {open && (
        <div className="pt-6 pb-12">
          <ErrorBoundary inline resetKey={id}>
            {children}
          </ErrorBoundary>
        </div>
      )}
    </li>
  );
}

const YEAR_COLOR = { wood: '푸른', fire: '붉은', earth: '누런', metal: '흰', water: '검은' } as const;

/**
 * 결론 바로 아래 신년운세 길잡이 — 연말·연초에 가장 많이 찾는 것이라 눈에 띄게.
 * 그해의 간지(丁未 등)를 크게 쓰고, 무엇을 알려 주는지와 버튼을 함께 둔다.
 */
function NewYearHook({ year, onGo }: { year: number; onGo: () => void }) {
  const stem = STEMS[(((year - 4) % 10) + 10) % 10];
  const branch = BRANCHES[(((year - 4) % 12) + 12) % 12];
  return (
    <button type="button" onClick={onGo} className="panel no-print tap mt-6 flex w-full items-center gap-4 rounded-2xl px-5 py-5 text-left">
      <span className="hanja flex shrink-0 flex-col items-center justify-center rounded-xl border border-ink/70 px-3 py-2 text-[30px] leading-[1.1] font-bold text-ink" aria-hidden>
        <span>{stem.hanja}</span>
        <span>{branch.hanja}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-label text-sub">
          {year}년은 {YEAR_COLOR[stem.element]} {branch.animal}의 해
        </span>
        <span className="mt-0.5 block text-title3 font-bold text-ink">내 운은 어떻게 흐를까요?</span>
        <span className="mt-1 block text-label text-ink-2">달마다 힘이 실리는 때와 쉬어 갈 때를 미리 봐요.</span>
        <span className="mt-3 inline-flex h-9 items-center rounded-full bg-accent px-4 text-label font-semibold text-on-accent">{year} 신년운세 보기 ›</span>
      </span>
    </button>
  );
}

/** 이번 달 운세 아래의 고민 리포트 지름길 — 누르면 아래 고민 리포트 칸에서 그 고민이 열리고 그 자리로 간다 */
function ConcernShortcuts({ a, onPick }: { a: SajuAnalysis; onPick: (id: ConcernId) => void }) {
  const season = seasonOf(a);
  return (
    <nav className="no-print mt-10" aria-label="고민 리포트 바로 가기">
      <p className="text-center text-label font-semibold text-ink">지금 고민이 있다면</p>
      <div className="mt-2.5 flex flex-wrap justify-center gap-2">
        {concernsFor(a).map((c) => {
          const hero = c.id === 'year' && season.newYear;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onPick(c.id)}
              className={`h-10 rounded-full border px-4 text-label font-semibold transition-colors ${hero ? 'border-accent bg-accent text-on-accent' : 'border-line text-ink active:bg-fill'}`}
            >
              {c.title}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** 결과 화면의 세 칸 — 무료로 보는 풀이 · 고민 리포트(유료) · 내 사주 원판(전문 표) */
type Tab = 'free' | 'concern' | 'board';
const TABS: { id: Tab; label: string; note?: string }[] = [
  { id: 'free', label: '무료 풀이' },
  { id: 'concern', label: '고민 리포트', note: '유료' },
  { id: 'board', label: '내 사주 원판' },
];

/** 머리말 + 탭 줄 높이 — 펼친 줄로 옮길 때 그만큼 내려서 멈춘다 */
const stickyTop = () => (document.querySelector<HTMLElement>('[data-sticky-head]')?.offsetHeight ?? 56) + (document.querySelector<HTMLElement>('[data-result-tabs]')?.offsetHeight ?? 0);

function ResultTabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  return (
    <>
      {/* 탭 줄이 붙기 전 제자리 — 탭을 바꿀 때 여기로 올린다 */}
      <div data-tabs-anchor className="mt-10" />
      <div data-result-tabs role="tablist" aria-label="결과 보기" className="no-print sticky top-14 z-20 -mx-5 flex h-11 border-b border-line bg-bg px-5">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => onTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-1 border-b-2 text-label font-semibold transition-colors ${tab === t.id ? 'border-ink text-ink' : 'border-transparent text-sub'}`}
          >
            {t.label}
            {t.note && <span className="text-micro font-normal text-sub">{t.note}</span>}
          </button>
        ))}
      </div>
    </>
  );
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
/** 고민 리포트 줄 오른쪽의 정가 — config/plans.ts와 같은 값 */
const priceOf = (id: ConcernId) => (id === 'match' ? `${won(PRICES.partner)}/1명` : won(id === 'year' ? PRICES.year : PRICES.concern));

/** 고민 리포트 칸 맨 위 — 전체 묶음 안내. 결제를 파는 동안에는 누르면 신년운세 칸이 펼쳐지고 '전부 구매하기' 확인 창이 바로 열린다 */
function BundleNote({ a, onBuy, half }: { a: SajuAnalysis; onBuy?: () => void; half?: boolean }) {
  const year = seasonOf(a).title;
  const each = PRICES.concern * 4 + PRICES.year;
  return (
    <div className="panel mt-6" data-bundle>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-ui font-bold text-ink">전체 묶음</p>
        <p className="shrink-0 font-serif text-title3 font-bold text-ink tabular-nums" data-bundle-price>
          {half && <s className="mr-2 font-sans text-label font-normal text-sub">{won(PRICES.all)}</s>}
          {won(half ? promoPrice(PRICES.all) : PRICES.all)}
        </p>
      </div>
      {half && (
        <p className="mt-1 text-label text-ink" data-bundle-promo>
          <span className="tag-pos mr-1.5">{PROMO.name}</span>
          {PROMO.untilLabel}까지 반값이에요.
        </p>
      )}
      <p className="mt-1 text-label text-sub">
        이직·진로, 연애·결혼, 돈, 시험·합격과 {year}, 세부 풀이 카드와 웹툰까지 열려요. 하나씩 사면 {won(each)}이에요. 궁합·재회는 들어 있지 않고 상대마다 {won(PRICES.partner)}이에요.
      </p>
      {onBuy && (
        <Suspense fallback={null}>
          <BundleCta a={a} onBuy={onBuy} />
        </Suspense>
      )}
    </div>
  );
}

export default function Result({ input }: { input: BirthInput }) {
  const [now] = useState(() => Date.now());
  const result = useMemo((): { a: SajuAnalysis } | { error: string } => {
    try {
      return { a: analyze(input, now) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  }, [input, now]);
  /** 이 기기(계정)의 구매 기록 — 카드가 열렸는지 본다 */
  const acct = useAccount();
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<RowId | null>(null);
  /** 아래에서 올라온 풀이 창에 띄운 세부 풀이 */
  const [sheet, setSheet] = useState<Sec | null>(null);
  const [jump, setJump] = useState<{ id: RowId; n: number } | null>(null);
  const [tab, setTab] = useState<Tab>('free');
  /** 입력 화면에서 막 넘어왔으면 '계산하는 중' 화면을 먼저 */
  const [intro, setIntro] = useState(isFreshResult);
  useEffect(clearFreshResult, []);
  // 휴대폰 결제창에서 돌아오면(페이지가 새로 열림) 결제하던 고민 리포트를 펼쳐 그 자리로 간다
  useEffect(() => {
    const reopen = () => {
      let id: string | undefined;
      let y: number | undefined;
      try {
        const saved = JSON.parse(sessionStorage.getItem(STORAGE.payReturn) ?? '{}') as { paymentId?: string; open?: string; y?: number };
        if (saved.paymentId) return; // 아직 결제창에 가 있는 중
        id = saved.open;
        y = saved.y;
        sessionStorage.removeItem(STORAGE.payReturn);
      } catch {
        return;
      }
      if (!id) return;
      // 카드 결제처럼 펼칠 칸이 없으면 결제하러 갈 때 보던 높이로 돌아간다 (맨 위에서 다시 찾지 않게)
      if (!CONCERNS.some((c) => c.id === id)) {
        if (!y) return;
        const to = y;
        setIntro(false);
        window.setTimeout(() => window.scrollTo({ top: to }), 400);
        return;
      }
      setIntro(false);
      setTab('concern');
      setOpen(id as ConcernId);
      setJump({ id: id as ConcernId, n: Date.now() });
    };
    reopen();
    // '전체 묶음' 카드를 한 번 더 눌러 결제 확인 창을 닫았으면 펼친 칸도 접고 카드 자리로 돌아간다
    const fold = () => {
      setOpen(null);
      setJump(null);
      document.querySelector('[data-bundle-buy]')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };
    window.addEventListener('mg-buy-all-closed', fold);
    window.addEventListener('mg-pay-open', reopen);
    return () => {
      window.removeEventListener('mg-buy-all-closed', fold);
      window.removeEventListener('mg-pay-open', reopen);
    };
  }, []);

  // 궁합 전용 주소(?go=match)로 들어왔으면 궁합·재회 칸을 펼쳐 둔다 ('계산하는 중' 화면이 끝나면 그 자리로 간다)
  useEffect(() => {
    if (!takeGoMatch()) return;
    setTab('concern');
    setOpen('match');
    // 화면이 다 그려진 뒤에 그 자리로 옮긴다 (바로 옮기면 아직 자리가 잡히지 않았다)
    window.setTimeout(() => setJump({ id: 'match', n: Date.now() }), 600);
  }, []);
  // 풀이 창 안(카드 잠금 상자 등)에서 '궁합부터 볼래요'를 누르면 그 고민 칸으로 옮긴다
  const openRef = useRef<(id: RowId, via?: Via) => void>(() => {});
  useEffect(() => {
    const on = (e: Event) => {
      // 그냥 고민 이름이거나, 어느 자리에서 넘어왔는지(via)를 함께 담은 것
      const d = (e as CustomEvent<string | { id: string; via?: Via }>).detail;
      const id = typeof d === 'string' ? d : d.id;
      if (CONCERNS.some((c) => c.id === id)) openRef.current(id as ConcernId, typeof d === 'string' ? undefined : d.via);
    };
    window.addEventListener('mg-open-concern', on);
    return () => window.removeEventListener('mg-open-concern', on);
  }, []);

  useEffect(() => {
    // 사주 값(일간 등)은 보내지 않는다 (2026-11-30부터)
    if (!('a' in result)) return;
    // 2026-12-04부터 결과 화면의 기록에 연령대(10살 단위)를 붙인다 — 생년월일은 보내지 않는다
    // 2026-12-20부터 태어난 해(양력 연도 4자리)도 붙인다 — 월·일·시각은 보내지 않는다
    setFunnelAge(result.a.age, result.a.pillars.solarDate.year);
    // 성별은 전략에 쓰려고 남긴다 — 처리방침 '사이트를 쓸 때'에 적었다 (2026-12-15)
    track('analyze', { gender: input.gender }, false);
  }, [result, input.gender]);
  // 고민 리포트를 펼치면 (줄을 누르든, 결론 아래 지름길이나 세부 풀이의 안내로 오든) 그 고민을 한 번 센다
  useEffect(() => {
    if (open && CONCERNS.some((c) => c.id === open)) track('concern_open', { item: open });
  }, [open]);

  const report = useMemo(() => ('a' in result ? generateReport(result.a) : null), [result]);
  const cross = useMemo(() => ('a' in result && report ? crossReport(result.a, report) : null), [result, report]);
  const month = useMemo(() => {
    if (!('a' in result)) return null;
    const w = upcomingMonths(result.a, 1)[0];
    return w ? { w, r: readLuck(result.a, w, '달'), label: monthLabel(result.a, w) } : null;
  }, [result]);

  // 펼치거나 접은 뒤, 그 항목의 제목이 머리말 바로 아래 오도록.
  // 펼친 항목의 제목 줄은 화면 위에 붙어 다니므로(sticky) 제 자리를 알려면 감싼 <li>의 위치를 읽는다.
  useEffect(() => {
    if (!jump) return;
    const row = document.querySelector<HTMLElement>(`[data-row="${jump.id}"]`)?.closest('li');
    if (!row) return;
    const top = row.getBoundingClientRect().top + window.scrollY - stickyTop();
    // 위에 펼쳐 둔 긴 풀이가 접히면 거리가 멀어지므로, 멀 때는 바로 옮긴다
    const far = Math.abs(top - window.scrollY) > window.innerHeight * 1.5;
    window.scrollTo({ top, behavior: far ? 'auto' : scrollMotion() });
  }, [jump, intro]);

  if ('error' in result || !report || !cross) {
    return (
      <div className="wrap py-12">
        <p className="text-ui text-ink">{'error' in result ? result.error : '결과를 만들지 못했어요.'}</p>
        <button type="button" className="btn-secondary mt-6" onClick={() => goToStep(1)}>
          다시 입력하기
        </button>
      </div>
    );
  }
  const a = result.a;
  const p = a.pillars;
  /** 카드가 잠겼는지 — 결제를 팔 때만, '카드 전부 열기'를 샀거나 다른 리포트를 하나라도 산 사람에게는 열려 있다 */
  const cardsLocked = CARDS_LOCK && !entOf(acct.purchases, sajuKey(a), seasonKey(a)).cards;
  /** 이 사주로 돈을 내고 산 것이 있는지 — 오늘의 운세가 열린다 */
  const ent = entOf(acct.purchases, sajuKey(a), seasonKey(a));
  const payer = ent.cards;
  const todayOn = (PAYWALL_DEMO || !BETA_FREE) && !TOSS;
  /** 카드 귀퉁이 표시 (결제를 팔 때만) */
  const badgeOf = (id: Sec) => (!CARDS_LOCK ? undefined : id === 'report' ? '무료' : !cardsLocked ? '열림' : id === 'webtoon' ? '1화 무료' : '미리보기');
  if (intro) return <Analyzing a={a} onDone={() => setIntro(false)} />;
  const toggle = (id: RowId) => {
    setVia(id);
    setOpen((cur) => (cur === id ? null : id));
    setJump({ id, n: Date.now() });
  };
  // 세부 풀이는 아래에서 올라오는 창으로, 고민 리포트는 아래 칸에서 펼친다
  const openSection = (id: RowId, via?: Via) => {
    // 어느 자리에서 넘어왔는지 (웹툰 끝·결제 완료 창) — 그냥 열면 지운다
    setVia(id, via);
    if (DETAILS.some((d) => d.id === id)) {
      pushSheetState();
      setSheet(id as Sec);
      return;
    }
    const go = () => {
      setSheet(null);
      setTab('concern');
      setOpen(id);
      setJump({ id, n: Date.now() });
    };
    // 풀이 창에서 고민 리포트로 넘어갈 때는 창의 기록을 걷은 뒤(스크롤 복원이 끝난 뒤) 옮긴다
    if (popSheetState()) window.addEventListener('popstate', () => requestAnimationFrame(go), { once: true });
    else go();
  };
  openRef.current = openSection;
  // 탭을 바꾸면 탭 줄이 화면 위에 오도록 (이미 위에 있으면 그대로)
  const pickTab = (t: Tab) => {
    setTab(t);
    const anchor = document.querySelector<HTMLElement>('[data-tabs-anchor]');
    if (!anchor) return;
    const top = anchor.getBoundingClientRect().top + window.scrollY - (document.querySelector<HTMLElement>('[data-sticky-head]')?.offsetHeight ?? 56);
    if (window.scrollY > top) window.scrollTo({ top, behavior: 'auto' });
  };
  const edit = () => {
    saveDraft(inputToDraft(input));
    goToStep(1);
  };
  const share = async () => {
    // 생년월일이 든 결과 주소 대신 첫 화면 주소를 복사한다 — 받은 사람은 자기 사주를 넣게 (내 결과는 '최근 본 사주'와 PDF 저장으로 다시 봐요)
    if (!(await copySiteLink('copy', 'result'))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const summary = report.sections.find((s) => s.id === 'summary');
  const strengths = summary?.blocks.find((b) => b.heading.includes('무기'))?.items ?? [];
  const weaknesses = summary?.blocks.find((b) => b.heading.includes('약점'))?.items ?? [];
  const clean = (t: string) => t.replace(/^\[[^\]]+\]\s*/, '').replace(/^그러나 과하면:\s*/, '');
  const cd = a.currentDaeun;
  const facts: { label: string; value: string; sub: string; term: string }[] = [
    { label: '타고난 힘', value: LEVEL_PLAIN[a.strength.level].short, sub: `${a.strength.level} · ${a.strength.score.toFixed(0)}%`, term: a.strength.score >= 48 ? '신강' : '신약' },
    { label: '가장 필요한 기운', value: elWord(a.yongsin.yongsin), sub: '용신', term: '용신' },
    {
      label: '지금의 10년',
      value: cd ? `${DECADE_THEME[groupOf(cd.stemTenGod)].label}의 10년` : '-',
      sub: cd ? `${pillarHanja(cd.pillar)} 대운 · ${cd.startYear}–${cd.endYear}` : '',
      term: '대운',
    },
  ];
  /** 세부 풀이 카드 앞면의 한 줄 — 내 사주로 쓴 문장 */
  const cardLine: Record<Sec, string> = {
    report: strengths[0] ? clean(strengths[0].text) : cross.card.subline,
    luck: month ? month.r.headline : facts[2].value,
    cross: cross.card.headline,
    mbti: cross.mbti ? `${cross.mbti.type} — 사주와 네 가지 축 중 ${cross.mbti.agree}개가 같아요` : 'MBTI를 넣으면 겉과 속이 같은 점과 다른 점을 비교해요',
    job: cross.job ? cross.job.headline : '하는 일을 넣으면 지금 일과의 궁합을 봐요',
    webtoon: '내 사주로 그린 개그 웹툰 4화',
    chart: `${pillarHanja(p.day)}일주 · 원국 상세표와 시간 보정 내역`,
    detail: `${facts[0].value} · 가장 필요한 기운은 ${facts[1].value}`,
  };
  const lean = sajuAxes(a);
  const shareData: StoryData = {
    name: input.name,
    headline: cross.card.headline,
    subline: cross.card.subline,
    tags: cross.card.tags,
    outer: cross.card.outer,
    inner: cross.card.inner,
    mbti: cross.mbti ? { type: cross.mbti.type, nick: cross.mbti.profile.nick, letters: cross.mbti.axes.map((v) => ({ user: v.user ?? '', saju: v.saju.lean, verdict: v.verdict })) } : null,
    sajuLetters: AXES.map((k) => lean[k].lean),
    ilju: { hanja: pillarHanja(p.day), ko: `${STEMS[p.day.stem].ko}${BRANCHES[p.day.branch].ko}` },
  };
  const born = `${input.calendar === 'lunar' ? `음력 ${p.lunarDate.year}년 ${p.lunarDate.leap ? '윤' : ''}${p.lunarDate.month}월 ${p.lunarDate.day}일` : `양력 ${p.solarDate.year}년 ${p.solarDate.month}월 ${p.solarDate.day}일`}${
    p.timeKnown ? ` ${String(input.hour).padStart(2, '0')}:${String(input.minute ?? 0).padStart(2, '0')}` : ' · 시간 모름'
  }`;

  return (
    <div className="wrap pb-20">
      <div className="no-print flex flex-wrap items-start justify-between gap-x-4 gap-y-2 pt-5">
        <p className="min-w-[11rem] flex-1 text-cap text-sub">{[input.name, input.gender === 'male' ? '남성' : '여성', born, input.placeName, `만 ${a.age}세`].filter(Boolean).join(' · ')}</p>
        <div className="ml-auto flex shrink-0 gap-3 text-cap font-semibold">
          <button type="button" className="tap text-accent" onClick={edit}>
            정보 수정
          </button>
          <button type="button" className="tap text-accent" onClick={share}>
            {copied ? '복사됨' : TOSS ? '링크 복사' : '사이트 링크 복사'}
          </button>
          {/* 토스 웹뷰에서는 인쇄(PDF 저장)가 열리지 않는다 */}
          {!TOSS && (
            <button
              type="button"
              className="tap text-accent"
              onClick={() => {
                const app = inApp();
                track('share_click', { item: 'page_pdf', offer: 'pdf', ...(app ? { app } : {}) }, false);
                window.print();
              }}
            >
              PDF 저장
            </button>
          )}
        </div>
      </div>
      {!TOSS && <SaveMine hash={`#/r?${encodeInput(input)}`} />}

      <section className="mt-6 rounded-2xl border border-paper-edge bg-paper px-5 py-9 text-center" aria-labelledby="conclusion">
        <h1 id="conclusion" className="text-display text-ink">
          {cross.card.headline}
        </h1>
        <p className="mx-auto mt-3 max-w-[30em] font-serif text-read text-sub">{cross.card.subline}</p>
        <button type="button" className="link tap no-print mt-3 text-label" onClick={() => openSection('cross')}>
          이 결론의 근거 보기
        </button>
      </section>
      {/* 궁합·재회로 가는 지름길 — 광고로 온 결제의 절반 이상이 궁합이라 결론 바로 아래에 둔다 */}
      <button type="button" className="btn-secondary no-print mt-4 w-full" onClick={() => openSection('match')} data-go-match>
        상대 생일 넣고 궁합 보기
      </button>

      {seasonOf(a).newYear && <NewYearHook year={seasonOf(a).year} onGo={() => openSection('year')} />}

      {a.warnings.some((w) => w.kind !== 'unknownTime') && (
        <div className="mt-8 border-l-2 border-ink pl-4">
          <p className="text-label font-semibold text-ink">태어난 시각이 경계에 가까워요</p>
          <p className="mt-1 text-label text-sub">계산 기준에 따라 사주가 달라질 수 있어요.</p>
          <button type="button" className="link tap no-print mt-1 text-label" onClick={() => openSection('chart')}>
            만세력에서 확인하기
          </button>
        </div>
      )}

      {(PAYWALL_DEMO || !BETA_FREE) && !TOSS && <EventGate />}
      <NextReco a={a} onGo={openSection} />
      <ResultTabs tab={tab} onTab={pickTab} />

      {tab === 'free' && (
        <>
          {/* 리포트를 산 사람에게는 날마다 바뀌는 오늘의 운세를 맨 위에 — 다시 들어올 까닭 */}
          {todayOn && payer && <TodayCard a={a} open onBuy={() => pickTab('concern')} />}
          <HitsCard key={encodeInput(input)} a={a} />

          <section className="mt-14" aria-labelledby="details">
            <h2 id="details" className="text-center text-title2 text-ink">
              카드를 넘기며 나를 읽어 보세요
            </h2>
            <p className="mt-1 text-center text-label text-sub">한 번 누르면 뒤집히고, 한 번 더 누르면 풀이가 열려요.</p>
            {/* 시행 전 알림 — 무료 범위가 바뀌는 날을 미리 알린다 (결제를 파는 동안, 시행일 전까지만) */}
            {!CARDS_LOCK && !BETA_FREE && (
              <p className="mx-auto mt-3 max-w-[30em] text-center text-cap text-sub" data-cards-notice>
                {CARDS_FROM_LABEL}부터 풀이 리포트와 웹툰 1화를 뺀 카드는 앞부분까지 무료예요. 나머지는 {PRICES.cards.toLocaleString('ko-KR')}원에 한 번에 열고, 리포트를 하나라도 산 분은 그대로 다 볼
                수 있어요.{' '}
                <a className="link" href="#/pricing">
                  요금 안내
                </a>
              </p>
            )}
            <div className="mt-6">
              <DetailCards items={DETAILS.map((d) => ({ id: d.id, title: d.title, line: cardLine[d.id], badge: badgeOf(d.id) }))} onOpen={(id) => openSection(id as Sec)} />
            </div>
          </section>

          {(strengths.length > 0 || weaknesses.length > 0) && (
            <>
              <section className="mt-14">
                <h2 className="text-center text-title2 text-ink">이런 점이 강해요</h2>
                <ol className="mt-5 space-y-5">
                  {strengths.slice(0, 3).map((s, i) => (
                    <li key={i} className="flex gap-4">
                      <span className="w-4 shrink-0 font-serif text-title3 font-bold text-accent tabular-nums">{i + 1}</span>
                      <p className="read">
                        <Lead text={clean(s.text)} />
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
              <section className="mt-12">
                <h2 className="text-center text-title2 text-ink">이런 점은 조심하세요</h2>
                <ol className="mt-5 space-y-5">
                  {weaknesses.slice(0, 3).map((s, i) => (
                    <li key={i} className="flex gap-4">
                      <span className="w-4 shrink-0 font-serif text-title3 font-bold text-ink tabular-nums">{i + 1}</span>
                      <p className="read">
                        <Lead text={clean(s.text)} />
                      </p>
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}

          {month && (
            <section className="panel mt-12">
              <p className="kicker">
                이번 달 운세 <span className="font-normal text-sub">· {month.label.title}</span>
              </p>
              <h3 className="mt-2 text-title3 text-ink">{month.r.headline}</h3>
              {/* 이번 달 할 일·피할 일은 '카드 전부 열기'에 들어 있다 — 잠긴 동안에는 제목만 */}
              {!cardsLocked && (
                <dl className="mt-4 space-y-3 text-ui text-ink-2">
                  <div className="flex gap-3">
                    <dt className="tag-pos mt-0.5 h-fit">좋아요</dt>
                    <dd>
                      <Gloss text={month.r.good[0]} />
                    </dd>
                  </div>
                  <div className="flex gap-3">
                    <dt className="tag-neg mt-0.5 h-fit">조심</dt>
                    <dd>
                      <Gloss text={month.r.caution[0]} />
                    </dd>
                  </div>
                </dl>
              )}
              <SwitchNote a={a} w={month.w} />
              <button type="button" className="link tap no-print mt-4 text-label" onClick={() => openSection('luck')}>
                {cardsLocked ? '이번 달 풀이 보기' : '월별 풀이 전체 보기'}
              </button>
            </section>
          )}

          {todayOn && !payer && <TodayCard a={a} open={false} onBuy={() => pickTab('concern')} />}
          <ConcernShortcuts a={a} onPick={openSection} />
          {!TOSS && <SaveMineOffer hash={`#/r?${encodeInput(input)}`} />}
          <ShareSection a={a} d={shareData} />
        </>
      )}

      {tab === 'concern' && (
        <section className="mt-10" aria-labelledby="concerns">
          <h2 id="concerns" className="text-center text-title2 text-ink">
            지금 어떤 고민이 있어요?
          </h2>
          <p className="mx-auto mt-2 max-w-[30em] text-center text-label text-sub">
            {TRIM_FREE
              ? '고민마다 리포트에 어떤 답이 들어 있는지 미리 볼 수 있어요. 한 줄 답과 그 이유, 좋은 시기·피할 시기와 지금 할 일은 상세 리포트에 있어요.'
              : '고민마다 한 줄 답과 그 이유, 지금 보이는 신호는 무료예요. 좋은 시기·피할 시기와 지금 할 일을 담은 상세 리포트가 유료예요.'}
          </p>
          <BundleNote
            a={a}
            half={!TOSS && promoLive() && !!readPromo() && !promoUsed(acct.purchases) && ent.spent === 0 && !ent.all}
            onBuy={
              PAYWALL_DEMO || !BETA_FREE
                ? () => {
                    setOpen('year');
                    setJump({ id: 'year', n: Date.now() });
                    requestBuyAll();
                  }
                : undefined
            }
          />
          {/* 내 구매 코드 — 산 것이 있을 때만 보인다 (결제를 파는 동안) */}
          {(PAYWALL_DEMO || !BETA_FREE) && (
            <div className="mt-5">
              <Suspense fallback={null}>
                <ConcernTop a={a} />
              </Suspense>
            </div>
          )}
          <ul className="mt-4 border-t border-line">
            {concernsFor(a).map((c) => (
              <Row key={c.id} id={c.id} title={c.title} desc={c.ask} price={priceOf(c.id)} owned={c.id !== 'match' && isOpen(ent, c.id)} open={open === c.id} onToggle={() => toggle(c.id)}>
                <ConcernContent id={c.id} a={a} report={report} />
              </Row>
            ))}
          </ul>
        </section>
      )}

      {tab === 'board' && (
        <section className="mt-10" aria-labelledby="board">
          <h2 id="board" className="text-center text-title2 text-ink">
            내 사주 원판
          </h2>
          <p className="mt-1 text-center text-label text-sub">모든 풀이가 나온 바탕이에요. 태어난 해·달·날·시의 여덟 글자와 다섯 기운의 세기예요.</p>
          <div className="mt-6">
            <PillarTable a={a} />
          </div>

          <div className="mt-8">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="font-sans text-label font-semibold text-ink">다섯 기운의 세기</h3>
              <span className="text-micro text-sub">원이 클수록 센 기운 · 점선은 서로 낳아 주는 순서</span>
            </div>
            <div className="mt-4">
              <ElementWheel percent={a.elements.percent} me={STEMS[p.day.stem].element} />
            </div>
          </div>

          <dl className="mt-8 border-t border-line">
            {facts.map((f) => (
              <div key={f.label} className="flex items-baseline justify-between gap-4 border-b border-line py-3.5">
                <dt className="text-label text-sub">{f.label}</dt>
                <dd className="text-right">
                  <div className="font-serif text-[1.0625rem] font-bold text-ink">{f.value}</div>
                  {f.sub && (
                    <div className="mt-0.5 text-micro text-sub">
                      <Term t={f.term}>{f.sub}</Term>
                    </div>
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <div className="no-print mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-label">
            <button type="button" className="link tap" onClick={() => openSection('chart')}>
              만세력 상세표
            </button>
            <button type="button" className="link tap" onClick={() => openSection('detail')}>
              전문 분석
            </button>
          </div>
        </section>
      )}

      <ReviewForm a={a} />
      {DETAILS.filter((d) => d.id === sheet).map((d) => (
        <Sheet key={d.id} kicker="세부 풀이" title={d.title} onClose={() => popSheetState() || setSheet(null)} onGone={() => setSheet(null)}>
          <ErrorBoundary inline resetKey={d.id}>
            <DetailContent id={d.id} a={a} report={report} onConcern={openSection} locked={cardsLocked} />
          </ErrorBoundary>
        </Sheet>
      ))}
    </div>
  );
}

function Glossary() {
  const entries = Object.entries(GLOSSARY);
  return (
    <section className="mt-14">
      <h3 className="text-title3 text-ink">용어 사전</h3>
      <p className="mt-1 text-label text-sub">점선 밑줄이 있는 말은 눌러서 바로 뜻을 볼 수 있어요. 여기에는 {entries.length}개 용어를 모두 모았어요.</p>
      <div className="mt-4">
        <Disclosure summary={`용어 ${entries.length}개 펼쳐 보기`}>
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            {entries.map(([k, v]) => (
              <div key={k}>
                <dt className="font-serif font-bold text-ink">{k}</dt>
                <dd className="text-label text-sub">{v}</dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      </div>
    </section>
  );
}
