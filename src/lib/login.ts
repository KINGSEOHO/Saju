/**
 * 카카오 로그인 (화면 쪽) — 구매 코드를 외우지 않아도 되게 카카오 계정에 이어 둔다. 서버 규칙은 server/pay/login.ts.
 *
 *  - 로그인은 선택이다. 무료 풀이도 결제도 로그인 없이 그대로 된다.
 *  - 카카오에서는 회원 번호만 받는다 (닉네임·이메일·생일은 받지 않는다).
 *  - '내 사주 저장'은 손님이 따로 동의하고 눌렀을 때만 결과 주소(#/r?…)를 서버에 맡긴다.
 *  - 저장소 변수 KAKAO_REST_KEY가 없으면 실제 사이트에는 로그인 버튼이 나오지 않는다. 시안(결제 서버 없음)에서는 이 기기 안에서 흉내만 낸다.
 */
import { useEffect, useState } from 'react';
import { PAY_API, PAY_LIVE } from '../config/backend.ts';
import { PAYWALL_DEMO } from '../config/plans.ts';
import { TOSS } from '../config/toss.ts';
import { track } from './funnel.ts';
import { STORAGE } from './storageKeys.ts';

const KAKAO_REST_KEY = (import.meta.env.VITE_KAKAO_REST_KEY as string | undefined) ?? '';
/** 실제 카카오 로그인 */
export const LOGIN_LIVE = PAY_LIVE && !!KAKAO_REST_KEY;
/** 시안 — 서버 없이 이 기기 안에서 흉내 */
export const LOGIN_DEMO = !TOSS && PAYWALL_DEMO && !LOGIN_LIVE;
export const LOGIN_ON = LOGIN_LIVE || LOGIN_DEMO;

export interface Login {
  token: string;
  exp: number;
  /** 저장한 내 사주 (결과 주소) */
  saved?: string | null;
  /** '내 정보 기억하기'에 동의하고 로그인함 — 사주를 열 때 내 사주인지 묻고, '네'라고 하면 저장한다 (저장하면 꺼진다) */
  remember?: boolean;
}

/** 로그인한 뒤 한 번 보여 주는 안내 */
export interface LoginNote {
  title: string;
  text?: string;
  /** 이 창에서 바로 다시 로그인할 버튼을 함께 보여 준다 */
  retry?: boolean;
}

const NOTE = 'mg-login-note';
let pendingNote: LoginNote | null = null;
/** 안내 창이 아직 그려지기 전에 로그인이 끝난 경우를 위해 잠깐 들고 있는다 */
export function takeNote(): LoginNote | null {
  const n = pendingNote;
  pendingNote = null;
  return n;
}
export const onNote = (f: (n: LoginNote) => void) => {
  const h = (e: Event) => {
    pendingNote = null;
    f((e as CustomEvent<LoginNote>).detail);
  };
  window.addEventListener(NOTE, h);
  return () => window.removeEventListener(NOTE, h);
};
function note(n: LoginNote) {
  pendingNote = n;
  window.dispatchEvent(new CustomEvent(NOTE, { detail: n }));
}

const read = <T>(k: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null;
  } catch {
    return null;
  }
};
const write = (k: string, v: unknown) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* 저장이 막힌 브라우저 — 이번 화면에서만 */
  }
};
const changed = () => window.dispatchEvent(new Event('mg-account'));

export function getLogin(now = Date.now()): Login | null {
  if (!LOGIN_ON) return null;
  const v = read<Login>(STORAGE.login);
  return v && typeof v.token === 'string' && typeof v.exp === 'number' && v.exp > now ? v : null;
}

/** 로그인 상태 — 로그인·로그아웃·저장하면 다시 그린다 */
export function useLogin(): Login | null {
  const [v, set] = useState<Login | null>(() => getLogin());
  useEffect(() => {
    const on = () => set(getLogin());
    window.addEventListener('mg-account', on);
    window.addEventListener('storage', on);
    return () => {
      window.removeEventListener('mg-account', on);
      window.removeEventListener('storage', on);
    };
  }, []);
  return v;
}

