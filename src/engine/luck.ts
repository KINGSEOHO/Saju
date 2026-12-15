/** 대운 · 세운 · 월운 */
import { solarTermInYear } from './astro.ts';
import { BRANCHES, JIE_LONGITUDES, JIE_NAMES, STEMS, ganzhi, ganzhiIndex, mainStemOf, type Element } from './constants.ts';
import { luckInteractions, type Interaction, type InteractionKind, type Position } from './interactions.ts';
import { jieAround, monthPillarOf, yearPillarOf, type Gender, type Pillar } from './pillars.ts';
import type { GodRole } from './strength.ts';
import { tenGodOfBranch, tenGodOfStem, twelveStage, type TenGod, type TwelveStage } from './tenGods.ts';

export interface LuckPillar {
  pillar: Pillar;
  stemTenGod: TenGod;
  branchTenGod: TenGod;
  stage: TwelveStage;
  stemRole: GodRole;
  branchRole: GodRole;
  /** 0~100, 50 = 중립 */
  score: number;
  interactions: Interaction[];
  /** 일지 충/합, 월지 충 등 핵심 신호 */
  flags: string[];
}

export interface Daeun extends LuckPillar {
  /** 시작 나이(만, 소수) */
  startAge: number;
  startYear: number;
  endYear: number;
}

export interface DaeunInfo {
  forward: boolean;
  /** 절입까지(또는 절입부터) 일수 */
  diffDays: number;
  /** 전통 대운수 (반올림) */
  daeunsu: number;
  /** 정밀 대운 시작 시점 */
  startMs: number;
  startAgeYears: number;
  startAgeMonths: number;
  list: Daeun[];
  basisJie: string;
}

interface NatalCtx {
  dayStem: number;
  roles: Record<Element, GodRole>;
  elementScore: Record<Element, number>;
  stems: { pos: Position; idx: number }[];
  branches: { pos: Position; idx: number }[];
}

function branchElementScore(branch: number, score: Record<Element, number>): number {
  const h = BRANCHES[branch].hidden;
  const total = h.reduce((a, [, d]) => a + d, 0);
  return h.reduce((a, [s, d]) => a + (score[STEMS[s].element] * d) / total, 0);
}

/**
 * 운의 지지가 원국(세운이면 대운까지)의 글자와 삼합·방합·반합을 이루면, 그 지지 몫의 일부가 합으로 생긴 오행으로 옮겨 간다.
 * 비율은 원국 안의 합(strength.ts combinationTransfers)과 같다 — 세 글자가 다 모이면 절반, 왕지를 낀 반합은 4분의 1.
 * 풀이 글(luckReading)은 전부터 '기운이 크게 모여요'라고 말해 왔는데 점수에는 들어가지 않던 것을 맞췄다 (2026-12).
 */
const HAP_SHIFT: Partial<Record<InteractionKind, number>> = { 삼합: 0.5, 방합: 0.5, 반합: 0.25 };

/** 운 한 기둥의 천간 몫·지지 몫(오행 점수 -2~2)과, 원국과의 충으로 깎는 값 */
interface LuckParts {
  stem: number;
  branch: number;
  penalty: number;
}

function partsOf(ctx: NatalCtx, stem: number, branch: number, inter: Interaction[]): LuckParts {
  let b = branchElementScore(branch, ctx.elementScore);
  let shift = 0;
  let el: Element | null = null;
  for (const it of inter) {
    const r = HAP_SHIFT[it.kind] ?? 0;
    if (it.element && r > shift) [shift, el] = [r, it.element];
  }
  if (el) b = b * (1 - shift) + ctx.elementScore[el] * shift;
  let penalty = 0;
  for (const it of inter) {
    if (it.kind !== '육충') continue;
    if (it.positions.includes('day')) penalty += 0.25;
    if (it.positions.includes('month')) penalty += 0.15;
  }
  return { stem: ctx.elementScore[STEMS[stem].element], branch: b, penalty };
}

/** raw ∈ [-2, 2] → 15~85 (원국과의 충·형으로 추가 하락 가능). 극단적 단정(0점·100점)을 피한다. */
const toScore = (raw: number) => Math.max(5, Math.min(95, Math.round(50 + raw * 17.5)));

