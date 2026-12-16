/**
 * 카카오 로그인 화면 조각 — 로그인 버튼(필수 동의 포함), 로그인 뒤 안내 창, 첫 화면의 로그인 칸, 결과 화면의 '내 사주 저장'.
 * 로그인은 선택이고, 내 사주 저장은 그와 따로 받는 선택 동의다 (필수 동의와 섞지 않는다).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { LOGIN_ON, dropMine, leaveLogin, logout, onNote, saveMine, startLogin, takeNote, useLogin, type LoginNote } from '../lib/login.ts';

/** 카카오 로그인 버튼 — 색(노랑 #FEE500 · 글자 #191919)은 카카오 디자인 가이드를 따른다 */
function KakaoButton({ children, disabled, onClick }: { children: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn h-12 w-full bg-[#fee500] text-ui text-[#191919] disabled:bg-fill disabled:text-faint" disabled={disabled} onClick={onClick} data-kakao-login>
      <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]" fill="currentColor">
        <path d="M12 3.5c-5.1 0-9.2 3.2-9.2 7.2 0 2.6 1.7 4.8 4.3 6.1l-.9 3.3c-.1.3.2.5.5.4l3.9-2.6c.5.1.9.1 1.4.1 5.1 0 9.2-3.2 9.2-7.3S17.1 3.5 12 3.5z" />
      </svg>
      {children}
    </button>
  );
}

/**
 * 로그인 버튼과 필수 동의 한 줄. save: 로그인하고 바로 저장할 내 사주 (손님이 저장 동의를 이미 고른 경우에만 넘긴다).
 * 이미 로그인돼 있으면 아무것도 그리지 않는다.
 */
