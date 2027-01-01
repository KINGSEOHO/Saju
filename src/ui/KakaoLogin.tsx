/**
 * 카카오 로그인 화면 조각 — 로그인 버튼(필수 동의 포함), 로그인 뒤 안내 창, 위쪽 줄의 '로그인', 첫 화면의 로그인 칸, 결과 화면의 '내 사주 저장'.
 * 로그인은 선택이고, 내 사주 저장은 그와 따로 받는 선택 동의다 (필수 동의와 섞지 않는다).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOGIN_ON, dropMine, leaveLogin, logout, onNote, saveMine, startLogin, takeNote, useLogin, type LoginNote } from '../lib/login.ts';

/** 내 사주로 저장할 때 서버에 두는 항목 — 동의 칸마다 같은 말로 적는다 */
const SAVED_ITEMS = '성별·생년월일·태어난 시각·태어난 곳(넣었다면 이름·MBTI·직업)';

/** 카카오 로그인 버튼 — 색(노랑 #FEE500 · 글자 #191919)은 카카오 디자인 가이드를 따른다 */
function KakaoButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button type="button" className="btn h-12 w-full bg-[#fee500] text-ui text-[#191919]" onClick={onClick} data-kakao-login>
      <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]" fill="currentColor">
        <path d="M12 3.5c-5.1 0-9.2 3.2-9.2 7.2 0 2.6 1.7 4.8 4.3 6.1l-.9 3.3c-.1.3.2.5.5.4l3.9-2.6c.5.1.9.1 1.4.1 5.1 0 9.2-3.2 9.2-7.3S17.1 3.5 12 3.5z" />
      </svg>
      {children}
    </button>
  );
}

/**
 * 로그인 버튼과 동의 칸. 동의 칸은 처음부터 모두 보이고, 버튼은 늘 켜져 있다 (필수에 체크하지 않고 누르면 알려 준다).
 * save: 지금 보는 사주 — [선택] 칸에 체크하면 로그인하고 바로 내 사주로 저장한다.
 * remember: [선택] '다음에 접속할 때 내 정보 기억하기' 칸을 보여 준다 — 로그인 뒤 처음 여는 사주에서 내 사주인지 한 번 묻는다.
 * 이미 로그인돼 있으면 아무것도 그리지 않는다.
 */
export function KakaoLoginBox({
  label = '카카오로 로그인',
  save,
  remember = false,
  from,
  note,
  className = '',
}: {
  label?: string;
  save?: string;
  remember?: boolean;
  from: string;
  /** 버튼 아래 한 줄 — 로그인이 필수가 아니라는 안내 */
  note?: string;
  className?: string;
}) {
  const login = useLogin();
  const [ok, setOk] = useState(false);
  // 저장하러 온 자리(save)에서는 저장이 이 칸의 목적이라 버튼 글도 거기에 맞춘다
  const [opt, setOpt] = useState(false);
  const [warn, setWarn] = useState(false);
  const id = useId();
  if (!LOGIN_ON || login) return null;
  return (
    <div className={className}>
      {/* 칸이 둘일 때만 — 한 번에 체크할 수 있게 하되, 아래 칸은 따로따로 고칠 수 있다 (처음에는 아무것도 체크돼 있지 않다) */}
      {(save || remember) && (
        <label htmlFor={`${id}a`} className="mb-2 flex min-h-11 items-center gap-2 border-b border-line text-left text-label font-semibold text-ink">
          <input
            id={`${id}a`}
            type="checkbox"
            className="size-4 shrink-0 accent-[var(--c-accent)]"
            checked={ok && opt}
            onChange={(e) => {
              setOk(e.target.checked);
              setOpt(e.target.checked);
              setWarn(false);
            }}
            data-agree-all
          />
          모두 동의 (선택 포함)
        </label>
      )}
      <label htmlFor={id} className="flex items-start gap-2 text-left text-cap text-sub">
        <input
          id={id}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]"
          checked={ok}
          onChange={(e) => {
            setOk(e.target.checked);
            setWarn(false);
          }}
        />
        <span>
          [필수] 만 14세 이상이에요. 산 리포트를 찾을 수 있게 카카오 회원 번호만 받아, 탈퇴할 때까지 보관해요. 동의하지 않아도 로그인 없이 다 쓸 수 있어요.{' '}
          <a href="#/privacy" className="link">
            개인정보처리방침
          </a>
        </span>
      </label>
      {(save || remember) && (
        <label htmlFor={`${id}r`} className="mt-2 flex items-start gap-2 text-left text-cap text-sub">
          <input id={`${id}r`} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]" checked={opt} onChange={(e) => setOpt(e.target.checked)} data-remember />
          <span>
            [선택] <b className="font-semibold text-ink-2">{save ? '이 사주를 내 사주로 저장해 두기' : '다음에 접속할 때 내 정보 기억하기'}</b> — 다음부터 입력 없이 바로 열려요. {SAVED_ITEMS}을
            암호화해 보관하고, 언제든 지울 수 있어요.
          </span>
        </label>
      )}
      {warn && (
        <p className="mt-2 text-left text-cap font-semibold text-ink" role="alert">
          위 [필수]에 체크해 주세요.
        </p>
      )}
      <div className="mt-2">
        <KakaoButton onClick={() => (ok ? startLogin(opt ? save : undefined, opt && remember && !save, from) : setWarn(true))}>{save && opt ? '카카오로 3초 만에 저장' : label}</KakaoButton>
      </div>
      {note && <p className="mt-2 text-center text-cap text-sub">{note}</p>}
    </div>
  );
}

