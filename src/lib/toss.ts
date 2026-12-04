/**
 * 토스 안 미니앱(앱인토스) SDK를 부르는 곳 — 토스 빌드(VITE_TOSS=1)에서만 SDK를 불러온다.
 * 웹사이트 빌드에는 SDK가 한 줄도 들어가지 않는다 (아래 조건이 빌드 때 false로 굳어 묶음에서 빠진다).
 *
 * SDK는 꼭 필요한 때만 부른다 (서비스 오픈 정책 2-5: 불필요한 반복 호출 금지) — 공유 링크·사용자 키는 한 번 받아 기억한다.
 */
import { TOSS_APP } from '../config/toss.ts';

type Sdk = typeof import('@apps-in-toss/web-framework');
let loading: Promise<Sdk> | null = null;
export function tossSdk(): Promise<Sdk> {
  if (import.meta.env.VITE_TOSS !== '1') return Promise.reject(new Error('not toss'));
  loading ??= import('@apps-in-toss/web-framework');
  return loading;
}

/** 오류 코드 (SDK는 error.code에 담아 준다) */
export const tossErrorCode = (e: unknown): string => (e && typeof e === 'object' && 'code' in e ? String((e as { code: unknown }).code) : '');

let userKey: Promise<string | null> | null = null;
/** 토스 사용자 구분 키(익명 해시) — 이름·전화번호가 아니라 이 미니앱에서만 쓰는 값. 못 받으면 null */
export function tossUserKey(): Promise<string | null> {
  userKey ??= tossSdk()
    .then((s) => s.User.getAnonymousKey())
    .then((r) => (r && r.type === 'HASH' && r.hash ? r.hash : null))
    .catch(() => null);
  return userKey;
}

let link: Promise<string | null> | null = null;
/** 토스에서 이 미니앱 첫 화면을 여는 공유 링크 (생년월일은 넣지 않는다). 못 만들면 null */
export function tossShareLink(): Promise<string | null> {
  link ??= tossSdk()
    .then((s) => s.Share.createLink({ path: `intoss://${TOSS_APP}` }))
    .then((u) => (typeof u === 'string' && u ? u : null))
    .catch(() => {
      link = null;
      return null;
    });
  return link;
}

/** 휴대폰 공유 창으로 글과 토스 링크를 보낸다 */
export async function tossShare(text: string): Promise<'sheet' | 'failed'> {
  try {
    const s = await tossSdk();
    const url = await tossShareLink();
    await s.Share.sendMessage({ message: url ? `${text}\n${url}` : text });
    return 'sheet';
  } catch {
    return 'failed';
  }
}

/** 사진을 휴대폰에 저장 — 토스 웹뷰에서는 내려받기가 안 돼서 SDK로 저장한다 */
export async function tossSaveImage(blob: Blob, fileName: string): Promise<boolean> {
  try {
    const s = await tossSdk();
    if (!s.File.saveBase64.isSupported()) return false;
    const data = await new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob);
    });
    await s.File.saveBase64({ data, fileName, mimeType: blob.type || 'image/png' });
    return true;
  } catch {
    return false;
  }
}

/** 글 복사 — 토스 웹뷰에서는 브라우저 복사가 막힐 수 있어 SDK로 한다 */
export async function tossCopy(text: string): Promise<boolean> {
  try {
    const s = await tossSdk();
    await s.Clipboard.setText(text);
    return true;
  } catch {
    return false;
  }
}
