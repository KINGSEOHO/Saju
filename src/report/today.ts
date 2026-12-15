/**
 * 오늘의 운세 — 오늘의 일진(그날의 두 글자)이 내 일간에게 어떤 기운인지로 하루의 방향을 읽는다.
 *  - 오늘 천간이 내 일간에게 맡는 자리(비겁·식상·재성·관성·인성) → 오늘의 주제
 *  - 그 기운이 내게 필요한 기운 쪽인지 부담되는 기운 쪽인지(용신 점수) → 밀어도 되는 날 / 아끼는 날
 *  - 오늘 지지와 내 일지의 충·합 → 한 줄 덧붙임
 *  - 행운의 숫자·색은 내게 필요한 기운(용신)의 숫자와 색에서 고른다 (날마다 음양에 따라 하나)
 * 하루치 참고 말이라 길게 쓰지 않는다. 리포트를 하나라도 산 사람에게 날마다 보여 준다.
 */
import { BRANCHES, ELEMENT_HANJA, STEMS, koreaDate, pillarHanja, type Element, type SajuAnalysis, type TenGodGroup } from '../engine/index.ts';
import { isChung, isYukhap } from '../engine/interactions.ts';
import { dayPillarOfDate } from '../engine/pillars.ts';
import { groupOfElement } from '../engine/tenGods.ts';
import { luckyKit } from './gaeun.ts';
import { EL_WORD } from './plain.ts';

export interface TodayReading {
  /** 12월 15일 */
  date: string;
  /** 오늘의 일진 한자 (예: 丙午) */
  pillar: string;
  group: TenGodGroup;
  /** 밀어도 되는 날인지 */
  good: boolean;
  headline: string;
  doIt: string;
  avoid: string;
  /** 내 일지와 오늘 지지의 충·합 (없으면 빈 값) */
  extra: string;
  number: string;
  color: string;
  swatch: string[];
  basis: string;
}

const THEME: Record<TenGodGroup, string> = { 비겁: '내 힘이 실리는', 식상: '표현이 열리는', 재성: '돈과 결과가 걸린', 관성: '책임이 따르는', 인성: '배우고 채우는' };

const TEXT: Record<TenGodGroup, { good: [string, string, string]; care: [string, string, string] }> = {
  비겁: {
    good: ['내 뜻대로 밀어도 되는 날이에요', '미뤄 둔 결정을 오늘 내려 보세요. 혼자 정해도 흔들리지 않는 날이에요.', '내 방식만 고집하면 가까운 사람과 부딪쳐요. 한 번은 물어보고 정하세요.'],
    care: ['고집과 경쟁심이 올라오는 날이에요', '몸을 쓰는 일로 힘을 빼 주세요. 운동이나 정리가 잘 맞아요.', '돈을 빌려주거나 함께 내는 약속은 오늘 정하지 마세요.'],
  },
  식상: {
    good: ['말과 표현이 잘 풀리는 날이에요', '하고 싶던 말, 내고 싶던 글이나 작업물을 오늘 꺼내 보세요.', '말이 길어지면 실수가 섞여요. 중요한 말은 짧게 하세요.'],
    care: ['말이 앞서 나가기 쉬운 날이에요', '떠오른 생각은 메모로만 남기고 내일 다시 보세요.', '윗사람이나 규칙에 대한 불만은 오늘 입 밖에 내지 마세요.'],
  },
  재성: {
    good: ['돈과 결과가 눈에 들어오는 날이에요', '값을 비교하거나 계약·정산을 마무리하기 좋아요.', '잘 풀린다고 판을 키우지는 마세요. 정해 둔 만큼만 하세요.'],
    care: ['지갑이 쉽게 열리는 날이에요', '사고 싶은 것은 장바구니에만 담고 하루 묵혀 두세요.', '큰돈이 오가는 결정과 즉흥 약속은 미루세요.'],
  },
  관성: {
    good: ['맡은 일로 인정받기 좋은 날이에요', '보고·면접처럼 공식적인 자리를 오늘로 잡아도 좋아요.', '약속 시간과 규칙을 어기면 평소보다 크게 돌아와요.'],
    care: ['책임과 눈치가 무겁게 느껴지는 날이에요', '해야 할 일을 세 가지만 적고 그것만 끝내세요.', '무리한 부탁을 다 받아 주지 마세요. 오늘은 거절해도 돼요.'],
  },
  인성: {
    good: ['배우고 정리하기 좋은 날이에요', '공부·서류·계획 세우기에 시간을 쓰면 오래 남아요.', '생각만 하다 하루가 가지 않게 하나는 실행하세요.'],
    care: ['생각이 많아져 몸이 굼떠지는 날이에요', '고민은 20분만 하고, 바로 할 수 있는 작은 일부터 하세요.', '남의 말에 기대어 결정을 미루지 마세요.'],
  },
};

const elName = (e: Element) => `${EL_WORD[e]}(${ELEMENT_HANJA[e]})`;

export function readToday(a: SajuAnalysis, now: number = Date.now()): TodayReading {
  const d = koreaDate(now);
  const p = dayPillarOfDate(d.year, d.month, d.day);
  const me = a.pillars.day;
  const el = STEMS[p.stem].element;
  const group = groupOfElement(STEMS[me.stem].element, el);
  const good = a.yongsin.elementScore[el] >= 0;
  const [headline, doIt, avoid] = TEXT[group][good ? 'good' : 'care'];
  const extra = isChung(me.branch, p.branch)
    ? `오늘의 글자 ${BRANCHES[p.branch].hanja}가 내 태어난 날의 글자 ${BRANCHES[me.branch].hanja}와 부딪쳐요(충). 이동이나 약속 변경이 생기기 쉬우니 시간을 넉넉히 잡으세요.`
    : isYukhap(me.branch, p.branch)
      ? `오늘의 글자 ${BRANCHES[p.branch].hanja}가 내 태어난 날의 글자 ${BRANCHES[me.branch].hanja}와 짝을 이뤄요(합). 사람을 만나는 일이 순하게 풀려요.`
      : '';
  const need = a.yongsin.yongsin;
  const kit = luckyKit(need);
  // 필요한 기운의 숫자 둘 가운데 오늘 천간의 음양에 맞는 쪽 — 양의 날은 앞, 음의 날은 뒤
  const nums = kit.number.split('·').map((s) => s.trim());
  const number = nums[p.stem % 2 === 0 ? 0 : 1] ?? nums[0];
  return {
    date: `${d.month}월 ${d.day}일`,
    pillar: pillarHanja(p),
    group,
    good,
    headline,
    doIt,
    avoid,
    extra,
    number,
    color: kit.color,
    swatch: kit.swatch,
    basis: `오늘은 ${pillarHanja(p)}일이에요. 오늘의 ${elName(el)} 기운은 내 일간 ${STEMS[me.stem].hanja}에게 ${THEME[group]} 기운이고, ${good ? '내게 필요한 쪽' : '내게 부담이 되는 쪽'}이에요. 숫자와 색은 내게 가장 필요한 기운인 ${elName(need)}에서 골랐어요.`,
  };
}