export function KakaoLoginBox({ label = '카카오로 로그인', save, className = '' }: { label?: string; save?: string; className?: string }) {
  const login = useLogin();
  const [ok, setOk] = useState(false);
  const [remember, setRemember] = useState(false);
  const id = useId();
  if (!LOGIN_ON || login) return null;
  return (
    <div className={className}>
      <label htmlFor={id} className="flex items-start gap-2 text-left text-cap text-sub">
        <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <span>
          [필수] 만 14세 이상이고, 카카오 회원 번호를 받아 구매 코드와 이어 두는 데 동의해요. 번호는 알아볼 수 없게 바꿔 탈퇴할 때까지 보관해요. 동의하지 않아도 로그인 없이 모두 쓸 수 있어요.{' '}
          <a href="#/privacy" className="link">
            개인정보처리방침
          </a>
        </span>
      </label>
      {/* 내 사주를 이미 골라 저장하러 온 경우(save)에는 그쪽에서 동의를 받았다 */}
      {!save && (
        <label htmlFor={`${id}r`} className="mt-2 flex items-start gap-2 text-left text-cap text-sub">
          <input id={`${id}r`} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} data-remember />
          <span>
            [선택] <b className="font-semibold text-ink-2">다음에 접속할 때 내 정보 기억하기</b> — 로그인한 뒤 처음 보는 사주(성별·생년월일·태어난 시각·태어난 곳, 넣었다면 이름·MBTI·직업)를 암호화해
            저장하고, 다음부터 입력 없이 바로 보여 드려요. 언제든 지울 수 있어요.
          </span>
        </label>
      )}
      <div className="mt-2">
        <KakaoButton disabled={!ok} onClick={() => startLogin(save, remember)}>
          {label}
        </KakaoButton>
      </div>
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
        <button ref={okRef} type="button" className="btn-primary mt-5 w-full" onClick={() => setShown(null)}>
          확인
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** 첫 화면 — 로그인 전에는 로그인 칸, 로그인 뒤에는 저장한 내 사주와 로그아웃·탈퇴 */
export function HomeLogin() {
  const login = useLogin();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  if (!LOGIN_ON) return null;
  const run = async (f: () => Promise<boolean>, fail: string) => {
    setBusy(true);
    setMsg((await f()) ? '' : fail);
    setBusy(false);
    setAsking(false);
  };
  // 처음 온 사람의 첫 화면을 밀어내지 않게, 로그인 전에는 한 줄로만 두고 누르면 펼친다
  if (!login)
    return (
      <section className="wrap pt-6" aria-labelledby="login-h">
        {open ? (
          <>
            <h2 id="login-h" className="text-title3 text-ink">
              산 리포트, 코드 없이 다시 열기
            </h2>
            <p className="mt-1 text-label text-sub">카카오로 로그인해 두면 다른 휴대폰에서도 구매 코드 없이 열려요. 로그인하지 않아도 지금처럼 다 쓸 수 있어요.</p>
            <KakaoLoginBox className="mt-3" />
          </>
        ) : (
          <button type="button" id="login-h" className="link tap text-label" onClick={() => setOpen(true)}>
            전에 카카오로 로그인했나요? 산 리포트·저장한 사주 불러오기
          </button>
        )}
      </section>
    );
  return (
    <section className="wrap pt-8" aria-labelledby="login-h">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="login-h" className="text-title3 text-ink">
          카카오로 로그인돼 있어요
        </h2>
        <button type="button" className="tap shrink-0 text-cap text-sub" onClick={logout}>
          로그아웃
        </button>
      </div>
      {login.saved ? (
        <div className="mt-3 flex items-center gap-2 border-y border-line">
          <a href={login.saved} className="min-w-0 flex-1 py-3.5 text-ui font-semibold text-ink">
            저장한 내 사주
            <span className="ml-2 text-cap font-normal text-accent">바로 보기</span>
          </a>
          <button type="button" className="shrink-0 px-2 py-3 text-cap text-sub" disabled={busy} onClick={() => void run(dropMine, '지우지 못했어요. 잠시 뒤 다시 눌러 주세요.')}>
            지우기
          </button>
        </div>
      ) : (
        <p className="mt-1 text-label text-sub">산 리포트는 이 계정에 이어져 있어요. 결과 화면에서 ‘내 사주로 저장’을 누르면 다음부터 입력 없이 바로 볼 수 있어요.</p>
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

/** 결과 화면 — 이 사주를 '내 사주'로 저장 (선택 동의). hash: 지금 결과 주소(#/r?…) */
export function SaveMine({ hash }: { hash: string }) {
  const login = useLogin();
  const [open, setOpen] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const id = useId();
  // '내 정보 기억하기'에 동의하고 로그인했으면, 처음 여는 사주를 내 사주로 저장한다 (한 번만)
  const auto = !!login?.remember && !login.saved;
  useEffect(() => {
    if (auto) void saveMine(hash);
  }, [auto, hash]);
  if (!LOGIN_ON) return null;
  if (login?.saved === hash)
    return (
      <p className="no-print mt-2 text-cap text-sub" data-saved-mine>
        내 사주로 기억해 뒀어요. 다음에는 카카오로 로그인하면 첫 화면에서 바로 열려요.{' '}
        <button type="button" className="link" onClick={() => void dropMine()}>
          내 사주가 아니면 지우기
        </button>
      </p>
    );
  if (!open)
    return (
      <button type="button" className="link tap no-print mt-2 block text-cap" onClick={() => setOpen(true)} data-save-mine>
        {login?.saved ? '이 사주를 내 사주로 바꿔 저장' : '내 사주로 저장 — 다음부터 입력 없이 보기'}
      </button>
    );
  const save = async () => {
    setBusy(true);
    const ok = await saveMine(hash);
    setBusy(false);
    if (ok) setOpen(false);
    else setMsg('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  };
  return (
    <div className="panel no-print mt-3 text-left" data-save-mine>
      <p className="text-ui font-bold text-ink">내 사주로 저장</p>
      <p className="mt-1 text-label text-sub">저장해 두면 어느 휴대폰에서든 카카오로 로그인해서 입력 없이 바로 볼 수 있어요. 한 계정에 하나만 저장돼요.</p>
      <label htmlFor={id} className="mt-3 flex items-start gap-2 text-cap text-ink-2">
        <input id={id} type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--c-accent)]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>
          [선택] 이 화면에 넣은 정보(성별·생년월일·태어난 시각·태어난 곳, 넣었다면 이름·MBTI·직업)를 서버에 저장하는 데 동의해요. 암호화해서 보관하고, 내가 지우거나 탈퇴하면 바로 지워요. 동의하지
          않아도 다른 기능은 그대로 쓸 수 있어요.{' '}
          <a href="#/privacy" className="link">
            개인정보처리방침
          </a>
        </span>
      </label>
      {login ? (
        <button type="button" className="btn-primary mt-3 w-full" disabled={!agree || busy} onClick={() => void save()}>
          {busy ? '저장하는 중…' : '저장하기'}
        </button>
      ) : agree ? (
        <KakaoLoginBox className="mt-3" label="카카오로 로그인하고 저장" save={hash} />
      ) : (
        <p className="mt-3 text-cap text-sub">위에 동의하면 카카오 로그인 버튼이 나와요.</p>
      )}
      <button type="button" className="link mx-auto mt-3 block text-label" onClick={() => setOpen(false)}>
        닫기
      </button>
      {msg && (
        <p className="mt-2 text-cap text-sub" role="status">
          {msg}
        </p>
      )}
    </div>
  );
}
