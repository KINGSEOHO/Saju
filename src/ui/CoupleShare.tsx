/**
 * 궁합 한 장 — 두 사람이 마주 보고, 명경이가 옆에서 한마디.
 * 점수 아래에는 '점수는 단순한 지표'라는 안내를 늘 함께 싣는다.
 * 재회 결과는 사적인 내용이라 공유 사진을 만들지 않는다.
 */
import { useMemo, useRef, type RefObject } from 'react';
import { ageGroup } from '../comic/ctx.ts';
import { wrapBalanced } from '../comic/text.ts';
import { EL_COLOR, Toon } from '../comic/toon.tsx';
import type { Actor, Face, Fx, Pose } from '../comic/types.ts';
import { STEMS, type SajuAnalysis } from '../engine/index.ts';
import { svgStringToPng } from '../lib/svgImage.ts';
import type { CompatReport } from '../report/compat.ts';
import { CARD, cardFrame, Draw, embeddedFonts, ShareButtons, siteLabel, svgOpen, type ShareKit } from './StoryShare.tsx';

interface CoupleCast {
  me: string;
  you: string;
  mirror: string;
}

/** 점수대별 표정과 명경이의 말 */
export function coupleMood(score: number): { me: Face; you: Face; pose: Pose; fx: Fx[]; bubble: string[]; sfx: string } {
  if (score >= 85) return { me: 'love', you: 'love', pose: 'stand', fx: ['hearts'], bubble: ['이 정도면', '거의 천생연분?'], sfx: '두근!' };
  if (score >= 72) return { me: 'happy', you: 'blush', pose: 'stand', fx: ['sparkle'], bubble: ['어머,', '꽤 잘 맞잖아?'], sfx: '두근!' };
  if (score >= 58) return { me: 'smile', you: 'smile', pose: 'stand', fx: [], bubble: ['맞춰 갈수록', '좋아지는 사이!'], sfx: '흠…' };
  return { me: 'nervous', you: 'nervous', pose: 'stand', fx: ['sweat'], bubble: ['쉽진 않아도', '방법은 있어!'], sfx: '흠…' };
}

export interface CoupleData {
  me?: string;
  you?: string;
  relation: string;
  score: number;
  tier: string;
  headline: string;
  good: string[];
  bad: string[];
  tti: string;
  mbti: string | null;
}

export function coupleData(a: SajuAnalysis, b: SajuAnalysis, r: CompatReport, relation: string): CoupleData {
  const ttiWord = r.tti.tone === 'good' ? '띠로도 잘 맞아요' : r.tti.tone === 'bad' ? '띠로는 부딪혀요' : '띠로는 무난해요';
  return {
    me: a.input.name?.trim() || undefined,
    you: b.input.name?.trim() || undefined,
    relation,
    score: r.score,
    tier: r.tier,
    headline: r.headline,
    // 큰 제목으로 쓴 말은 아래 목록에서 뺀다
    good: r.good
      .map((f) => f.title)
      .filter((t) => t !== r.headline)
      .slice(0, 2),
    bad: r.bad
      .map((f) => f.title)
      .filter((t) => t !== r.headline)
      .slice(0, 1),
    tti: `${r.tti.me} × ${r.tti.you} — ${ttiWord}`,
    mbti: r.mbti ? `${r.mbti.me} × ${r.mbti.you} — 같은 글자 ${r.mbti.axes.filter((x) => x.same).length}개` : null,
  };
}

const NOTE_SHORT = '점수는 단순한 지표예요. 관계는 두 사람이 만들어 가요.';

function namesLine(d: CoupleData) {
  return d.me && d.you ? `${d.me} × ${d.you}` : '명경이가 본 두 사람';
}

