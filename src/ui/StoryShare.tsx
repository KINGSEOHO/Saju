/**
 * 자랑하기 — 명경사주만의 '한 장'.
 *  - 인스타그램 스토리(1080×1920): 웹툰 한 컷(내 캐릭터 + 명경이) → 한 줄 정체성 → 명경이의 솔직한 한마디
 *    → 원국 네 기둥 → 해시태그 → 적중 결과 → '나도 명경이한테 사주 털리기'
 *  - 카카오톡(1080×1080): 같은 컷과 한 줄 정체성을 담은 정사각 카드를 카카오에 올려 메시지 사진으로 쓴다
 * 인스타그램은 웹에서 스토리 편집 화면을 바로 여는 방법을 막아 두어, 휴대폰 공유 창으로 넘긴다.
 */
import { TOSS } from '../config/toss.ts';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ageGroup } from '../comic/ctx.ts';
import { textWidth, wrapBalanced } from '../comic/text.ts';
import { EL_COLOR, INK, Toon } from '../comic/toon.tsx';
import type { Actor } from '../comic/types.ts';
import { BRANCHES, STEMS, type SajuAnalysis } from '../engine/index.ts';
import { send, sessionId } from '../lib/api.ts';
import { copySiteLink, shareKakao, shareLink, siteUrl } from '../lib/kakao.ts';
import { tagged } from '../lib/source.ts';
import { externalHint, IN_APP_NAME, inApp, openExternal } from '../lib/inapp.ts';
import { downloadBlob, escXml, saveImage, showImage, SVG_FONT, SVG_SERIF, svgStringToPng } from '../lib/svgImage.ts';
import { hitScore } from './Hits.tsx';

export const C = { bg: '#ffffff', soft: '#f3f6f5', line: '#e4e3e0', strong: '#343331', ink: '#1e1d1b', sub: '#6a6966', faint: '#a9a7a5', accent: '#33574d', paper: '#fbf6ea' };

/** 저장 이미지 안에 함초롬바탕을 넣는다(이미지로 그릴 때는 웹 글꼴을 못 쓰므로). 실패하면 기기 명조로. */
let fontCss: Promise<string> | null = null;
export function embeddedFonts(): Promise<string> {
  fontCss ??= (async () => {
    const one = async (file: string, weight: number) => {
      const r = await fetch(`fonts/${file}`);
      if (!r.ok) throw new Error(file);
      const buf = new Uint8Array(await r.arrayBuffer());
      let bin = '';
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      return `@font-face{font-family:'HCRB';font-weight:${weight};src:url(data:font/woff2;base64,${btoa(bin)}) format('woff2')}`;
    };
    try {
      return (await Promise.all([one('HCRBatang.woff2', 400), one('HCRBatang-Bold.woff2', 700)])).join('');
    } catch {
      return '';
    }
  })();
  return fontCss;
}

export interface MbtiLetter {
  user: string;
  /** 사주가 기우는 글자 (뚜렷하지 않으면 null) */
  saju: string | null;
  verdict: 'agree' | 'neutral' | 'differ';
}

export interface StoryData {
  name?: string;
  headline: string;
  subline: string;
  tags: string[];
  /** 겉과 속 */
  outer?: string;
  inner?: string;
  /** 입력한 MBTI와 사주의 글자별 비교 (MBTI를 넣은 경우) */
  mbti?: { type: string; nick: string; letters: MbtiLetter[] } | null;
  /** 사주로만 본 네 글자 (MBTI를 안 넣은 경우에 쓴다) */
  sajuLetters?: (string | null)[];
  /** 일주 (카카오톡 카드의 큰 글자) — 생년월일은 아니다 */
  ilju?: { hanja: string; ko: string };
}