export function evaluateLuck(
  ctx: NatalCtx,
  stem: number,
  branch: number,
  pos: Position,
  stemWeight: number,
): LuckPillar {
  const stemRole = ctx.roles[STEMS[stem].element];
  const branchRole = ctx.roles[STEMS[mainStemOf(branch)].element];
  const inter = luckInteractions(ctx.stems, ctx.branches, stem, branch, pos);
  const parts = partsOf(ctx, stem, branch, inter);
  const raw = parts.stem * stemWeight + parts.branch * (1 - stemWeight) - parts.penalty;
  const flags: string[] = [];
  for (const it of inter) {
    if (it.kind === '육충' && it.positions.includes('day')) flags.push('일지충: 배우자·주거·건강의 변동');
    if (it.kind === '육충' && it.positions.includes('month')) flags.push('월지충: 직장·사회적 환경의 변동');
    if (it.kind === '육합' && it.positions.includes('day')) flags.push('일지합: 인연·결속(연애·결혼 신호)');
    if (it.kind === '삼형') flags.push(`${it.chars} 삼형: 수술·사고·법적 문제 주의`);
    if (it.kind === '형') flags.push(`${it.chars} 형: 마찰·서류 문제 주의`);
    if (it.kind === '천간합' && it.positions.includes('day')) flags.push('일간합: 묶임·새로운 관계 또는 계약');
  }
  const score = toScore(raw);
  return {
    pillar: { stem, branch, index: ganzhiIndex(stem, branch) },
    stemTenGod: tenGodOfStem(ctx.dayStem, stem),
    branchTenGod: tenGodOfBranch(ctx.dayStem, branch),
    stage: twelveStage(ctx.dayStem, branch),
    stemRole,
    branchRole,
    score,
    interactions: inter,
    flags: [...new Set(flags)],
  };
}

const YEAR_MS = 365.2422 * 86400000;

export function computeDaeun(
  ctx: NatalCtx,
  birthUtcMs: number,
  yearStem: number,
  monthPillar: Pillar,
  gender: Gender,
): DaeunInfo {
  const yang = STEMS[yearStem].polarity === 'yang';
  const forward = (yang && gender === 'male') || (!yang && gender === 'female');
  const { prev, next } = jieAround(birthUtcMs);
  const target = forward ? next : prev;
  const diffDays = Math.abs(target.ms - birthUtcMs) / 86400000;
  const daeunsu = Math.max(1, Math.round(diffDays / 3));
  const startYearsPrecise = diffDays / 3;
  const startMs = birthUtcMs + startYearsPrecise * YEAR_MS;
  const startAgeYears = Math.floor(startYearsPrecise);
  const startAgeMonths = Math.floor((startYearsPrecise - startAgeYears) * 12);

  const list: Daeun[] = [];
  for (let i = 1; i <= 10; i++) {
    const idx = (monthPillar.index + (forward ? i : -i) + 600) % 60;
    const g = ganzhi(idx);
    const lp = evaluateLuck(ctx, g.stem, g.branch, 'daeun', 0.4);
    const startAge = startYearsPrecise + (i - 1) * 10;
    const sYear = new Date(startMs + (i - 1) * 10 * YEAR_MS).getUTCFullYear();
    list.push({ ...lp, startAge, startYear: sYear, endYear: sYear + 9 });
  }
  return {
    forward, diffDays, daeunsu, startMs, startAgeYears, startAgeMonths, list,
    basisJie: `${target.name}(${forward ? '다음' : '이전'} 절입)`,
  };
}

export interface Seun extends LuckPillar {
  year: number;
  /** 만 나이(그 해 생일 이후 기준) */
  age: number;
  daeun: Daeun | null;
  /** 대운과 합산한 종합 점수 */
  combined: number;
  /** 그해와 대운 사이의 충·합, 대운까지 모여 이루는 삼합·방합·반합 (종합 점수에 반영) */
  withDaeun: Interaction[];
}

/**
 * 대운과 그해(세운)가 서로 부딪히거나(충) 묶이면(합) 그해에는 두 글자 모두 제 힘을 다 내지 못한다.
 * 세운은 임금, 대운은 신하라는 옛 원칙대로 부딪힐 때는 대운 쪽이 더 크게 흔들린다.
 * 그래서 대운이 받쳐 주던 사람은 그해가 덜 좋고, 대운이 짐이던 사람은 그해 숨을 돌린다. 지지의 충이 가장 세다.
 */
