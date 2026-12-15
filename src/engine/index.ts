/** 사주 분석 진입점 */
import { BRANCHES, STEMS, mainStemOf, type Element } from './constants.ts';
import { findInteractions, type Interaction, type Position } from './interactions.ts';
import { computeDaeun, computeSeun, computeWolun, type Daeun, type DaeunInfo, type Seun, type Wolun } from './luck.ts';
import { boundaryAnalysis, computePillars, ipchunMs, type BirthInput, type BoundaryWarning, type Pillar, type PillarResult } from './pillars.ts';
import { findSinsal, gongmang, twelveSinsal, type SinsalHit, type TwelveSinsal } from './sinsal.ts';
import {
  analyzeElements, analyzeGyeokguk, analyzeStrength, analyzeYongsin,
  type ElementAnalysis, type Gyeokguk, type NatalChars, type StrengthAnalysis, type YongsinAnalysis,
} from './strength.ts';
import { tenGodOfBranch, tenGodOfStem, twelveStage, type TenGod, type TwelveStage } from './tenGods.ts';

export * from './constants.ts';
export type { BirthInput, Pillar, PillarResult, BoundaryWarning } from './pillars.ts';
export { fmtKst } from './pillars.ts';
export type { Interaction, Position } from './interactions.ts';
export type { SinsalHit } from './sinsal.ts';
export type { ElementAnalysis, StrengthAnalysis, StrengthLevel, YongsinAnalysis, Gyeokguk, GodRole, EokbuCase } from './strength.ts';
export type { Daeun, DaeunInfo, Seun, Wolun, LuckPillar } from './luck.ts';
export type { TenGod, TenGodGroup, TwelveStage } from './tenGods.ts';

export interface PositionInfo {
  pos: Position;
  label: string;
  pillar: Pillar;
  stemTenGod: TenGod | '일간';
  branchTenGod: TenGod;
  hidden: { stem: number; tenGod: TenGod; days: number }[];
  /** 일간 기준 12운성 (봉법) */
  stage: TwelveStage;
  /** 해당 기둥 천간 자신의 12운성 (좌법) */
  selfStage: TwelveStage;
  /** 년지 기준 12신살 */
  twelveSinsal: TwelveSinsal;
  gongmang: boolean;
}

export interface SajuAnalysis {
  input: BirthInput;
  pillars: PillarResult;
  warnings: BoundaryWarning[];
  positions: PositionInfo[];
  elements: ElementAnalysis;
  strength: StrengthAnalysis;
  gyeokguk: Gyeokguk;
  yongsin: YongsinAnalysis;
  interactions: Interaction[];
  sinsal: SinsalHit[];
  daeun: DaeunInfo;
  currentDaeun: Daeun | null;
  seun: Seun[];
  wolun: Wolun[];
  /** 현재 만 나이 */
  age: number;
  now: number;
  currentSajuYear: number;
  /** 태어난 시간을 모를 때만 — 열두 시각을 하나씩 넣어 본 결과 */
  timeScan: TimeScan | null;
}

/** 시간 모름일 때, 가능한 열두 시각(자시~해시)마다 용신과 신강·신약이 어떻게 나오는지 */
export interface TimeScan {
  /** 시지(0=자 … 11=해)마다의 판정 */
  byHour: { branch: number; yongsin: Element; strong: boolean }[];
  /** 가장 많이 나온 용신과 그 시각 수 */
  top: { yongsin: Element; hours: number };
  /** 열두 시각 모두 용신이 같다 */
  yongsinSame: boolean;
  /** 열두 시각 모두 신강·신약 쪽이 같다 */
  sideSame: boolean;
  /** 시주 없이(여섯 글자로) 낸 용신과 같은 용신이 나오는 시각 수 */
  agree: number;
}

function scanHours(natal: NatalChars, base: Element): TimeScan {
  const byHour = BRANCHES.map((_, hb) => {
    // 시주의 천간은 일간에서 정해진다 (오서둔: 갑·기일은 갑자시부터)
    const n: NatalChars = { ...natal, stems: [...natal.stems, { pos: 'hour', idx: ((natal.dayStem % 5) * 2 + hb) % 10 }], branches: [...natal.branches, { pos: 'hour', idx: hb }] };
    const el = analyzeElements(n);
    const st = analyzeStrength(n, el);
    return { branch: hb, yongsin: analyzeYongsin(n, el, st).yongsin, strong: st.score >= 48 };
  });
  const tally = new Map<Element, number>();
  for (const h of byHour) tally.set(h.yongsin, (tally.get(h.yongsin) ?? 0) + 1);
  const [yongsin, hours] = [...tally].sort((a, b) => b[1] - a[1])[0];
  return { byHour, top: { yongsin, hours }, yongsinSame: tally.size === 1, sideSame: new Set(byHour.map((h) => h.strong)).size === 1, agree: tally.get(base) ?? 0 };
}