export function coupleStorySvg(d: CoupleData, _cast: CoupleCast, site: string, fonts = ''): string {
  const W = 1080;
  const P = 80;
  const inner = W - P * 2;
  const LIMIT = 1556;
  const split = 820;
  const g = new Draw();
  cardFrame(g, W, split, `명경사주 · ${d.relation} 궁합`, site, 1920, 130);
  const num = String(d.score);
  // 명조 숫자 폭은 글자 크기의 0.55배쯤 — 숫자와 '점'을 함께 가운데에 둔다
  const nw = num.length * 330 * 0.56;
  const x0 = (W - nw - 92) / 2;
  g.text(x0, 590, num, 330, CARD.gold, { w: 700, serif: true });
  g.text(x0 + nw + 14, 590, '점', 72, '#ffffff', { w: 700 });
  g.text(W / 2, 690, namesLine(d), 44, '#ffffff', { w: 700, anchor: 'middle' });
  g.text(W / 2, 760, d.tier, 36, CARD.gold, { w: 800, anchor: 'middle' });
  let y = split + 96;
  g.text(P, y, '명경이가 본 두 사람', 30, CARD.red, { w: 800 });
  y += 88;
  for (const l of wrapBalanced(d.headline, 50, inner, 2)) {
    g.text(P, y, l, 50, CARD.ink, { w: 700, serif: true });
    y += 66;
  }
  y += 22;
  // 남는 자리에만: 잘 맞는 점 → 부딪히는 점 → 띠 → MBTI
  const rows: { h: number; draw: (yy: number) => void }[] = [];
  const point = (label: string, items: string[], color: string) => ({
    h: 46 * items.length + 8,
    draw: (yy: number) => {
      items.forEach((t, i) => {
        g.text(P, yy + i * 46, label, 22, color, { w: 800 });
        g.text(P + 130, yy + i * 46, t, 28, CARD.ink, { w: 600 });
      });
    },
  });
  if (d.good.length) rows.push(point('잘 맞는 점', d.good, CARD.ink));
  if (d.bad.length) rows.push(point('부딪히는 점', d.bad, CARD.red));
  rows.push({ h: 46, draw: (yy) => g.text(P, yy, d.tti, 26, CARD.sub, { w: 600 }) });
  if (d.mbti) rows.push({ h: 46, draw: (yy) => g.text(P, yy, d.mbti!, 26, CARD.sub, { w: 600 }) });
  const noteH = 76;
  for (const row of rows) {
    if (y + row.h + noteH > LIMIT) continue;
    row.draw(y);
    y += row.h;
  }
  // 점수 안내 — 늘 싣는다
  y = Math.min(y + 12, LIMIT - noteH + 20);
  g.text(P, y + 8, NOTE_SHORT, 24, CARD.sub, { w: 600 });
  // 아래 (인스타 화면 글자 영역 위)
  g.raw(`<line x1="${P}" y1="1596" x2="${W - P}" y2="1596" stroke="#e2dfd6" stroke-width="2"/>`);
  g.text(P, 1652, '우리 궁합도 명경이한테 물어보기', 34, CARD.ink, { w: 700, serif: true });
  g.text(P, 1698, site, 28, CARD.red, { w: 700 });
  return `${svgOpen(W, 1920, fonts)}\n${g.o.join('\n')}\n</svg>`;
}

/** 카카오톡 메시지 사진 (정사각) — 위에는 점수를 금색 큰 숫자로, 아래에는 두 사람 사이를 한 줄로 */
export function coupleSquareSvg(d: CoupleData, _cast: CoupleCast, site: string, fonts = ''): string {
  const W = 1080;
  const P = 70;
  const split = 640;
  const g = new Draw();
  cardFrame(g, W, split, `명경사주 · ${d.relation} 궁합`, site);
  const num = String(d.score);
  // 명조 숫자 폭은 글자 크기의 0.55배쯤 — 숫자와 '점'을 함께 가운데에 둔다
  const nw = num.length * 280 * 0.56;
  const x0 = (W - nw - 80) / 2;
  g.text(x0, 410, num, 280, CARD.gold, { w: 700, serif: true });
  g.text(x0 + nw + 12, 410, '점', 64, '#ffffff', { w: 700 });
  g.text(W / 2, 500, namesLine(d), 40, '#ffffff', { w: 700, anchor: 'middle' });
  g.text(W / 2, 568, d.tier, 34, CARD.gold, { w: 800, anchor: 'middle' });
  let y = split + 88;
  g.text(P, y, '명경이가 본 두 사람', 32, CARD.red, { w: 800 });
  y += 84;
  for (const l of wrapBalanced(d.headline, 54, W - P * 2, 2)) {
    g.text(P, y, l, 54, CARD.ink, { w: 700, serif: true });
    y += 72;
  }
  g.text(P, y, NOTE_SHORT, 26, CARD.sub, { w: 600 });
  return `${svgOpen(W, W, fonts)}\n${g.o.join('\n')}\n</svg>`;
}