type Json = Record<string, unknown>;
async function call(route: string, body: Json): Promise<Json> {
  const r = await fetch(`${PAY_API}/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return (await r.json().catch(() => ({ ok: false }))) as Json;
}

const myCode = (): string | null => read<{ code?: string }>(STORAGE.account)?.code ?? null;
/** 카카오 콘솔의 Redirect URI에 등록하는 주소 — 사이트 첫 주소 */
const redirectUri = () => new URL(import.meta.env.BASE_URL, location.href).href.replace(/[?#].*$/, '');
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

interface Return {
  state: string;
  hash: string;
  /** 어느 자리의 버튼에서 시작했는지 (측정용) */
  from?: string;
  /** 로그인하고 나서 바로 저장할 내 사주 (동의하고 누른 경우에만) */
  save?: string;
  /** '내 정보 기억하기'를 고르고 로그인함 */
  remember?: boolean;
}

/**
 * 카카오 로그인 화면으로 간다. save: 돌아와서 내 사주로 저장할 결과 주소 (손님이 저장에 동의하고 눌렀을 때만 넘긴다).
 * remember: '내 정보 기억하기'에 동의함 — 이미 저장한 사주가 없으면, 로그인 뒤 사주를 열 때 내 사주인지 묻는다.
 * from: 어느 자리의 버튼인지 (측정용 — home · result · code · restore · retry)
 */
export function startLogin(save?: string, remember = false, from = '') {
  track('login_start', { from }, false);
  if (LOGIN_DEMO) {
    write(STORAGE.login, { token: 'demo', exp: Date.now() + 180 * 86400_000, saved: save ?? read<Login>(STORAGE.login)?.saved ?? null, ...(remember && !save ? { remember: true } : {}) });
    changed();
    note({ title: '카카오로 로그인했어요', text: `시안이라 실제 카카오 화면은 열리지 않아요.${save ? ' 내 사주도 저장했어요.' : remember ? ' 이제 사주를 열면 내 사주인지 한 번 물어볼게요.' : ''}` });
    track('login_done', { from }, false);
    return;
  }
  const state = `mgk${crypto.getRandomValues(new Uint32Array(2)).join('')}`;
  write(STORAGE.loginReturn, { state, hash: location.hash, from, ...(save ? { save } : {}), ...(remember ? { remember: true } : {}) } satisfies Return);
  // 단계 기록이 나갈 틈을 잠깐 준 뒤 카카오로 넘어간다
  const go = () => location.assign(`https://kauth.kakao.com/oauth/authorize?${new URLSearchParams({ client_id: KAKAO_REST_KEY, redirect_uri: redirectUri(), response_type: 'code', state })}`);
  window.setTimeout(go, 150);
}

/** 카카오 로그인 화면에서 돌아왔을 때 — main.tsx가 화면을 그리기 전에 부른다 */
export function resumeLogin(): void {
  if (!LOGIN_LIVE) return;
  const q = new URLSearchParams(location.search);
  const state = q.get('state') ?? '';
  if (!state.startsWith('mgk')) return;
  const ret = read<Return>(STORAGE.loginReturn);
  write(STORAGE.loginReturn, null);
  history.replaceState(null, '', `${location.pathname}${ret?.hash ?? ''}`);
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  const kakaoCode = q.get('code');
  // 손님이 카카오 화면에서 취소했으면 아무 말 없이 돌아온다
  if (!kakaoCode) return;
  // 카카오톡 앱을 거쳐 돌아오면서 다른 브라우저 창으로 열리면, 시작할 때 적어 둔 값이 이 창에는 없다
  if (!ret || ret.state !== state) {
    track('login_fail', { why: 'window' }, false);
    return note({ title: '로그인을 마치지 못했어요', text: '카카오에서 돌아오면서 처음과 다른 창으로 열렸어요. 이 창에서 한 번만 더 눌러 주세요.', retry: true });
  }
  void call('login', { kakaoCode, redirectUri: redirectUri(), code: myCode() })
    .then(async (r) => {
      if (!r.ok || typeof r.token !== 'string' || typeof r.code !== 'string') return note({ title: '로그인을 마치지 못했어요', text: '잠시 뒤에 다시 눌러 주세요. 구매 코드로도 불러올 수 있어요.' });
      write(STORAGE.account, { code: r.code });
      let saved = typeof r.profile === 'string' ? r.profile : null;
      const login: Login = { token: r.token, exp: Number(r.exp), saved };
      if (ret.save) {
        const s = await call('profile', { token: r.token, profile: ret.save, agree: true }).catch(() => ({ ok: false }) as Json);
        if (s.ok) saved = login.saved = ret.save;
      }
      // 기억하기를 골랐고 저장한 사주가 아직 없으면, 다음에 여는 결과 화면이 내 사주인지 묻는다 (ui/KakaoLogin.tsx SaveMine)
      const willRemember = !!ret.remember && !saved;
      if (willRemember) login.remember = true;
      write(STORAGE.login, login);
      const count = Number(r.count ?? 0);
      const parts = [
        r.fresh
          ? count
            ? '이 휴대폰의 구매 기록을 카카오 계정에 이어 뒀어요. 다른 휴대폰에서도 카카오로 로그인하면 그대로 열려요.'
            : '앞으로 산 리포트는 카카오 계정에 이어져요. 다른 휴대폰에서도 카카오로 로그인하면 그대로 열려요.'
          : count
            ? `산 리포트 ${count}건을 불러왔어요.`
            : '이 카카오 계정으로 산 리포트는 아직 없어요.',
        r.merged ? `이 휴대폰에서 따로 산 ${Number(r.merged)}건도 합쳤어요.` : '',
        r.refund ? `두 곳에서 겹쳐 낸 ${won(Number(r.refund))}은 환불해 드려요.` : '',
        willRemember ? '이제 사주를 열면 내 사주인지 한 번 물어볼게요.' : '',
        ret.save ? (saved === ret.save ? '내 사주도 저장했어요.' : '내 사주는 저장하지 못했어요. 다시 눌러 주세요.') : '',
      ];
      track('login_done', { from: ret.from ?? '', fresh: !!r.fresh }, false);
      note({ title: '카카오로 로그인했어요', text: parts.filter(Boolean).join(' ') });
    })
    .catch(() => note({ title: '로그인을 마치지 못했어요', text: '인터넷 연결을 확인하고 다시 눌러 주세요.' }))
    .then(changed);
}

/** 내 사주 저장 — 손님이 동의하고 눌렀을 때만 부른다 */
export async function saveMine(hash: string): Promise<boolean> {
  const v = getLogin();
  if (!v) return false;
  if (LOGIN_LIVE) {
    const r = await call('profile', { token: v.token, profile: hash, agree: true }).catch(() => ({ ok: false }) as Json);
    if (!r.ok) return false;
  }
  write(STORAGE.login, { ...v, saved: hash, remember: false });
  changed();
  return true;
}

/** 저장한 내 사주 지우기 */
export async function dropMine(): Promise<boolean> {
  const v = getLogin();
  if (!v) return false;
  if (LOGIN_LIVE) {
    const r = await call('profile', { token: v.token, profile: null }).catch(() => ({ ok: false }) as Json);
    if (!r.ok) return false;
  }
  write(STORAGE.login, { ...v, saved: null, remember: false });
  changed();
  return true;
}

/** 로그아웃 — 이 기기에서만 로그인을 푼다. 구매 코드와 저장한 사주는 그대로다 */
export function logout() {
  write(STORAGE.login, null);
  changed();
}

/** 탈퇴 — 카카오 계정에 이어 둔 것과 저장한 사주를 서버에서 지운다. 구매 기록은 구매 코드로 계속 열 수 있다 */
export async function leaveLogin(): Promise<boolean> {
  const v = getLogin();
  if (!v) return false;
  if (LOGIN_LIVE) {
    const r = await call('leave', { token: v.token }).catch(() => ({ ok: false }) as Json);
    if (!r.ok) return false;
  }
  logout();
  return true;
}
