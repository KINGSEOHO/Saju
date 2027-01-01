/**
 * 횟수 제한 — 같은 곳(IP)에서 10분 동안 부를 수 있는 횟수를 주소마다 정한다. 규칙만 여기 두고, 세는 곳(표)은 바꿔 끼운다.
 *
 *  - 구매 코드 만들기·주문 만들기는 누구나 부를 수 있어 표에 줄이 쌓이고, 무료 코드·구매 코드는 마구 넣어 볼 수 있어서 건다.
 *  - IP는 저장하지 않는다. 함수 비밀값·구간과 함께 섞은 암호값(SHA-256 앞 32자)만 남겨서, 표를 봐도 IP를 알 수 없고 구간이 바뀌면 같은 IP도 다른 값이 된다.
 *  - 세는 곳이 고장 나면(표가 아직 없음 · DB 오류) 막지 않고 보낸다 — 횟수 제한 때문에 결제가 막히면 안 된다.
 *  - 한국 통신사는 여러 사람이 같은 IP로 나오는 일이 많아(휴대폰 망) 정상 손님이 걸리지 않게 넉넉히 잡았다.
 */
export interface RateStore {
  /** 이 열쇠·이 구간의 횟수를 하나 올리고 올린 뒤의 값을 돌려준다 (동시에 불러도 빠지지 않게) */
  hit(key: string, win: number): Promise<number>;
}

/** 구간 길이 — 10분 */
export const RATE_WINDOW = 600_000;

/** 주소 → [묶음 이름, 구간마다 허락하는 횟수]. 여기 없는 주소는 세지 않는다 */
export const RATE_LIMITS: Record<string, [bucket: string, max: number]> = {
  // 줄이 새로 생기는 곳
  account: ['account', 40],
  prepare: ['prepare', 30],
  // 코드를 넣어 보는 곳 — 가장 빡빡하게
  coupon: ['coupon', 10],
  redeem: ['redeem', 10],
  gift: ['gift', 10],
  login: ['login', 20],
  // 결제 확인 — 화면이 몇 초마다 다시 묻는다
  confirm: ['confirm', 90],
  // 읽기만 하는 곳
  purchases: ['read', 600],
  event: ['read', 600],
  me: ['session', 90],
  profile: ['session', 90],
  leave: ['session', 90],
  // 포트원이 보내는 웹훅 (결제가 몰려도 걸리지 않게 넉넉히 — 걸리면 포트원이 다시 보낸다)
  webhook: ['webhook', 600],
};

/** 'x-forwarded-for'의 첫 주소 (없거나 주소 모양이 아니면 null) */
export function clientIp(xff: string | null | undefined): string | null {
  const first = (xff ?? '').split(',')[0].trim().toLowerCase();
  return /^[0-9a-f:.]{3,45}$/.test(first) ? first : null;
}

export async function rateKey(salt: string, bucket: string, ip: string, win: number): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`rate|${salt}|${bucket}|${win}|${ip}`));
  return [...new Uint8Array(d)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * 이 요청을 받아도 되는지.
 *  - 'ok': 세었고 한도 안 · 'limited': 한도를 넘었다(429로 답한다)
 *  - 'open': 세지 못했다(IP를 모름 · 세는 곳 고장 · 한도가 없는 주소) — 막지 않고 보낸다
 */
export async function rateCheck(rs: RateStore, salt: string, route: string, ip: string | null, now: number): Promise<'ok' | 'limited' | 'open'> {
  const rule = Object.hasOwn(RATE_LIMITS, route) ? RATE_LIMITS[route] : null;
  if (!rule || !ip || !salt) return 'open';
  const win = Math.floor(now / RATE_WINDOW);
  try {
    const n = await rs.hit(await rateKey(salt, rule[0], ip, win), win);
    if (!Number.isFinite(n) || n <= 0) return 'open';
    return n > rule[1] ? 'limited' : 'ok';
  } catch {
    return 'open';
  }
}
