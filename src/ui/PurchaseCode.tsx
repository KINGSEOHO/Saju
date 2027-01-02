/**
 * 결제가 끝나면 구매 코드를 가운데 창으로 바로 보여 준다 — '저장했어요'를 누르면 닫히고 열린 리포트가 보인다.
 * 컴퓨터(결제창이 같은 화면에서 닫힘)와 휴대폰(다른 주소로 갔다 돌아옴) 모두 같은 창을 쓰도록
 * 화면 어디서든 `showPurchaseCode(code)`로 연다 (App에 한 번만 둔다).
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { STORAGE } from '../lib/storageKeys.ts';
import { accountApi } from '../lib/account.ts';
import { LOGIN_ON, useLogin } from '../lib/login.ts';
import { KakaoLoginBox } from './KakaoLogin.tsx';
import { PROMO } from '../config/plans.ts';
import { nextOn, useNextCtx, type Via } from '../lib/next.ts';
import { applyPromo } from '../lib/promo.ts';
import { josa } from '../engine/josa.ts';

const EVENT = 'mg-pay-code';
let listening = false;
/** 창이 아직 그려지기 전에 결제 확인이 끝난 경우 (휴대폰에서 돌아온 직후) — 그려지면 바로 연다 */
let pending: Shown | null = null;
type Shown = {
  code: string;
  title: string;
  gift?: string;
  /** 후기 이벤트 안내를 함께 보일지 */ event: boolean;
  /** '카드 전부 열기'를 막 샀는지 — 이어 볼 고민 한 가지를 권한다 */ cards?: boolean;
  /** 방금 열린 것의 이름 (예: '2027 신년운세') */ what?: string;
  /** 제목 아래 한 줄 안내 (예: 보던 화면을 찾지 못했을 때) */ note?: string;
};

/** title: 창 제목 (기본 '결제됐어요'). gift: 결제 이벤트로 받은 무료 코드. event: 후기 이벤트 안내를 보일지 ('카드 전부 열기'는 이벤트에 들지 않아 끈다) */
export function showPurchaseCode(code: string, title = '결제됐어요', gift?: string, event = true, cards = false, what?: string, note?: string) {
  if (!listening) pending = { code, title, gift, event, cards, what, note };
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { code, title, gift, event, cards, what, note } }));
}

/** 결제 이벤트 선물 코드와 쓰는 법 — 구매 창·결제 안내·내 구매 코드 칸에서 함께 쓴다 */
export function GiftBox({ code, used }: { code: string; used?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      /* 길게 눌러 복사 */
    }
  };
  return (
    <div className="mt-4 rounded-xl border border-accent/40 px-4 py-4 text-left" data-gift>
      <p className="flex flex-wrap items-center gap-2 text-label font-semibold text-ink">
        <span className="tag-pos">선물용</span>
        친구에게 주는 선물 코드
      </p>
      <p className="mt-1 text-cap text-sub">
        FREE로 시작해요. 고민 리포트 1개(3,900원짜리)를 여는 코드예요 — 이직·진로, 연애·결혼, 돈, 시험·합격 중 하나. 신년운세·궁합·전체 묶음은 열리지 않아요.
      </p>
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className={`font-mono text-ui font-bold tracking-wider whitespace-nowrap select-all ${used ? 'text-faint line-through' : 'text-ink'}`}>{code}</span>
        {!used && (
          <button type="button" className="btn-small shrink-0" onClick={copy}>
            {copied ? '복사했어요' : '복사'}
          </button>
        )}
      </div>
      {used ? (
        <p className="mt-2 text-cap text-sub">이미 쓴 코드예요.</p>
      ) : (
        <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-cap text-ink-2">
          <li>결과 화면 → 고민 리포트 탭에서 보고 싶은 고민(이직·진로, 연애·결혼, 돈, 시험·합격)을 눌러요.</li>
          <li>아래 '구매 코드 넣기'에 이 코드를 넣고 불러오기를 눌러요.</li>
          <li>한 번 쓰면 끝이에요. 이미 다 열려 있다면 친구에게 선물하세요.</li>
        </ol>
      )}
    </div>
  );
}