/** MBTI × 사주 한 줄 — 결과에 따라 말투를 바꾼다 */
export function mbtiLine(d: StoryData): string {
  const m = d.mbti;
  if (!m) return '사주로 본 내 MBTI — 너는 몇 글자 맞을까?';
  const agree = m.letters.filter((v) => v.verdict === 'agree');
  const differ = m.letters.filter((v) => v.verdict === 'differ');
  if (differ.length) return `겉은 ${differ.map((v) => v.user).join('')}, 속은 ${differ.map((v) => v.saju).join('')} — 반전 있는 ${m.type}`;
  if (agree.length >= 3) return `MBTI랑 사주가 짰나 봐요 — 4글자 중 ${agree.length}개 일치`;
  if (agree.length) return `사주도 인정한 글자: ${agree.map((v) => v.user).join('·')}`;
  return '사주는 판단 보류 — 어느 글자도 뚜렷하지 않대요';
}

/** 카카오 카드용 짧은 한 줄 */
export function mbtiShort(d: StoryData): string | null {
  const m = d.mbti;
  if (!m) return null;
  const agree = m.letters.filter((v) => v.verdict === 'agree').map((v) => v.user);
  const differ = m.letters.filter((v) => v.verdict === 'differ');
  if (differ.length) return `${m.type} × 사주 · 속은 ${differ.map((v) => v.saju).join('')}인 반전형`;
  return agree.length ? `${m.type} × 사주 · ${agree.join('·')} 일치` : `${m.type} × 사주 · 판단 보류`;
}

/** 화면에 그려 둔 캐릭터 그림(SVG 조각) */
interface Cast {
  me: string;
  mirror: string;
}

export const SERIF = `'HCRB', ${SVG_SERIF}`;

