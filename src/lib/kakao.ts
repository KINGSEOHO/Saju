/**
 * 카카오톡 공유
 * - 카카오 JavaScript 키(빌드 환경변수 VITE_KAKAO_KEY, GitHub 저장소 변수 KAKAO_KEY)가 있으면
 *   카카오 SDK로 카드 모양 메시지를 보낸다. (카카오 개발자 콘솔에 사이트 도메인을 등록해야 한다)
 * - 키가 없거나 SDK를 못 불러오면 휴대폰 공유 창(여기서 카카오톡 선택), 그것도 없으면 링크 복사.
 */
import { TOSS } from '../config/toss.ts';
import { tossCopy, tossShare, tossShareLink } from './toss.ts';
import { tagged } from './source.ts';

const KEY = (import.meta.env.VITE_KAKAO_KEY as string | undefined) ?? '';
const SDK = 'https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js';

interface KakaoSDK {
  isInitialized(): boolean;
  init(key: string): void;
  Share: { sendDefault(o: unknown): void; uploadImage(o: { file: File[] }): Promise<{ infos: { original: { url: string; width: number; height: number } } }> };
}
declare global {
  interface Window {
    Kakao?: KakaoSDK;
  }
}

let loading: Promise<KakaoSDK | null> | null = null;
function loadKakao(): Promise<KakaoSDK | null> {
  if (!KEY) return Promise.resolve(null);
  loading ??= new Promise((resolve) => {
    const done = () => {
      const k = window.Kakao;
      if (!k) return resolve(null);
      if (!k.isInitialized()) k.init(KEY);
      resolve(k);
    };
    if (window.Kakao) return done();
    const s = document.createElement('script');
    s.src = SDK;
    s.crossOrigin = 'anonymous';
    s.onload = done;
    s.onerror = () => {
      loading = null;
      resolve(null);
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** 첫 화면 주소 (공유 링크에는 생년월일을 넣지 않는다) */
export function siteUrl(): string {
  return `${window.location.origin}${window.location.pathname}`;
}

export type ShareResult = 'kakao' | 'sheet' | 'copied' | 'cancelled' | 'failed';

/** image: 이 사람만의 카드 사진 — 카카오에 올려 메시지 사진으로 쓰고, 실패하면 사이트 기본 미리보기 사진 */
export async function shareKakao(o: {
  title: string;
  description: string;
  image?: File;
  campaign?: string;
  /** 메시지 아래 버튼 글자 */ button?: string;
  /** 보낼 주소를 따로 만든다 (궁합 초대 링크) — source: kakao · share_sheet · copy */ link?: (source: string) => string;
}): Promise<ShareResult> {
  // 토스 미니앱에서는 카카오 SDK(우리 사이트 주소로 등록됨)를 쓰지 않고 토스 링크를 휴대폰 공유 창으로 보낸다
  if (TOSS) return tossShare(`${o.title}\n${o.description}`);
  const url = siteUrl();
  const link = o.link ? o.link('kakao') : tagged(url, 'kakao', o.campaign);
  const k = await loadKakao();
  if (k) {
    let img = { imageUrl: `${url}og.png`, imageWidth: 1200, imageHeight: 630 };
    if (o.image) {
      try {
        const up = (await k.Share.uploadImage({ file: [o.image] })).infos.original;
        img = { imageUrl: up.url, imageWidth: up.width, imageHeight: up.height };
      } catch {
        /* 기본 사진으로 */
      }
    }
    try {
      k.Share.sendDefault({
        objectType: 'feed',
        content: { title: o.title, description: o.description, ...img, link: { mobileWebUrl: link, webUrl: link } },
        buttons: [{ title: o.button ?? '나도 명경이한테 사주 보기', link: { mobileWebUrl: link, webUrl: link } }],
      });
      return 'kakao';
    } catch {
      /* 아래 방법으로 */
    }
  }
  return shareLink(`${o.title}\n${o.description}`, o.campaign, o.link);
}

/** 휴대폰 공유 창 → 없으면 링크 복사 */
export async function shareLink(text: string, campaign?: string, link?: (source: string) => string): Promise<ShareResult> {
  if (TOSS) return tossShare(text);
  const url = siteUrl();
  if (navigator.share) {
    try {
      await navigator.share({ title: '명경사주', text, url: link ? link('share_sheet') : tagged(url, 'share_sheet', campaign) });
      return 'sheet';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${link ? link('copy') : tagged(url, 'copy', campaign)}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** 첫 화면 주소를 복사한다 — 토스 미니앱에서는 토스에서 열리는 공유 링크를 복사한다 (우리 사이트로 내보내지 않는다) */
export async function copySiteLink(source: string, campaign?: string, medium?: string): Promise<boolean> {
  if (TOSS) {
    const url = await tossShareLink();
    return url ? tossCopy(url) : false;
  }
  try {
    await navigator.clipboard.writeText(tagged(siteUrl(), source, campaign, medium));
    return true;
  } catch {
    return false;
  }
}
