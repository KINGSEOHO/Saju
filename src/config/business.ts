/**
 * 사업자 정보 — 사이트 아래(푸터)와 약관·개인정보처리방침에 나온다 (전자상거래법상 표시 의무).
 *
 * 대표자 이름·주소·번호는 이 저장소에 적지 않는다. 빌드할 때 GitHub 저장소 변수(Settings → Secrets and variables →
 * Actions → Variables)에서 들어온다: BIZ_NAME, BIZ_OWNER, BIZ_REG_NO, BIZ_MAIL_ORDER_NO, BIZ_ADDRESS, BIZ_PHONE, BIZ_EMAIL, BIZ_HOURS.
 * 값이 비어 있으면 그 줄은 '등록 준비 중'으로 나온다.
 */
const env = (k: string) => ((import.meta.env as Record<string, string | undefined>)[k] ?? '').trim();

export const BUSINESS = {
  /** 상호 — 사업자등록증에 적힌 그대로 (서비스 이름과 다를 수 있다) */
  name: env('VITE_BIZ_NAME') || '명경사주',
  /** 서비스 이름 */
  service: '명경사주',
  /** 대표자 (개인정보 보호책임자를 따로 두지 않으면 대표자가 맡는다) */
  owner: env('VITE_BIZ_OWNER'),
  /** 사업자등록번호 000-00-00000 */
  regNo: env('VITE_BIZ_REG_NO'),
  /** 통신판매업 신고번호 제0000-지역-0000호 */
  mailOrderNo: env('VITE_BIZ_MAIL_ORDER_NO'),
  address: env('VITE_BIZ_ADDRESS'),
  phone: env('VITE_BIZ_PHONE'),
  email: env('VITE_BIZ_EMAIL'),
  /** 고객센터 운영 시간 */
  hours: env('VITE_BIZ_HOURS') || '평일 10:00–18:00 (주말·공휴일 쉼)',
  site: 'https://mgsaju.io.kr',
};