export class Draw {
  o: string[] = [];
  text(x: number, y: number, s: string, size: number, color: string, opt: { w?: number; anchor?: 'middle' | 'end'; serif?: boolean; ls?: number } = {}) {
    this.o.push(
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${opt.w ?? 400}" fill="${color}"${opt.anchor ? ` text-anchor="${opt.anchor}"` : ''}${
        opt.serif ? ` font-family="${escXml(SERIF)}"` : ''
      }${opt.ls ? ` letter-spacing="${opt.ls}"` : ''}>${escXml(s)}</text>`,
    );
  }
  raw(s: string) {
    this.o.push(s);
  }
}

/**
 * 웹툰 한 컷 — 왼쪽에 '나'(놀란 얼굴), 오른쪽에 명경이가 가리키며 한마디.
 * 캐릭터 좌표는 발 가운데가 (0,0)이라 크기를 키워 바닥선에 세운다.
 */
let clipN = 0;
function comicPanel(g: Draw, cast: Cast, x: number, y: number, w: number, h: number, lines: string[]) {
  const k = h / 300;
  const id = `cp${clipN++}`;
  g.raw(`<clipPath id="${id}"><rect x="${x}" y="${y}" width="${w}" height="${h}"/></clipPath>`);
  g.raw(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${C.paper}"/>`);
  g.raw(`<g clip-path="url(#${id})">`);
  // 집중선 (나를 향해)
  const cx = x + w * 0.27;
  const cy = y + h * 0.55;
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * (i + 0.3)) / 16;
    g.raw(`<line x1="${cx + Math.cos(a) * h * 0.42}" y1="${cy + Math.sin(a) * h * 0.42}" x2="${cx + Math.cos(a) * h * 1.2}" y2="${cy + Math.sin(a) * h * 1.2}" stroke="#efe5cc" stroke-width="${7 * k}" stroke-linecap="round"/>`);
  }
  g.raw(`<line x1="${x}" y1="${y + h - 26 * k}" x2="${x + w}" y2="${y + h - 26 * k}" stroke="#e3d7ba" stroke-width="${3 * k}"/>`);
  const sm = k * 1.16;
  g.raw(`<g transform="translate(${cx} ${y + h - 28 * k}) scale(${sm})">${cast.me}</g>`);
  const mx = x + w * 0.77;
  const sMirror = k * 1.35;
  const my = y + h * 0.66;
  g.raw(`<g transform="translate(${mx} ${my + 158 * sMirror}) scale(${-sMirror} ${sMirror})">${cast.mirror}</g>`);
  g.raw('</g>');
  g.raw(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="${INK}" stroke-width="${4 * k}"/>`);
  // 말풍선 (명경이) — 꼬리는 명경이 머리 쪽으로
  const size = Math.round(27 * k);
  const bw = Math.max(...lines.map((l) => textWidth(l, size))) + 56 * k;
  const bh = lines.length * size * 1.28 + 30 * k;
  const bx = Math.min(x + w - bw - 22 * k, mx - bw / 2 + 20 * k);
  const by = y + 18 * k;
  const tail = Math.min(bx + bw - 30 * k, Math.max(bx + 30 * k, mx));
  const r = 16 * k;
  g.raw(
    `<path d="M ${bx + r} ${by} H ${bx + bw - r} Q ${bx + bw} ${by} ${bx + bw} ${by + r} V ${by + bh - r} Q ${bx + bw} ${by + bh} ${bx + bw - r} ${by + bh} H ${tail + 14 * k} L ${tail} ${by + bh + 24 * k} L ${tail - 14 * k} ${by + bh} H ${bx + r} Q ${bx} ${by + bh} ${bx} ${by + bh - r} V ${by + r} Q ${bx} ${by} ${bx + r} ${by} Z" fill="#ffffff" stroke="${INK}" stroke-width="${3.5 * k}" stroke-linejoin="round"/>`,
  );
  lines.forEach((l, i) => g.text(bx + bw / 2, by + 14 * k + size * (i + 1) * 1.2, l, size, INK, { w: 800, anchor: 'middle' }));
  // 효과 글자
  g.text(x + 24 * k, y + 52 * k, '뜨끔!', Math.round(30 * k), '#e0564a', { w: 900 });
}

export const svgOpen = (W: number, H: number, fonts: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${escXml(SVG_FONT)}">${fonts ? `<style>${fonts}</style>` : ''}<rect width="${W}" height="${H}" fill="${C.bg}"/>`;

/** 명경이의 말 — 좋은 말만 하지 않는 거울 */
const BUBBLE = ['좋은 말만', '해 줄 줄 알았지?'];

/** 인스타그램 스토리 한 장 (위 200px·아래 250px쯤은 인스타 화면 글자에 가려지므로 비워 둔다) */
/** 원국 네 기둥을 한 줄로 (공유 사진에서 자리를 아끼려고) */
function pillarStrip(g: Draw, a: SajuAnalysis, x: number, y: number, w: number) {
  const cols = (['hour', 'day', 'month', 'year'] as const).map((k) => ({ k, p: a.positions.find((q) => q.pos === k) ?? null }));
  const LABEL = { hour: '시주', day: '일주 · 나', month: '월주', year: '년주' };
  const cw = w / 4;
  const h = 128;
  g.raw(`<rect x="${x + cw}" y="${y}" width="${cw}" height="${h}" fill="${C.soft}"/>`);
  g.raw(`<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${C.strong}" stroke-width="3"/><line x1="${x}" y1="${y + h}" x2="${x + w}" y2="${y + h}" stroke="${C.strong}" stroke-width="3"/>`);
  for (let i = 1; i < 4; i++) g.raw(`<line x1="${x + cw * i}" y1="${y}" x2="${x + cw * i}" y2="${y + h}" stroke="${C.line}" stroke-width="2"/>`);
  cols.forEach(({ k, p }, i) => {
    const cx = x + cw * i + cw / 2;
    g.text(cx, y + 34, LABEL[k], 22, k === 'day' ? C.accent : C.sub, { w: 700, anchor: 'middle' });
    if (!p) g.text(cx, y + 98, '모름', 28, C.faint, { anchor: 'middle' });
    else g.text(cx, y + 104, STEMS[p.pillar.stem].hanja + BRANCHES[p.pillar.branch].hanja, 56, C.ink, { w: 700, anchor: 'middle', serif: true, ls: 4 });
  });
  return h;
}

export function storySvg(a: SajuAnalysis, d: StoryData, cast: Cast, site: string, hits: { done: number; hit: number } | null, fonts = ''): string {
  // 세부 풀이 카드 풍의 틀(한지 · 카드 · 明鏡 낙관) 안에 웹툰 한 컷(내 캐릭터 + 명경이)과 내 사주 한 줄 · 원국 · MBTI
  const W = 1080;
  const g = new Draw();
  const INK_ = '#24221e';
  const SEAL = '#a8392c';
  g.raw(`<rect width="${W}" height="1920" fill="#efe6d2"/>`);
  g.raw(
    `<defs><filter id="sb" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.2"/></filter><filter id="sw" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.4"/></filter></defs>`,
  );
  // 위: 낙관 + 이름
  const seal = (x: number, y: number, s: number) => {
    g.raw(`<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s * 0.12}" fill="${SEAL}"/>`);
    g.text(x + s / 2, y + s * 0.45, '明', s * 0.36, '#f6efe2', { w: 700, anchor: 'middle', serif: true });
    g.text(x + s / 2, y + s * 0.86, '鏡', s * 0.36, '#f6efe2', { w: 700, anchor: 'middle', serif: true });
  };
  seal(W / 2 - 150, 150, 64);
  g.text(W / 2 - 66, 196, '명경사주', 40, INK_, { w: 700, serif: true });
  // 카드
  const CX = 90;
  const CY = 260;
  const CW = W - CX * 2;
  const CH = 1300;
  g.raw(`<rect x="${CX}" y="${CY}" width="${CW}" height="${CH}" rx="40" fill="#fbf6ea" stroke="#d6c9a8" stroke-width="3"/>`);
  g.raw(`<rect x="${CX + 22}" y="${CY + 22}" width="${CW - 44}" height="${CH - 44}" rx="26" fill="none" stroke="${INK_}" stroke-opacity="0.18" stroke-width="2"/>`);
  comicPanel(g, cast, CX + 60, CY + 60, CW - 120, 340, BUBBLE);
  const inner = CW - 160;
  let y = CY + 470;
  g.text(W / 2, y, d.name ? `명경이가 본 ${d.name}님` : '명경이가 본 나', 30, C.accent, { w: 700, anchor: 'middle' });
  y += 86;
  for (const l of wrapBalanced(d.headline, 62, inner, 2)) {
    g.text(W / 2, y, l, 62, INK_, { w: 700, anchor: 'middle', serif: true });
    y += 82;
  }
  y -= 24;
  g.raw(`<line x1="${W / 2 - 40}" y1="${y}" x2="${W / 2 + 40}" y2="${y}" stroke="${SEAL}" stroke-width="3"/>`);
  y += 62;
  g.text(W / 2, y, '명경이의 솔직한 한마디', 24, '#6b6455', { w: 700, anchor: 'middle' });
  y += 52;
  for (const l of wrapBalanced(d.subline, 32, inner, 2)) {
    g.text(W / 2, y, l, 32, '#3a362f', { w: 700, anchor: 'middle', serif: true });
    y += 48;
  }
  // 원국 네 기둥 → 사주로 본 MBTI 네 글자 → 해시태그
  const py = y + 20;
  pillarStrip(g, a, CX + 80, py, CW - 160);
  y = py + 128 + 52;
  const letters = d.mbti ? d.mbti.type.split('') : (d.sajuLetters ?? []).map((l) => l ?? '?');
  if (letters.length === 4) {
    g.text(W / 2, y, d.mbti ? (mbtiShort(d) ?? '') : '사주로 본 내 MBTI', 26, C.accent, { w: 700, anchor: 'middle' });
    const bw = 96;
    const gap = 18;
    const x0 = W / 2 - (bw * 4 + gap * 3) / 2;
    letters.forEach((l, i) => {
      const same = !d.mbti || d.mbti.letters[i]?.verdict !== 'differ';
      g.raw(`<rect x="${x0 + i * (bw + gap)}" y="${y + 22}" width="${bw}" height="80" rx="16" fill="${same ? C.accent : INK_}"/>`);
      g.text(x0 + i * (bw + gap) + bw / 2, y + 80, l, 46, '#ffffff', { w: 800, anchor: 'middle' });
    });
    y += 152;
  }
  const extra = hits ? `명경이가 평소 내 모습 ${hits.done}개 중 ${hits.hit}개를 맞혔어요` : d.tags.slice(0, 2).join('  ');
  if (extra && y < CY + CH - 24) g.text(W / 2, y, extra, 28, INK_, { w: 700, anchor: 'middle' });
  // 카드 오른쪽 아래 모서리에 낙관
  seal(CX + CW - 108, CY + CH - 108, 52);
  // 아래 (인스타 화면 글자 영역 위)
  g.text(W / 2, 1640, '나도 명경이한테 사주 털리기', 34, INK_, { w: 700, anchor: 'middle' });
  g.text(W / 2, 1688, site, 28, C.accent, { w: 600, anchor: 'middle' });
  return `${svgOpen(W, 1920, fonts)}\n${g.o.join('\n')}\n</svg>`;
}

/**
 * 공유 카드(정사각)의 색 — 인스타그램 홍보물과 같은 결: 짙은 남색 바탕에 금색 큰 글자, 아래는 밝은 종이색에 굵은 검은 제목과 붉은 한 줄.
 * 사이트 화면의 색 규칙(송연록 하나)과는 따로, 밖으로 나가는 카드에만 쓴다.
 */
export const CARD = { night: '#15171f', gold: '#f2c14e', red: '#cc4a33', cream: '#faf8f3', ink: '#15171f', dim: '#c9ccd6', sub: '#6f717a' };

/** 카드 위쪽 남색 칸의 공통 틀 — 왼쪽 위 한 줄, 오른쪽 위 明鏡 낙관, 아래 종이색 칸과 맨 아래 주소 */
export function cardFrame(g: Draw, W: number, split: number, label: string, site: string) {
  const P = 70;
  g.raw(`<rect width="${W}" height="${W}" fill="${CARD.cream}"/><rect width="${W}" height="${split}" fill="${CARD.night}"/>`);
  g.text(P, 104, label, 30, CARD.dim, { w: 500, ls: 2 });
  g.raw(`<rect x="${W - P - 64}" y="56" width="64" height="64" rx="8" fill="${CARD.red}"/>`);
  g.text(W - P - 32, 86, '明', 24, '#ffffff', { w: 700, serif: true, anchor: 'middle' });
  g.text(W - P - 32, 112, '鏡', 24, '#ffffff', { w: 700, serif: true, anchor: 'middle' });
  g.text(P, W - 56, '명경사주', 28, CARD.sub, { w: 700 });
  g.text(W - P, W - 56, site, 28, CARD.sub, { anchor: 'end' });
}

/** 카카오톡 메시지 사진 (정사각) — 위에는 내 일주를 금색 큰 글자로, 아래에는 명경이가 본 한 줄 */
export function squareSvg(d: StoryData, _cast: Cast, site: string, fonts = ''): string {
  const W = 1080;
  const P = 70;
  const split = 620;
  const g = new Draw();
  cardFrame(g, W, split, '명경사주 · 좋은 말만 하지 않는 사주', site);
  g.text(W / 2, 420, d.ilju?.hanja ?? '明鏡', 290, CARD.gold, { w: 700, serif: true, anchor: 'middle' });
  g.text(W / 2, 530, d.ilju ? `${d.ilju.ko}일주` : '맑은 거울처럼 있는 그대로', 40, '#ffffff', { w: 700, anchor: 'middle' });
  let y = split + 92;
  g.text(P, y, d.name ? `명경이가 본 ${d.name}님` : '명경이가 본 나', 32, CARD.red, { w: 800 });
  y += 88;
  for (const l of wrapBalanced(d.headline, 62, W - P * 2, 2)) {
    g.text(P, y, l, 60, CARD.ink, { w: 800 });
    y += 80;
  }
  const short = mbtiShort(d);
  if (short) g.text(P, y - 6, short, 30, CARD.sub, { w: 600 });
  return `${svgOpen(W, W, fonts)}\n${g.o.join('\n')}\n</svg>`;
}

/** 캐릭터 그림은 웹툰과 같은 컴포넌트로 화면 밖에 그려 두고, 이미지를 만들 때 꺼내 쓴다 */
function CastArt({ a, refEl }: { a: SajuAnalysis; refEl: RefObject<SVGSVGElement | null> }) {
  const me: Actor = useMemo(() => {
    const el = STEMS[a.pillars.day.stem].element;
    return { role: 'me', x: 0, face: 'shock', pose: 'stand', front: true, gender: a.input.gender, outfit: EL_COLOR[el], el, age: ageGroup(a.age) };
  }, [a]);
  const mirror: Actor = { role: 'mirror', x: 0, face: 'smug', pose: 'point' };
  return (
    <svg ref={refEl} width="0" height="0" className="absolute" aria-hidden>
      <g data-cast="me">
        <Toon a={me} z={1} />
      </g>
      <g data-cast="mirror">
        <Toon a={mirror} z={1} />
      </g>
    </svg>
  );
}

function readCast(svg: SVGSVGElement | null): Cast {
  const ser = new XMLSerializer();
  const get = (k: string) => {
    const el = svg?.querySelector(`[data-cast="${k}"]`);
    return el ? ser.serializeToString(el) : '';
  };
  return { me: get('me'), mirror: get('mirror') };
}

/** 카드 사진 아래에 찍는 주소 — 토스 미니앱에서는 우리 사이트 주소 대신 토스에서 찾는 이름을 찍는다 (자사 사이트로 이끌 수 없다) */
export const siteLabel = () =>
  TOSS
    ? '토스에서 명경사주 검색'
    : siteUrl()
        .replace(/^https?:\/\//, '')
        .replace(/\/$/, '');

export interface ShareKit {
  /** 스토리 사진(1080×1920) */
  makeStory: () => Promise<Blob>;
  /** 카카오 메시지 사진(1080×1080) */
  makeSquare: () => Promise<File>;
  /** 내용이 바뀌었는지 — 누를 때 다시 계산해 미리 만든 사진을 쓸지 정한다 */
  keyNow: () => string;
  file: string;
  /** 사진을 띄울 때 제목 */
  title: string;
  kakao: { title: string; description: string; campaign?: string; button?: string };
  /** 카카오톡으로 보내기를 맨 위 큰 버튼으로 (궁합 결과 — 상대에게 보내기) */
  kakaoFirst?: string;
}

/** 인스타그램 스토리 · 카카오톡 · 사진 저장 버튼 묶음 */
export function ShareButtons({ kit }: { kit: ShareKit }) {
  const [busy, setBusy] = useState<'' | 'save' | 'insta' | 'kakao'>('');
  const [msg, setMsg] = useState('');
  const app = inApp();
  const track = () => send('events', { sessionId: sessionId(), type: 'share' });
  const { makeStory, makeSquare, keyNow, file, title } = kit;

  // 공유 창은 누른 직후에 열어야 해서(특히 아이폰) 사진을 미리 만들어 둔다. 내용이 바뀌면 누를 때 새로 만든다.
  const ready = useRef<{ key: string; story: Blob; square: File } | null>(null);
  const renderKey = keyNow();
  useEffect(() => {
    let alive = true;
    const t = window.setTimeout(async () => {
      try {
        const key = keyNow();
        const [story, square] = await Promise.all([makeStory(), makeSquare()]);
        if (alive) ready.current = { key, story, square };
      } catch {
        /* 누를 때 다시 만든다 */
      }
    }, 1500);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderKey]);
  const fresh = () => (ready.current && ready.current.key === keyNow() ? ready.current : null);
  const storyPng = async () => fresh()?.story ?? makeStory();
  const squareFile = async () => fresh()?.square ?? makeSquare();
  /** 인스타 스토리의 '링크' 스티커에 바로 붙일 수 있게 주소를 복사해 둔다 */
  const copySite = async () => {
    return copySiteLink('instagram', 'story', 'story');
  };

  const linkTip = (copied: boolean) =>
    copied ? '사이트 주소를 복사해 뒀어요. 스토리의 ‘링크’ 스티커에 붙여 넣으면 친구가 바로 들어올 수 있어요.' : '스토리의 ‘링크’ 스티커로 사이트 주소를 달면 친구가 바로 들어올 수 있어요.';
  const save = async () => {
    setBusy('save');
    setMsg('');
    try {
      const r = await saveImage(await storyPng(), file, title);
      const copied = await copySite();
      if (r === 'downloaded' || r === 'shared') setMsg(`사진을 저장했어요. ${linkTip(copied)}`);
      if (r === 'shown') setMsg(linkTip(copied));
      if (r !== 'cancelled') track();
    } catch {
      setMsg('이미지를 만들지 못했어요.');
    }
    setBusy('');
  };
  const insta = async () => {
    setBusy('insta');
    setMsg('');
    try {
      const blob = await storyPng();
      const f = new File([blob], file, { type: 'image/png' });
      const copied = await copySite();
      if (app) {
        // 앱 안 브라우저는 공유 창을 못 쓰니 사진을 띄워 저장하게 한다
        showImage(blob, title, '저장한 뒤 인스타그램 앱 → 스토리에서 이 사진을 골라 주세요.');
        setMsg(linkTip(copied));
        track();
      } else if (navigator.canShare?.({ files: [f] })) {
        try {
          await navigator.share({ files: [f] });
          track();
          if (copied) setMsg(linkTip(true));
        } catch (e) {
          if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
        }
      } else {
        downloadBlob(blob, file);
        setMsg(`이 기기에서는 바로 넘길 수 없어 사진으로 저장했어요. 인스타그램 앱 → 스토리에서 저장한 사진을 골라 주세요. ${linkTip(copied)}`);
        track();
      }
    } catch {
      setMsg('이미지를 만들지 못했어요.');
    }
    setBusy('');
  };
  const kakao = async () => {
    setBusy('kakao');
    setMsg('');
    let image: File | undefined;
    try {
      image = await squareFile();
    } catch {
      /* 사진 없이 기본 미리보기로 */
    }
    const r = await shareKakao({ ...kit.kakao, image });
    if (r === 'copied') setMsg('공유할 문구와 링크를 복사했어요. 카카오톡 대화방에 붙여 넣어 주세요.');
    if (r === 'failed') setMsg('공유하지 못했어요. 주소창의 링크를 직접 보내 주세요.');
    if (r !== 'cancelled' && r !== 'failed') track();
    setBusy('');
  };

  return (
    <>
      <div className="mt-5 space-y-2">
        {kit.kakaoFirst && (
          <button type="button" className="btn-primary w-full" onClick={kakao} disabled={!!busy} data-share-partner>
            {busy === 'kakao' ? '만드는 중…' : kit.kakaoFirst}
          </button>
        )}
        <button type="button" className={`${kit.kakaoFirst ? 'btn-secondary' : 'btn-primary'} w-full`} onClick={insta} disabled={!!busy}>
          {busy === 'insta' ? '만드는 중…' : '인스타그램 스토리에 올리기'}
        </button>
        <div className={kit.kakaoFirst ? '' : 'grid grid-cols-2 gap-2'}>
          {!kit.kakaoFirst && (
            <button type="button" className="btn-secondary" onClick={kakao} disabled={!!busy}>
              {busy === 'kakao' ? '만드는 중…' : '카카오톡 공유'}
            </button>
          )}
          <button type="button" className={`btn-secondary ${kit.kakaoFirst ? 'w-full' : ''}`} onClick={save} disabled={!!busy}>
            {busy === 'save' ? '만드는 중…' : '사진으로 저장'}
          </button>
        </div>
      </div>
      {app ? (
        <div className="panel mt-4">
          <p className="text-label font-semibold text-ink">{IN_APP_NAME[app]} 안에서 열려 있어요</p>
          <p className="mt-1 text-label text-sub">
            여기서는 사진을 화면에 띄워 드려요. 길게 눌러 저장한 뒤 올려 주세요. 휴대폰 기본 브라우저로 열면 인스타그램으로 바로 넘길 수 있어요. {externalHint(app)}
          </p>
          {app === 'kakao' && (
            <button type="button" className="btn-small mt-3" onClick={() => openExternal()}>
              다른 브라우저로 열기
            </button>
          )}
        </div>
      ) : (
        <p className="mt-3 text-cap text-sub">‘인스타그램 스토리에 올리기’를 누르면 공유 창이 떠요. 거기서 Instagram → 스토리를 고르면 돼요.</p>
      )}
      {msg && <p className="mt-2 text-label font-semibold text-accent">{msg}</p>}
    </>
  );
}

export function ShareSection({ a, d }: { a: SajuAnalysis; d: StoryData }) {
  const castRef = useRef<SVGSVGElement>(null);
  const kit: ShareKit = {
    makeStory: async () => svgStringToPng(storySvg(a, d, readCast(castRef.current), siteLabel(), hitScore(a), await embeddedFonts()), 1080, 1920, 1),
    makeSquare: async () => new File([await svgStringToPng(squareSvg(d, readCast(castRef.current), siteLabel(), await embeddedFonts()), 1080, 1080, 1)], 'myeonggyeong-card.png', { type: 'image/png' }),
    // 퀴즈 답이 바뀌어도 화면은 다시 그려지지 않으므로 누를 때마다 다시 본다
    keyNow: () => JSON.stringify([a.pillars.day.index, a.input, d, hitScore(a)]),
    file: 'myeonggyeong-story.png',
    title: '명경이가 털어 본 내 사주',
    kakao: { title: `명경이가 본 나: ${d.headline}`, description: '좋은 말만 하지 않는 사주 — 너도 명경이한테 털려 볼래?' },
  };
  return (
    <section className="no-print mt-14" aria-labelledby="share-title">
      <CastArt a={a} refEl={castRef} />
      <h2 id="share-title" className="text-center text-title2 text-ink">
        친구에게 자랑하기
      </h2>
      <p className="mt-1 text-center text-label text-sub">명경이가 털어 본 내 사주를 한 장으로 만들어 드려요. 생년월일과 시간은 넣지 않아요.</p>
      <ShareButtons kit={kit} />
      <InviteFriend />
    </section>
  );
}

/** 친구·연인에게 '너도 봐 봐' — 내 결과가 아니라 첫 화면 주소만 보낸다 (내 생일·이름은 넣지 않는다) */
const INVITE = '명경사주에서 내 사주를 봤는데, 좋은 말만 해 주지 않아서 오히려 믿음이 가요 ㅋㅋ 당신 사주도 궁금해요. 같이 봐요!';
function InviteFriend() {
  const [note, setNote] = useState('');
  const invite = async () => {
    if (TOSS) return void (await shareLink(INVITE, 'invite'));
    const url = siteUrl();
    try {
      if (navigator.share) {
        await navigator.share({ title: '명경사주', text: INVITE, url: tagged(url, 'share_sheet', 'invite') });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(`${INVITE}\n${tagged(url, 'copy', 'invite')}`);
      setNote('초대 문구를 복사했어요. 친구나 연인에게 붙여 넣어 보내 보세요.');
    } catch {
      setNote(`이 주소를 보내 주세요: ${url}`);
    }
  };
  return (
    <div className="mt-6 text-center">
      <button type="button" className="btn-secondary w-full" onClick={invite}>
        친구·연인 사주도 봐 주기
      </button>
      <p className="mt-2 text-cap text-sub" aria-live="polite">
        {note || '내 결과 말고 첫 화면 주소만 보내요.'}
      </p>
    </div>
  );
}