const LABEL: Record<string, string> = { year: '년주', month: '월주', day: '일주', hour: '시주' };

/** 한국 날짜 — '오늘'·'올해'·만 나이는 한국 날짜로 센다 (UTC로 세면 한국 0~9시에 하루가 밀린다. report/season.ts와 같은 기준) */
export function koreaDate(ms: number): { year: number; month: number; day: number } {
  const d = new Date(ms + 9 * 3600000);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

export function analyze(input: BirthInput, now: number = Date.now()): SajuAnalysis {
  const p = computePillars(input);
  const warnings = boundaryAnalysis(input, p);
  const ds = p.day.stem;

  const list: [Position, Pillar][] = [
    ['year', p.year],
    ['month', p.month],
    ['day', p.day],
  ];
  if (p.hour) list.push(['hour', p.hour]);

  const stems = list.map(([pos, pl]) => ({ pos, idx: pl.stem }));
  const branches = list.map(([pos, pl]) => ({ pos, idx: pl.branch }));
  const [g1, g2] = gongmang(p.day.index);

  const positions: PositionInfo[] = list.map(([pos, pl]) => ({
    pos,
    label: LABEL[pos],
    pillar: pl,
    stemTenGod: pos === 'day' ? '일간' : tenGodOfStem(ds, pl.stem),
    branchTenGod: tenGodOfBranch(ds, pl.branch),
    hidden: BRANCHES[pl.branch].hidden.map(([s, d]) => ({ stem: s, tenGod: tenGodOfStem(ds, s), days: d })),
    stage: twelveStage(ds, pl.branch),
    selfStage: twelveStage(pl.stem, pl.branch),
    twelveSinsal: twelveSinsal(p.year.branch, pl.branch),
    gongmang: pos !== 'day' && (pl.branch === g1 || pl.branch === g2),
  }));

  const natal: NatalChars = {
    stems,
    branches,
    dayStem: ds,
    monthBranch: p.month.branch,
    daysSinceJie: p.daysSincePrevJie,
  };
  const elements = analyzeElements(natal);
  const strength = analyzeStrength(natal, elements);
  const gyeokguk = analyzeGyeokguk(natal);
  const yongsin = analyzeYongsin(natal, elements, strength);
  const interactions = findInteractions(stems, branches);
  const sinsal = findSinsal({
    stems,
    branches,
    dayStem: ds,
    dayBranch: p.day.branch,
    yearBranch: p.year.branch,
    monthBranch: p.month.branch,
    dayPillarIndex: p.day.index,
  });

  const ctx = { dayStem: ds, roles: yongsin.roles, elementScore: yongsin.elementScore, stems, branches };
  const daeun = computeDaeun(ctx, p.conversion.utcMs, p.year.stem, p.month, input.gender);

  const today = koreaDate(now);
  const nowYear = today.year;
  const currentSajuYear = now >= ipchunMs(nowYear) ? nowYear : nowYear - 1;
  const birthYear = p.solarDate.year;
  // 세운은 3년 전부터 10년 뒤까지. 10년 넘게 뒤에 태어날 날(출산 계획 등)을 넣어도 목록이 비지 않게 태어난 해는 늘 넣는다
  const seunFrom = Math.max(birthYear, nowYear - 3);
  const seun = computeSeun(ctx, daeun, birthYear, seunFrom, Math.max(nowYear + 10, seunFrom));
  const wolun = [...computeWolun(ctx, currentSajuYear), ...computeWolun(ctx, currentSajuYear + 1)];
  const currentDaeun = [...daeun.list].reverse().find((d) => d.startAge <= (now - p.conversion.utcMs) / (365.2422 * 86400000)) ?? null;

  // 만 나이 — 한국 날짜로 센다. 아직 태어나지 않은 날이면 0
  const s = p.solarDate;
  let age = today.year - s.year;
  if (today.month < s.month || (today.month === s.month && today.day < s.day)) age--;
  age = Math.max(0, age);

  return {
    input, pillars: p, warnings, positions, elements, strength, gyeokguk, yongsin, interactions, sinsal,
    daeun, currentDaeun, seun, wolun, age, now, currentSajuYear,
    timeScan: p.hour ? null : scanHours(natal, yongsin.yongsin),
  };
}

export function pillarKo(p: Pillar): string {
  return STEMS[p.stem].ko + BRANCHES[p.branch].ko;
}
export function pillarHanja(p: Pillar): string {
  return STEMS[p.stem].hanja + BRANCHES[p.branch].hanja;
}
export { mainStemOf };