/** 약관을 고치면 새 시행일을 위에 더하고, 예전 것은 아래에 그대로 남긴다 (예전 판을 볼 수 있어야 한다) */
export const POLICY_VERSIONS: { date: string; note: string; /** 개인정보처리방침만 바뀐 판 — 약관·환불·요금 안내의 시행일에는 쓰지 않는다 */ only?: 'privacy' }[] = [
  { date: '2027년 1월 2일', note: '행사용 할인 코드를 전체 묶음에만 쓸 수 있게 바꿈 (하나씩 사는 상품과 궁합·재회는 정가, 기한은 그대로 2027년 1월 31일까지)' },
  // 앞날의 시행일은 맨 위에 둔다 — 화면의 '시행일'은 오늘까지 시행된 판 가운데 가장 늦은 날짜를 고른다 (effectiveDate)
  { date: '2026년 12월 23일', note: '리포트를 하나라도 산 분께 날마다 바뀌는 ‘오늘의 운세’를 함께 엶. 산 리포트의 한 줄 답과 구매 코드를 내 카카오톡으로 보내 두는 버튼을 더함' },
  {
    date: '2026년 12월 23일',
    only: 'privacy',
    note: '결제 단계 기록에 고른 결제수단 종류와 결제가 안 됐을 때의 오류 번호를 함께 남김 — 결제가 어디서 막히는지 찾아 고치려고. 휴대폰에서 결제할 때는 구매자 정보를 이름만 받음(12월 15일 판부터 적용)',
  },
  {
    date: '2026년 12월 20일',
    only: 'privacy',
    note: '이용 단계 기록에 태어난 해(양력 연도 네 자리)를 함께 남김 — 어느 나이대가 어디서 그만두는지 보려고. 월·일·시각·이름은 남기지 않음',
  },
  {
    date: '2026년 12월 19일',
    only: 'privacy',
    note: '‘친구·연인한테 궁합 물어보기’를 더함 — 이용자가 직접 누르면 본인의 성별·생년월일·태어난 시각·태어난 곳이 초대 링크에 담겨 받는 사람에게 전해짐(이름은 넣지 않음). 이용 단계 기록에 공유한 길과 초대 링크로 연 방문을 더함',
  },
  {
    date: '2026년 12월 16일',
    only: 'privacy',
    note: '카카오 로그인(선택)을 더함 — 카카오 회원 번호를 알아볼 수 없게 바꿔 구매 코드와 이어 두고, 따로 동의한 경우에만 내 사주 정보를 암호화해 저장함. 이용 단계 기록에 로그인 단계를 더함',
  },
  {
    date: '2026년 12월 15일',
    note: '요금 안내의 무료 범위 설명을 바로잡음 — 결제를 연 뒤로 고민 리포트는 한 줄 답과 이유도 상세 리포트에 담겨 있음 (어떤 답이 들어 있는지만 미리 보여 드림)',
  },
  {
    date: '2026년 12월 15일',
    only: 'privacy',
    note: '사주 구분값을 생일을 알아낼 수 없는 짧은 값(256개 가운데 하나)으로 바꾸고, 궁합·재회의 상대 구분값·카카오톡 공유에 담기는 이름·접속 기록을 받는 업체를 바르게 적음. 결과 보기 기록에 성별이 함께 남는다는 것을 적음',
  },
  { date: '2026년 12월 9일', note: '행사용 할인 코드(모든 상품 반값, 구매 코드 하나에 결제 한 건, 2027년 1월 31일까지)를 더함' },
  { date: '2026년 12월 5일', only: 'privacy', note: '결과 화면의 이용 기록에 연령대(10살 단위), 맞혀 보기에 고른 답, 뒤집거나 연 카드 이름, 연 웹툰 회차를 함께 남김' },
  { date: '2026년 12월 5일', note: '‘카드 전부 열기’(2,900원) 상품을 더하고, 세부 풀이 카드의 무료 범위를 앞부분까지로 줄임 (리포트를 하나라도 산 사람에게는 모두 열림)' },
  { date: '2026년 11월 30일', only: 'privacy', note: '광고 성과를 재려고 메타(페이스북·인스타그램)에 방문·결과 보기·결제 단계와 금액을 보냄 (메타 픽셀)' },
  { date: '2026년 12월 9일', only: 'privacy', note: '정확도 평가·후기에 사주 유형 4가지(신강약·용신·판정의 확실성·태어난 시간을 아는지)를 다시 함께 받음 — 풀이가 어긋나는 유형을 찾아 고치려고' },
  { date: '2026년 11월 30일', only: 'privacy', note: '후기·의견에 함께 받던 사주 요약(일간·일주·신강약·격국·용신 등)을 받지 않고 성별·연령대·MBTI·직업 분야만 받음' },
  { date: '2026년 12월 1일', only: 'privacy', note: '사이트에 들어온 경로(주소 꼬리표·앱 안 브라우저 종류·넘어온 사이트의 도메인)를 이용 단계와 함께 남김' },
  { date: '2026년 11월 19일', note: '결제를 열며 맡기는 업체(코리아포트원·KG이니시스·Supabase)를 표에 더함' },
  { date: '2026년 11월 8일', note: '결제할 때 결제대행사가 필수로 받는 이름·휴대폰 번호·이메일을 미리 적음' },
  { date: '2026년 11월 5일', note: '결제를 열 때 처리할 항목(사주 구분값·결제 번호)과 맡길 업체를 미리 적음' },
  { date: '2026년 11월 4일', note: '전체 묶음 가격을 19,900원으로 바꿈 (결제를 열기 전)' },
  { date: '2026년 10월 26일', note: '요금 안내 페이지와 리포트 이용 기간(결제일부터 1년)을 더함' },
  { date: '2026년 10월 15일', note: '처음 만듦' },
];
const dayOf = (date: string) => {
  const m = date.match(/(\d+)년 (\d+)월 (\d+)일/);
  // 한국 시각 0시
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - 9 * 3600_000 : 0;
};
/** 오늘까지 시행된 판 가운데 가장 늦은 시행일 (앞날의 판은 예고로만 보인다) */
/** 바뀐 내역 — 화면에는 최근 것부터 */
export const POLICY_HISTORY = [...POLICY_VERSIONS].sort((a, b) => dayOf(b.date) - dayOf(a.date));

export function effectiveDate(privacy: boolean, now = Date.now()): string {
  const live = POLICY_VERSIONS.filter((v) => (privacy || !v.only) && dayOf(v.date) <= now).sort((a, b) => dayOf(b.date) - dayOf(a.date));
  return (live[0] ?? POLICY_VERSIONS[POLICY_VERSIONS.length - 1]).date;
}
/** 개인정보처리방침의 시행일 */
export const PRIVACY_DATE = effectiveDate(true);
/** 약관·환불 안내·요금 안내의 시행일 — 개인정보처리방침만 바뀐 판은 건너뛴다 */
export const POLICY_DATE = effectiveDate(false);