/** 로그인 뒤 한 번 뜨는 안내 창 — App에 한 번만 둔다 */
export function LoginNoteDialog() {
  const [shown, setShown] = useState<LoginNote | null>(takeNote);
  const okRef = useRef<HTMLButtonElement>(null);
  useEffect(() => onNote(setShown), []);
  useEffect(() => {
    if (!shown) return;
    okRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShown(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);
  if (!shown) return null;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-5" role="dialog" aria-modal="true" aria-labelledby="login-note-title">
      <div className="sheet-backdrop absolute inset-0" aria-hidden onClick={() => setShown(null)} />
      <div className="sheet-panel relative w-full max-w-[360px] rounded-2xl border border-line bg-bg p-6 text-center">
        <h2 id="login-note-title" className="text-title3 font-bold text-ink">
          {shown.title}
        </h2>
        {shown.text && <p className="mt-2 text-left text-label text-sub">{shown.text}</p>}
        {/* 다른 브라우저 창으로 돌아와 로그인이 끊겼을 때 — 이 창에서 바로 다시 누를 수 있게 */}
        {shown.retry && <KakaoLoginBox className="mt-4" label="이 창에서 다시 로그인" from="retry" />}
        <button ref={okRef} type="button" className={`${shown.retry ? 'btn-secondary mt-3' : 'btn-primary mt-5'} w-full`} onClick={() => setShown(null)}>
          {shown.retry ? '닫기' : '확인'}
        </button>
      </div>
    </div>,
    document.body,
  );
}

const OPEN = 'mg-login-open';
let wantOpen = false;
/** 위쪽 줄의 '로그인' — 첫 화면의 로그인 칸을 펼쳐 보여 준다 */
function openHomeLogin() {
  wantOpen = true;
  if (location.hash !== '' && location.hash !== '#/') location.hash = '#/';
  window.dispatchEvent(new Event(OPEN));
}

/** 위쪽 줄 — 로그인 전에는 '로그인', 로그인 뒤에는 '내 사주'(저장한 사주가 있으면 바로 열고, 없으면 첫 화면의 로그인 칸으로) */
export function LoginHeaderButton() {
  const login = useLogin();
  if (!LOGIN_ON) return null;
  if (login?.saved)
    return (
      <a href={login.saved} className="tap text-label font-semibold text-sub" data-login-head>
        내 사주
      </a>
    );
  return (
    <button type="button" className="tap text-label font-semibold text-sub" onClick={openHomeLogin} data-login-head>
      {login ? '내 사주' : '로그인'}
    </button>
  );
}

/**
 * 첫 화면 — 로그인 전에는 로그인 칸, 로그인 뒤에는 저장한 내 사주와 로그아웃·탈퇴.
 * slot: 첫 화면의 세 자리 가운데 어디인지. 한 번에 한 자리에만 그린다.
 *  - first(맨 위): 로그인한 사람 — 저장한 내 사주를 바로 여는 큰 버튼
 *  - list(최근 본 사주 아래): 로그인하지 않았고 최근 본 사주가 있는 사람
 *  - hero(제목·신년운세 상자 아래): 로그인하지 않았고 최근 본 사주가 없는 사람 — 처음 온 사람이 먼저 할 일은 사주 보기라 그 위에는 두지 않는다.
 *    다른 휴대폰·다른 앱으로 다시 온 사람도 이 화면을 본다
 */
export function HomeLogin({ slot, hasRecent, onSkip }: { slot: 'first' | 'list' | 'hero'; hasRecent: boolean; onSkip?: () => void }) {
  const login = useLogin();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState('');
  const ref = useRef<HTMLElement>(null);
  const mine = slot === (login ? 'first' : hasRecent ? 'list' : 'hero');
  useEffect(() => {
    if (!mine) return;
    // 위쪽 줄의 '로그인'을 누르면 이 칸으로 내려온다
    const show = () => {
      wantOpen = false;
      window.setTimeout(() => ref.current?.scrollIntoView({ block: 'start' }), 50);
    };
    if (wantOpen) show();
    window.addEventListener(OPEN, show);
    return () => window.removeEventListener(OPEN, show);
  }, [mine]);
  if (!LOGIN_ON || !mine) return null;
  const run = async (f: () => Promise<boolean>, fail: string) => {
    setBusy(true);
    setMsg((await f()) ? '' : fail);
    setBusy(false);
    setAsking(false);
  };
  if (!login) {
    const box = (
      <section ref={ref} className={`panel scroll-mt-16 text-left ${slot === 'hero' ? 'mt-12' : ''}`} aria-labelledby="login-h" data-home-login>
        <div className="flex items-center justify-between gap-3">
          <h2 id="login-h" className="text-title3 font-bold text-ink">
            카카오로 내 사주 기억해 두기
          </h2>
          <span className="shrink-0 rounded-md border border-line px-1.5 py-0.5 text-cap text-sub">선택</span>
        </div>
        <p className="mt-1 text-label text-sub">한 번 로그인해 두면 다음부터 생년월일 입력 없이 바로 열려요. 다른 휴대폰이나 인스타에서 열어도 그대로예요.</p>
        <KakaoLoginBox className="mt-3" label="카카오로 3초 만에 시작" remember from="home" note="로그인은 필수가 아니에요. 안 해도 사주 보기·결제 모두 그대로 돼요." />
        {onSkip && (
          <button type="button" className="link tap mx-auto mt-1 block text-label" onClick={onSkip} data-skip-login>
            로그인 없이 바로 사주 보기 →
          </button>
        )}
      </section>
    );
    return slot === 'hero' ? box : <div className="wrap pt-6">{box}</div>;
  }
  return (
    <section ref={ref} className="wrap scroll-mt-16 pt-8" aria-labelledby="login-h">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="login-h" className="text-title3 text-ink">
          카카오로 로그인돼 있어요
        </h2>
        <button type="button" className="tap shrink-0 text-cap text-sub" onClick={logout}>
          로그아웃
        </button>
      </div>
      {login.saved ? (
        <>
          <a href={login.saved} className="btn-primary mt-3 w-full" data-open-mine>
            내 사주 바로 보기
          </a>
          <button type="button" className="tap mt-2 block text-cap text-sub underline" disabled={busy} onClick={() => void run(dropMine, '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.')}>
            저장한 내 사주 지우기
          </button>
        </>
      ) : (
        <p className="mt-1 text-label text-sub">산 리포트는 이 계정에 이어져 있어요. 사주를 본 뒤 풀이 끝의 ‘내 사주로 저장’을 누르면 다음부터 입력 없이 바로 볼 수 있어요.</p>
      )}
      {asking ? (
        <div className="panel mt-3" role="alertdialog" aria-label="탈퇴 확인">
          <p className="text-label text-ink-2">탈퇴하면 카카오 계정에 이어 둔 것과 저장한 내 사주를 바로 지워요. 산 리포트는 구매 코드로 계속 열 수 있으니, 구매 코드를 먼저 적어 두세요.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" className="btn-secondary" onClick={() => setAsking(false)}>
              그만두기
            </button>
            <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run(leaveLogin, '탈퇴하지 못했어요. 잠시 뒤 다시 눌러 주세요.')}>
              탈퇴하기
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="tap mt-3 text-cap text-sub underline" onClick={() => setAsking(true)}>
          탈퇴
        </button>
      )}
      {msg && (
        <p className="mt-2 text-cap text-sub" role="status">
          {msg}
        </p>
      )}
    </section>
  );
}