/** 두 사람과 명경이를 화면 밖에 그려 두고, 사진을 만들 때 꺼내 쓴다 */
function CoupleArt({ a, b, score, refEl }: { a: SajuAnalysis; b: SajuAnalysis; score: number; refEl: RefObject<SVGSVGElement | null> }) {
  const actors = useMemo(() => {
    const mood = coupleMood(score);
    const e1 = STEMS[a.pillars.day.stem].element;
    const e2 = STEMS[b.pillars.day.stem].element;
    const me: Actor = { role: 'me', x: 0, face: mood.me, pose: mood.pose, gender: a.input.gender, outfit: EL_COLOR[e1], el: e1, age: ageGroup(a.age), fx: mood.fx };
    const you: Actor = { role: 'partner', x: 0, face: mood.you, pose: mood.pose, gender: b.input.gender, outfit: EL_COLOR[e2], el: e2, age: ageGroup(b.age) };
    const mirror: Actor = { role: 'mirror', x: 0, face: 'smug', pose: 'point' };
    return { me, you, mirror };
  }, [a, b, score]);
  return (
    <svg ref={refEl} width="0" height="0" className="absolute" aria-hidden>
      <g data-cast="me">
        <Toon a={actors.me} z={1} />
      </g>
      <g data-cast="you">
        <Toon a={actors.you} z={1} />
      </g>
      <g data-cast="mirror">
        <Toon a={actors.mirror} z={1} />
      </g>
    </svg>
  );
}

function readCast(svg: SVGSVGElement | null): CoupleCast {
  const ser = new XMLSerializer();
  const get = (k: string) => {
    const el = svg?.querySelector(`[data-cast="${k}"]`);
    return el ? ser.serializeToString(el) : '';
  };
  return { me: get('me'), you: get('you'), mirror: get('mirror') };
}

export function CoupleShare({ a, b, r, relation }: { a: SajuAnalysis; b: SajuAnalysis; r: CompatReport; relation: string }) {
  const castRef = useRef<SVGSVGElement>(null);
  const d = useMemo(() => coupleData(a, b, r, relation), [a, b, r, relation]);
  const kit: ShareKit = {
    makeStory: async () => svgStringToPng(coupleStorySvg(d, readCast(castRef.current), siteLabel(), await embeddedFonts()), 1080, 1920, 1),
    makeSquare: async () =>
      new File([await svgStringToPng(coupleSquareSvg(d, readCast(castRef.current), siteLabel(), await embeddedFonts()), 1080, 1080, 1)], 'myeonggyeong-match.png', {
        type: 'image/png',
      }),
    keyNow: () => JSON.stringify(d),
    file: 'myeonggyeong-match.png',
    title: '명경이가 본 우리 궁합',
    kakao: {
      title: `${d.me && d.you ? `${d.me} × ${d.you} ` : '우리 '}궁합 ${d.score}점 · ${d.tier}`,
      description: '점수는 참고만! 두 사람 궁합, 명경이가 솔직하게 봐 드려요',
      campaign: 'match',
      button: '우리 궁합 나도 보기',
    },
    kind: 'couple',
    kakaoFirst: '상대에게 결과 보내기',
  };
  return (
    <section className="no-print mt-14" aria-labelledby="couple-share">
      <CoupleArt a={a} b={b} score={r.score} refEl={castRef} />
      <h4 id="couple-share" className="text-title2 text-ink">
        상대에게도 보여 주세요
      </h4>
      <p className="mt-1 text-label text-sub">두 사람의 궁합을 한 장으로 만들어 카카오톡으로 보내 드려요. 생년월일은 넣지 않아요.</p>
      <ShareButtons kit={kit} />
    </section>
  );
}