export function PurchaseCodeDialog() {
  const [shown, setShown] = useState<Shown | null>(() => {
    const c = pending;
    pending = null;
    return c;
  });
  const [copied, setCopied] = useState(false);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<Partial<Shown>>).detail;
      if (d?.code) {
        setCopied(false);
        setShown({ code: d.code, title: d.title ?? '결제됐어요', gift: d.gift, event: d.event !== false, cards: d.cards === true, what: d.what, note: d.note });
      }
    };
    window.addEventListener(EVENT, on);
    listening = true;
    return () => {
      listening = false;
      window.removeEventListener(EVENT, on);
    };
  }, []);

  const code = shown?.code ?? null;
  const login = useLogin();
  const next = useNextCtx();
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!code) return;
    let live = true;
    void accountApi
      .eventLeft()
      .then((n) => live && setLeft(n))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [code]);
  useEffect(() => {
    if (!code) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    okRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShown(null);
    };
    // 휴대폰 '뒤로 가기'는 이 창만 닫는다 (결과 화면을 벗어나지 않게). 풀이 창 안에서 떴으면 그 창의 기록을 그대로 쓴다
    if (!window.history.state?.mgSheet && !window.history.state?.mgPay) window.history.pushState({ mgPay: true }, '');
    const onPop = () => {
      if (!window.history.state?.mgPay && !window.history.state?.mgSheet) setShown(null);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onPop);
      document.body.style.overflow = overflow;
      if (window.history.state?.mgPay) window.history.back();
    };
  }, [code]);

  if (!code) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      /* 길게 눌러 복사 */
    }
  };
  /** '카드 전부 열기'를 막 산 사람에게만 — 이어 볼 고민 한 가지 (결과 화면이 그 사람 사주로 채워 둔다) */
  const reco = shown?.cards && shown.title === '결제됐어요' && next ? next : null;
  const half = reco && nextOn('c') ? reco.half : null;
  const goNext = (v: Via) => {
    if (!reco) return;
    if (v === 'pay_done_mg50') applyPromo(PROMO.code);
    setShown(null);
    reco.go(v);
  };
  const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
  /** 카카오로 로그인한 사람 — 구매 기록이 계정에 이어져 있어 코드를 저장하지 않아도 된다 (코드는 맨 아래 작은 글씨로만) */
  const linked = LOGIN_ON && !!login;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-5" role="dialog" aria-modal="true" aria-labelledby="pay-code-title">
      {/* 바깥을 눌러도 닫히지 않는다 — 코드를 저장하고 '저장했어요'로 닫게 */}
      <div className="sheet-backdrop absolute inset-0" aria-hidden />
      <div className="sheet-panel relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[360px] flex-col overflow-hidden rounded-2xl border border-line bg-bg text-center">
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pt-6 pb-4">
          <span aria-hidden className="seal mx-auto size-12 text-[0.9375rem]">
            <span>明</span>
            <span>鏡</span>
          </span>
          <h2 id="pay-code-title" className="mt-3 text-title3 font-bold text-ink">
            {shown?.title}
          </h2>
          {shown?.what && (shown.title === '결제됐어요' || shown.title === '코드로 열었어요') && (
            <p className="mt-1 text-ui font-semibold text-ink" data-pay-opened>
              {josa(shown.what, '이/가')} 열렸어요.
            </p>
          )}
          {shown?.note && (
            <p className="mt-1 text-ui font-semibold text-ink" data-pay-note>
              {shown.note}
            </p>
          )}
          <p className="mt-1 text-label text-sub">
            {linked
              ? `카카오 계정에 이어 뒀어요. 코드를 따로 저장하지 않아도 돼요.${shown?.gift ? ' 아래 선물 코드는 친구에게 주세요.' : ''}`
              : shown?.gift
                ? '코드가 두 개예요. 내 코드는 저장하고, 선물 코드는 친구에게 주세요.'
                : '아래 구매 코드를 꼭 저장해 주세요.'}
          </p>
          {!linked && (
            <div className="panel mt-5 rounded-xl px-4 py-4 text-left" data-my-code>
              <p className="flex flex-wrap items-center gap-2 text-label font-semibold text-ink">
                <span className="tag-neg">내 것</span>내 구매 코드
              </p>
              <p className="mt-1 text-cap text-sub">
                MG로 시작해요. 다른 휴대폰이나 브라우저에서 내 리포트를 다시 열 때 넣는 코드예요. 남에게 주지 마세요 — 이 코드를 넣은 사람에게도 내 리포트가 열려요.
              </p>
              <div className="mt-2 flex items-center justify-between gap-3">
                <span className="font-mono text-title3 font-bold tracking-wider whitespace-nowrap text-ink select-all">{code}</span>
                <button type="button" className="btn-small shrink-0" onClick={copy}>
                  {copied ? '복사했어요' : '복사'}
                </button>
              </div>
            </div>
          )}
          {shown?.gift && <GiftBox code={shown.gift} />}
          {reco && (nextOn('b') || half !== null) && (
            <div className="mt-4 rounded-xl border border-accent/40 px-4 py-4 text-left" data-next-reco={reco.id}>
              <p className="text-label font-semibold text-ink">이어서 보면 좋은 리포트 · {reco.title}</p>
              {nextOn('b') && (
                <>
                  {reco.why && <p className="mt-1 text-cap text-sub">{reco.why}</p>}
                  <p className="mt-2 text-label text-ink-2">{reco.ask}</p>
                  {reco.teaser && <p className="mt-2 rounded-lg bg-subtle px-3 py-2 text-label font-semibold text-ink">{reco.teaser}</p>}
                </>
              )}
              {half !== null ? (
                <div data-next-half>
                  <p className="mt-3 text-label text-ink">
                    지금 이어서 사면 반값이에요. <span className="text-sub line-through">{won(reco.cost)}</span> <b className="tabular-nums">{won(half)}</b>
                  </p>
                  <button type="button" className="btn-primary mt-3 w-full" onClick={() => goNext('pay_done_mg50')}>
                    반값으로 {reco.title} 보기
                  </button>
                  <p className="mt-2 text-cap text-sub">
                    {PROMO.name}(<b className="font-mono text-ink">{PROMO.code}</b>)가 들어가요. 결제 한 건에만 쓸 수 있고 {PROMO.untilLabel}까지예요. 누르면 어떤 답이 들어 있는지 먼저 보여 드려요.
                  </p>
                </div>
              ) : (
                <>
                  <button type="button" className="btn-primary mt-3 w-full" onClick={() => goNext('pay_done_reco')}>
                    {reco.title} 리포트 보기
                  </button>
                  <p className="mt-2 text-cap text-sub">{won(reco.cost)} · 누르면 어떤 답이 들어 있는지 먼저 보여 드려요.</p>
                </>
              )}
            </div>
          )}
          {!shown?.gift && shown?.event && shown?.title === '결제됐어요' && left > 0 && (
            <div className="mt-4 rounded-xl border border-accent/40 px-4 py-3 text-left">
              <p className="text-label font-semibold text-ink">이벤트 · 후기를 남기면 무료 코드를 드려요</p>
              <p className="mt-1 text-cap text-sub">맨 아래 '후기 남기기'를 보내면 고민 리포트(3,900원) 무료 코드 1개가 바로 나와요.</p>
              <button
                type="button"
                className="link mt-2 text-label"
                onClick={() => {
                  setShown(null);
                  window.setTimeout(() => document.getElementById('review')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
                }}
              >
                후기 쓰러 가기
              </button>
            </div>
          )}
          {linked ? (
            <p className="mt-4 text-left text-cap leading-relaxed text-sub" data-code-small>
              어느 휴대폰에서든 카카오로 로그인하면 산 리포트가 그대로 열려요. 구매 코드 <span className="font-mono text-ink-2 select-all">{code}</span>는 로그인이 안 될 때만 쓰면 돼요.
            </p>
          ) : (
            <p className="mt-4 text-left text-cap leading-relaxed text-sub">기록이 지워졌을 때도 내 구매 코드를 넣으면 다시 결제하지 않고 열 수 있어요. 캡처하거나 메모에 붙여 두세요.</p>
          )}
          {LOGIN_ON &&
            (login ? null : (
              <details className="mt-4 rounded-xl border border-line px-4 py-3 text-left" data-code-login>
                <summary className="cursor-pointer text-label font-semibold text-ink">코드 대신 카카오로 열기 (필수가 아니에요)</summary>
                <p className="mt-2 text-cap text-sub">코드를 잃어버려도 카카오로 로그인하면 이 리포트가 그대로 열려요.</p>
                <KakaoLoginBox className="mt-3" label="카카오로 로그인해 두기" from="code" note="필수는 아니에요. 구매 코드만 저장해 둬도 언제든 다시 열 수 있어요." />
              </details>
            ))}
        </div>
        {/* 닫는 버튼은 늘 창 아래에 붙어 보인다. 이어 볼 리포트가 있으면 그 버튼이 큰 버튼이다 */}
        <div className="border-t border-line px-6 py-4">
          <button ref={okRef} type="button" className={`${reco ? 'btn-secondary' : 'btn-primary'} w-full`} onClick={() => setShown(null)}>
            {linked ? '확인' : shown?.what && shown.title === '결제됐어요' ? '저장했어요 · 리포트 보기' : '저장했어요'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * 결제 이벤트 안내 창 — 결과 화면에서 한 번(브라우저 탭마다) 띄운다. 남은 코드가 없으면 띄우지 않는다 (이벤트 끝).
 */
export function EventPopup({ left }: { left: number }) {
  const [open, setOpen] = useState(() => {
    try {
      return left > 0 && !sessionStorage.getItem(STORAGE.eventSeen);
    } catch {
      return left > 0;
    }
  });
  useEffect(() => {
    if (left > 0)
      try {
        if (!sessionStorage.getItem(STORAGE.eventSeen)) setOpen(true);
      } catch {
        setOpen(true);
      }
  }, [left]);
  const close = () => {
    try {
      sessionStorage.setItem(STORAGE.eventSeen, '1');
    } catch {
      /* 이번 화면에서만 */
    }
    setOpen(false);
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open || left <= 0) return null;
  return createPortal(
    <div className="fixed inset-0 z-[55] flex items-center justify-center px-5" role="dialog" aria-modal="true" aria-labelledby="event-title">
      <div className="sheet-backdrop absolute inset-0" onClick={close} aria-hidden />
      <div className="sheet-panel relative w-full max-w-[340px] rounded-2xl border border-line bg-bg p-6 text-center">
        <h2 id="event-title" className="text-title3 font-bold text-ink">
          결제하고 후기 남기면 리포트 하나 더
        </h2>
        <p className="mt-2 text-label text-ink-2">
          결제하고 맨 아래 후기를 남기면 고민 리포트(3,900원짜리) <b className="text-ink">무료 코드 1개</b>를 드려요. 후기 내용·점수와 상관없이 드려요. 전체 묶음(19,900원)을 사면
          결제하자마자 친구에게 줄 코드를 드려요. ‘카드 전부 열기’(2,900원) 결제와 할인 코드로 산 결제는 들지 않아요.
        </p>
        <p className="mt-3 text-cap text-sub">
          남은 코드 <b className="text-ink tabular-nums">{left}</b>개 · 다 떨어지면 이벤트가 끝나요.
        </p>
        <button type="button" className="btn-primary mt-5 w-full" onClick={close} autoFocus>
          확인
        </button>
      </div>
    </div>,
    document.body,
  );
}

/** 남은 이벤트 코드 수를 물어 안내 창을 띄운다 (결제를 파는 결과 화면에만 둔다) */
export function EventGate() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    let live = true;
    void accountApi
      .eventLeft()
      .then((n) => live && setLeft(n))
      .catch(() => null);
    return () => {
      live = false;
    };
  }, []);
  return <EventPopup left={left} />;
}