/** 이번 방문에서 '내 사주가 아니에요'라고 답한 결과 — 같은 화면에서는 다시 묻지 않고, 다른 사주를 열면 다시 묻는다 */
const notMine = new Set<string>();

/** 로그인한 사람이 지금 사주를 내 사주로 저장 — [선택] 동의와 저장 버튼 */
function SavePanel({ hash, onDone }: { hash: string; onDone?: () => void }) {
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const id = useId();
  const save = async () => {
    if (!agree) return setMsg('위 [선택]에 체크해 주세요.');
    setBusy(true);
    const ok = await saveMine(hash);
    setBusy(false);
    if (ok) onDone?.();
    else setMsg('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  };
  return (
    <>
      <label htmlFor={id} className="mt-3 flex items-start gap-2 text-left text-cap text-sub">
        <input
          id={id}
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]"
          checked={agree}
          onChange={(e) => {
            setAgree(e.target.checked);
            setMsg('');
          }}
        />
        <span>
          [선택] 이 사주의 {SAVED_ITEMS}을 서버에 저장하는 데 동의해요. 암호화해서 보관하고, 내가 지우거나 탈퇴하면 바로 지워요. 동의하지 않아도 다른 기능은 그대로 쓸 수 있어요.{' '}
          <a href="#/privacy" className="link">
            개인정보처리방침
          </a>
        </span>
      </label>
      {msg && (
        <p className="mt-2 text-left text-cap font-semibold text-ink" role="alert">
          {msg}
        </p>
      )}
      <button type="button" className="btn-primary mt-3 w-full" disabled={busy} onClick={() => void save()}>
        {busy ? '저장하는 중…' : '내 사주로 저장'}
      </button>
    </>
  );
}

/**
 * 결과 화면 맨 위 — 로그인한 사람에게만. 저장돼 있으면 그 사실을, '기억하기'를 고르고 로그인했으면 내 사주인지 한 번 묻는다
 * (남의 사주를 먼저 여는 사람이 많아 저절로 저장하지 않는다). hash: 지금 결과 주소(#/r?…)
 */
export function SaveMine({ hash }: { hash: string }) {
  const login = useLogin();
  const [, redraw] = useState(0);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (!LOGIN_ON || !login) return null;
  if (login.saved === hash)
    return (
      <p className="no-print mt-2 text-cap text-sub" data-saved-mine>
        내 사주로 저장돼 있어요. 카카오로 로그인하면 어디서든 바로 열려요.{' '}
        <button type="button" className="link" onClick={() => void dropMine()}>
          지우기
        </button>
      </p>
    );
  if (login.saved)
    return open ? (
      <div className="panel no-print mt-3 text-left" data-save-mine>
        <p className="text-ui font-bold text-ink">이 사주로 바꿔 저장</p>
        <p className="mt-1 text-label text-sub">한 계정에 하나만 저장돼요. 전에 저장한 사주는 이 사주로 바뀌어요.</p>
        <SavePanel hash={hash} onDone={() => setOpen(false)} />
        <button type="button" className="link mx-auto mt-3 block text-label" onClick={() => setOpen(false)}>
          닫기
        </button>
      </div>
    ) : (
      <button type="button" className="link tap no-print mt-2 block text-cap" onClick={() => setOpen(true)} data-save-mine>
        내 사주는 따로 저장돼 있어요 · 이 사주로 바꾸기
      </button>
    );
  if (!login.remember || notMine.has(hash)) return null;
  const yes = async () => {
    setBusy(true);
    const ok = await saveMine(hash);
    setBusy(false);
    if (!ok) setMsg('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  };
  return (
    <div className="panel no-print mt-3 text-left" role="group" aria-label="내 사주인지 확인" data-ask-mine>
      <p className="text-ui font-bold text-ink">이 사주가 내 사주예요?</p>
      <p className="mt-1 text-label text-sub">내 사주로 저장해 두면 다음부터 입력 없이 바로 열려요. 다른 사람 사주라면 ‘아니요’를 눌러 주세요. 내 사주를 열 때 다시 물어볼게요.</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            notMine.add(hash);
            redraw((n) => n + 1);
          }}
        >
          아니요
        </button>
        <button type="button" className="btn-primary" disabled={busy} onClick={() => void yes()}>
          {busy ? '저장하는 중…' : '네, 저장할게요'}
        </button>
      </div>
      {msg && (
        <p className="mt-2 text-cap text-sub" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}

/** 결과 화면, 무료 풀이를 다 읽은 끝 — 다음엔 입력 없이 보라고 권하는 상자. 이미 저장한 사람에게는 나오지 않는다 */
export function SaveMineOffer({ hash }: { hash: string }) {
  const login = useLogin();
  if (!LOGIN_ON || login?.saved) return null;
  return (
    <section className="panel no-print mt-10 text-left" aria-labelledby="save-mine-h" data-save-offer>
      <h2 id="save-mine-h" className="text-title3 text-ink">
        다음엔 입력 없이 바로 보세요
      </h2>
      {login ? (
        <>
          <p className="mt-1 text-label text-sub">이 사주를 내 사주로 저장해 두면, 어디서 열든 카카오로 로그인해서 바로 볼 수 있어요.</p>
          <SavePanel hash={hash} />
        </>
      ) : (
        <>
          <p className="mt-1 text-label text-sub">카카오로 로그인해 두면 다른 휴대폰이나 다른 앱에서 열어도, 내 사주와 산 리포트가 바로 열려요.</p>
          <KakaoLoginBox className="mt-3" save={hash} from="result" note="필수는 아니에요. 로그인하지 않아도 이 결과는 그대로 볼 수 있어요." />
        </>
      )}
    </section>
  );
}