const DAEUN_CUT: Partial<Record<InteractionKind, { part: 'stem' | 'branch'; daeun: number; seun: number }>> = {
  육충: { part: 'branch', daeun: 0.5, seun: 0.25 },
  천간충: { part: 'stem', daeun: 0.3, seun: 0.15 },
  천간합: { part: 'stem', daeun: 0.4, seun: 0.4 },
  육합: { part: 'branch', daeun: 0.2, seun: 0.2 },
};

/** 그해의 종합 점수 — 세운 55% + 대운 45%에, 둘 사이의 충·합과 대운까지 모여 이루는 합을 더한다 */
function seunWithDaeun(ctx: NatalCtx, lp: LuckPillar, d: Daeun): { combined: number; withDaeun: Interaction[] } {
  const { stem, branch } = lp.pillar;
  const both = luckInteractions([...ctx.stems, { pos: 'daeun', idx: d.pillar.stem }], [...ctx.branches, { pos: 'daeun', idx: d.pillar.branch }], stem, branch, 'seun');
  const withDaeun = both.filter((x) => x.positions.includes('daeun'));
  // 원국과의 관계는 원국만 넣고 구한 것(lp.interactions)을 쓴다 — 대운이 그해와 같은 글자면 합의 자리를 대운이 가져가 그해의 합이 빠지기 때문
  const sp = partsOf(ctx, stem, branch, [...lp.interactions, ...withDaeun]);
  const dp = partsOf(ctx, d.pillar.stem, d.pillar.branch, d.interactions);
  for (const it of withDaeun) {
    const cut = DAEUN_CUT[it.kind];
    if (!cut || it.positions.length !== 2) continue;
    sp[cut.part] *= 1 - cut.seun;
    dp[cut.part] *= 1 - cut.daeun;
  }
  const s = toScore(sp.stem * 0.5 + sp.branch * 0.5 - sp.penalty);
  const dd = toScore(dp.stem * 0.4 + dp.branch * 0.6 - dp.penalty);
  return { combined: Math.round(s * 0.55 + dd * 0.45), withDaeun };
}

export function computeSeun(ctx: NatalCtx, daeun: DaeunInfo, birthYear: number, fromYear: number, toYear: number): Seun[] {
  const out: Seun[] = [];
  for (let y = fromYear; y <= toYear; y++) {
    const p = yearPillarOf(y);
    const lp = evaluateLuck(ctx, p.stem, p.branch, 'seun', 0.5);
    // 그해에 시작하는 대운은 그해부터 본다 — 대운 표기('2032~2041년')와 같은 기준. 실제 바뀌는 날은 그해 안의 어느 날이다
    const mid = Date.UTC(y, 6, 1);
    const d = [...daeun.list].reverse().find((x) => Date.UTC(x.startYear, 0, 1) <= mid) ?? null;
    const { combined, withDaeun } = d ? seunWithDaeun(ctx, lp, d) : { combined: lp.score, withDaeun: [] };
    const flags = withDaeun.some((x) => x.kind === '육충') ? [...lp.flags, '대운충: 10년 큰 흐름이 흔들림'] : lp.flags;
    out.push({ ...lp, flags, year: y, age: y - birthYear, daeun: d, combined, withDaeun });
  }
  return out;
}

export interface Wolun extends LuckPillar {
  sajuYear: number;
  jieName: string;
  startMs: number;
}

/** 사주 연도(입춘~다음 입춘)의 12개월 월운 */
export function computeWolun(ctx: NatalCtx, sajuYear: number): Wolun[] {
  const yp = yearPillarOf(sajuYear);
  const out: Wolun[] = [];
  for (let order = 0; order < 12; order++) {
    const p = monthPillarOf(yp.stem, order);
    const lon = JIE_LONGITUDES[order];
    const gy = order >= 11 ? sajuYear + 1 : sajuYear; // 소한(축월)은 다음 해 1월
    const t = solarTermInYear(gy, lon);
    const lp = evaluateLuck(ctx, p.stem, p.branch, 'wolun', 0.4);
    out.push({ ...lp, sajuYear, jieName: JIE_NAMES[order], startMs: t.ms });
  }
  return out;
}
