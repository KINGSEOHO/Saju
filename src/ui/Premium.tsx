/**
 * 상세 리포트(유료 예정) 틀.
 * 지금은 베타 기간이라 모두 열어 둔다. 결제를 붙일 때 config/plans.ts의 BETA_FREE를 false로 바꾸고,
 * 이용권(lib/entitlements.ts)을 로그인 계정의 결제 기록에서 읽어 오면 같은 자리가 잠금 화면으로 바뀐다.
 * 잠긴 모습과 결제 흐름은 미리보기를 --paywall 로 만들면 볼 수 있다 (개발 서버에서는 주소에 ?lock=1 도 된다).
 * 실제 사이트(베타)에서는 잠금 화면도, 가격 버튼도, 결제 확인 창도 나오지 않는다.
 *
 * 중복 결제 막기
 *  - 이 화면에 결제 기록이 없으면(처음이거나 다른 기기·카카오톡에서 산 사람) 결제 전에 '전에 결제한 적 있나요?'를 묻고 구매 코드로 먼저 불러오게 한다.
 *  - 결제 버튼은 한 번 누르면 끝날 때까지 잠긴다. 결제는 서버가 최신 기록으로 다시 확인한 뒤에만 된다 (lib/account.ts pay).
 *  - 결제가 끝나면 그 자리에서 구매 코드를 보여 준다.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { buyAllWanted, takeBuyAll } from '../lib/buyAll.ts';
import { PAY_LIVE } from '../config/backend.ts';
import { TOSS } from '../config/toss.ts';
import { BETA_FREE, PAYWALL_DEMO } from '../config/plans.ts';
import { GiftBox, showPurchaseCode } from './PurchaseCode.tsx';
import { viaOf } from '../lib/next.ts';
import { EASY_PAY_READY, PAY_METHODS, useAccount, type Buyer, type CouponResult, type PayMethod, type PayResult, type RedeemResult } from '../lib/account.ts';
import { loadBuyer, rememberBuyer } from '../lib/buyerMemo.ts';
import { externalHint, IN_APP_NAME, inApp, isIOS, openExternal, payHintApp, payMobile } from '../lib/inapp.ts';
import { entOf, promoUsed, purchaseOf, withPromo, type Offer, type SeasonKey } from '../lib/entitlements.ts';
import { applyPromo, notePromoUsed, promoOn } from '../lib/promo.ts';
import { PROMO, promoLive } from '../config/plans.ts';
import { track, type FunnelMeta } from '../lib/funnel.ts';
import { STORAGE } from '../lib/storageKeys.ts';
import { shareKakao } from '../lib/kakao.ts';
import { Veil } from './common.tsx';
import { KakaoLoginBox } from './KakaoLogin.tsx';
import type { ConcernId } from '../report/concernList.ts';

/** 결제 버튼·확인 창을 보여 줘도 되는지 — 시안이거나, 베타가 끝나 실제로 팔 때만 */
/** 약관 링크 — 웹에서는 새 창으로 (결제 확인 창이 닫히지 않게), 토스 웹뷰는 새 창이 없어 같은 화면에서 연다 */
const BLANK = TOSS ? {} : { target: '_blank', rel: 'noreferrer' };

export const CAN_PAY = PAYWALL_DEMO || !BETA_FREE;

/** 잠긴 상세 자리 — 제목(outline)이 있으면 제목마다 흐린 줄, 없으면 흐린 줄만 */
/** '[?월]' 같은 빈칸을 물음표 칸으로 — 답(몇 월인지)은 보여 주지 않고 무엇을 알려 주는지만 */
function Blank({ text }: { text: string }) {
  const parts = text.split(/(\[\?[^\]]*\])/);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('[?') ? (
          <span
            key={i}
            className="mx-0.5 inline-flex h-7 min-w-12 items-center justify-center rounded-md border border-dashed border-accent px-2 align-middle text-label font-bold text-accent tabular-nums"
          >
            ? {p.slice(2, -1)}
          </span>
        ) : (
          p
        ),
      )}
    </>
  );
}

/** 잠긴 리포트가 알려 주는 답 — 빈칸만 보인다 */
function Teaser({ lines }: { lines: string[] }) {
  return (
    <div className="panel mt-6 rounded-xl px-4 py-4">
      <p className="text-label font-semibold text-ink">이 리포트에 들어 있는 답</p>
      <ul className="mt-3 space-y-2.5">
        {lines.map((t) => (
          <li key={t} className="text-ui leading-relaxed text-ink-2">
            <Blank text={t} />
          </li>
        ))}
      </ul>
      {/* 신년운세에는 열두 달 달력이 들어 있다 — 어떤 모양인지만 빈 칸으로 (색·답은 넣지 않는다) */}
      {lines.some((t) => t.includes('기회의 달')) && (
        <div className="mt-5 border-t border-paper-edge pt-4">
          <p className="text-label text-sub">열두 달이 좋은 달 · 보통 · 조심할 달로 칠해진 달력도 들어 있어요.</p>
          <div className="mt-3 grid grid-cols-6 gap-1.5" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} className="flex h-9 items-center justify-center rounded-lg border border-dashed border-accent text-label font-bold text-accent">
                ?
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LockedBlur({ outline }: { outline?: string[] }) {
  if (!outline?.length) return <Veil rows={8} className="mt-8" />;
  return (
    <div className="mt-10 space-y-6">
      {outline.map((t) => (
        <section key={t}>
          <h4 className="text-title3 text-ink">{t}</h4>
          <Veil rows={2} />
        </section>
      ))}
    </div>
  );
}

/** 이 사주의 이용권 + 구매 기록 — 고민 리포트와 궁합·재회가 함께 쓴다. season: 신년운세(올해 운세)를 보는 해 */
export function useUnlock(saju: string, season: SeasonKey) {
  const acct = useAccount();
  notePromoUsed(promoUsed(acct.purchases));
  const promo = promoOn();
  return {
    ...acct,
    ent: entOf(acct.purchases, saju, season),
    /** 할인 코드를 넣은 손님인지 (기간 안 · 아직 안 씀) */
    promo,
    /** 선택지에 할인 코드를 반영한다 — 넣지 않았으면 그대로 */
    deal: (offers: Offer[]) => (promo ? withPromo(offers) : offers),
    /** 결제 — 이미 열렸거나 값이 바뀌었으면 결제하지 않고 까닭을 돌려준다 */
    buy: (o: Offer, id: ConcernId | null, pk?: string, buyer?: Buyer) => acct.pay(purchaseOf(o, saju, id, pk, season.year), season, buyer),
    /** 무료 코드로 고민 하나 열기 */
    coupon: (input: string, id: ConcernId) => acct.coupon(input, id, saju),
    /** 전체 묶음 코드(PASS-)로 고민 4개 · 신년운세 · 카드와 웹툰 열기 */
    pass: (input: string) => acct.coupon(input, 'all', saju, season.year),
  };
}

/** 개발 서버에서만 — 주소에 ?lock=1 을 붙이면 잠긴 모습을 본다 (실제 사이트에서는 무시) */
function previewLocked(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return new URLSearchParams(window.location.search).has('lock');
  } catch {
    return false;
  }
}

/** 결제 확인에서 먼저 보여 주는 결제수단 수 (카드 · 카카오페이 · 네이버페이) */
const MAIN_METHODS = 4;

/**
 * 지금 결제하지 않는 사람을 위한 길 — 사이트 주소를 카카오톡(나와의 채팅·친구)으로 보내 두고 나중에 다시 들어오게 한다.
 * 링크에는 이름·생년월일을 넣지 않는다 (첫 화면 주소만).
 */
export function KeepLater({ label = '카톡으로 보내 두고 나중에 이어 보기' }: { label?: string }) {
  const [msg, setMsg] = useState('');
  if (TOSS) return null;
  const keep = async () => {
    const r = await shareKakao({ title: '명경사주 — 내 풀이 이어 보기', description: '보던 사주 풀이를 나중에 이어 보려고 보내 둔 링크예요.', campaign: 'keep', button: '이어 보기' });
    setMsg(r === 'copied' ? '링크를 복사했어요. 카카오톡 ‘나와의 채팅’에 붙여 넣어 두세요.' : r === 'failed' ? '보내지 못했어요. 주소창의 주소를 직접 보내 주세요.' : '');
  };
  return (
    <div className="text-center" data-keep-later>
      <button type="button" className="link tap text-label" onClick={keep}>
        {label}
      </button>
      <p className="mt-1 text-cap text-sub" aria-live="polite">
        {msg || '링크에 생일은 넣지 않아요. 다른 앱에서 열면 생일을 한 번 더 넣어 주세요.'}
      </p>
    </div>
  );
}

/**
 * 결제해서 연 리포트를 간직하는 길 — 내 카카오톡으로 보내 두기(한 줄 답과 구매 코드) · PDF로 저장(인쇄).
 * 리포트 전체는 메시지에 담기지 않으므로 구매 코드를 함께 보내, 어느 휴대폰에서든 '코드 넣기'로 다시 열 수 있게 한다.
 * 이메일 발송은 하지 않는다 (이메일·생일을 서버로 보내야 해서).
 */
function KeepReport({ id, what, line }: { id: string; what: string; line?: string }) {
  const acct = useAccount();
  const [msg, setMsg] = useState('');
  if (TOSS) return null;
  const code = acct.account?.code;
  const app = inApp();
  // 어느 길로 간직하는지 — 리포트(card)·길(offer)·앱 안 브라우저만 남긴다. 누를 때마다 센다
  const log = (offer: string) => track('share_click', { item: 'keep', offer, card: id, ...(app ? { app } : {}) }, false);
  const toKakao = async () => {
    const r = await shareKakao({
      title: `명경사주 — ${what} 리포트`,
      description: `${line ? `${line} · ` : ''}${code ? `구매 코드 ${code} — 사이트에서 생일을 넣고 ‘코드 넣기’에 넣으면 다시 열려요.` : '결제한 리포트를 다시 보려고 보내 둔 링크예요.'}`,
      campaign: 'keep_report',
      button: '리포트 다시 보기',
    });
    log(r === 'copied' ? 'link' : r === 'failed' ? 'kakao_fail' : r === 'cancelled' ? 'kakao_cancel' : r);
    setMsg(r === 'copied' ? '내용을 복사했어요. 카카오톡 ‘나와의 채팅’에 붙여 넣어 두세요.' : r === 'failed' ? '보내지 못했어요. 구매 코드를 따로 적어 두세요.' : '');
  };
  return (
    <div className="panel no-print mt-12 text-center" data-keep-report>
      <h4 className="text-title3 text-ink">이 리포트 간직하기</h4>
      <p className="mt-1 text-label text-sub">
        카카오톡 ‘나와의 채팅’을 고르면 한 줄 답{code ? '과 구매 코드' : ''}가 내 카톡에 남아요. 전체 내용은 PDF로 저장해 두세요.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className="btn-secondary" onClick={toKakao}>
          카톡으로 보내기
        </button>
        <button
          type="button"
          className="btn-secondary"
          onClick={() => {
            log('pdf');
            window.print();
          }}
        >
          PDF로 저장
        </button>
      </div>
      <p className="mt-2 text-cap text-sub" aria-live="polite">
        {msg || (app ? `${IN_APP_NAME[app]} 안에서는 PDF 저장이 안 열릴 수 있어요. 그럴 땐 다른 브라우저로 열어 주세요. ${externalHint(app)}` : 'PDF 저장은 인쇄 창에서 ‘PDF로 저장’을 고르면 돼요.')}
      </p>
    </div>
  );
}

/** 단계 번호 — 결제 확인을 '1 결제수단 → 2 구매자 정보 → 3 동의'로 읽히게 */
function StepNo({ n }: { n: number }) {
  return (
    <span aria-hidden className="mr-2 inline-flex size-6 items-center justify-center rounded-full bg-accent align-[-0.1em] text-label font-bold text-on-accent">
      {n}
    </span>
  );
}

/** 구매자 정보에서 무엇이 빠졌는지 한 줄로 */
function buyerHint(name: string, digits: string, email: string, nameOnly: boolean): string {
  if (!name.trim()) return '이름을 넣어 주세요.';
  if (nameOnly) return '';
  if (!/^01\d{8,9}$/.test(digits)) return '휴대폰 번호를 숫자만 넣어 주세요. 예) 01012345678';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return '이메일 주소를 확인해 주세요. 예) name@naver.com';
  return '';
}

/** 버튼을 누른 뒤 한 번 더 확인 — 무료는 하나뿐이라 실수로 쓰지 않게, 유료는 금액을 다시 보여 준다 */
function Confirm({
  o,
  what,
  busy,
  onYes,
  onNo,
  onRestore,
  fresh,
}: {
  o: Offer;
  what: string;
  busy: boolean;
  onYes: (buyer?: Buyer) => void;
  onNo: () => void;
  onRestore?: () => void;
  /** 이 화면에 결제 기록이 없는지 — 없으면 '전에 결제한 적 있나요?'를 맨 위에서 묻는다 */ fresh?: boolean;
}) {
  const free = o.kind === 'free' || o.kind === 'partnerFree';
  // 돈이 나가는 결제는 상품·금액 확인과 청약철회 제한(전자상거래법 제17조 제2항 제5호)에 먼저 동의받는다
  const [agree, setAgree] = useState(false);
  const [adult, setAdult] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  // 실제 결제에서는 결제대행사(이니시스)가 구매자 이메일을 필수로 받는다 — 시안에서는 묻지 않는다
  // 지난번에 '이 기기에 기억하기'를 골랐다면 그 값으로 채워 둔다 (다른 고민을 또 살 때 다시 넣지 않게)
  const [saved] = useState(loadBuyer);
  const [email, setEmail] = useState(saved?.email ?? '');
  const [name, setName] = useState(saved?.name ?? '');
  const [phone, setPhone] = useState(saved?.phone ?? '');
  // 지난번에 고른 결제수단이 없으면 맨 앞(카카오페이)을 골라 둔다
  const [method, setMethod] = useState<PayMethod>(saved?.method && PAY_METHODS.some((m) => m.id === saved.method) ? saved.method : PAY_METHODS[0].id);
  // 휴대폰 결제창은 이름만 필수라서 휴대폰 번호·이메일 칸을 숨긴다 (이름만으로 결제사가 받아 주지 않았던 탭에서는 다시 세 칸)
  const [nameOnly] = useState(() => {
    try {
      return payMobile() && sessionStorage.getItem(STORAGE.payFull) === null;
    } catch {
      return payMobile();
    }
  });
  // 이름 한 칸뿐일 때는 다음에 다시 적지 않게 기억하기를 미리 골라 둔다 (풀 수 있다)
  const [keep, setKeep] = useState(!!saved || nameOnly);
  const hintApp = !free && !TOSS && payHintApp() ? inApp() : null;
  // 자주 쓰는 결제수단 셋만 먼저 보여 주고, 나머지는 '다른 결제수단 보기'로 (지난번에 고른 것이 뒤쪽이면 처음부터 펼친다)
  const [more, setMore] = useState(() => PAY_METHODS.findIndex((m) => m.id === saved?.method) >= MAIN_METHODS);
  const needEmail = !free && PAY_LIVE;
  const digits = phone.replace(/\D/g, '');
  const emailOk = name.trim().length > 0 && (nameOnly || (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) && /^01\d{8,9}$/.test(digits)));
  // 숨긴 칸은 지난번에 기억해 둔 값이 온전할 때만 함께 넘긴다 (없으면 이름만)
  const okPhone = /^01\d{8,9}$/.test(digits) ? digits : '';
  const okEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? email.trim() : '';
  // 동의와 구매자 정보가 다 차면 결제 버튼이 화면에 들어오게 옮긴다 (긴 동의 글 아래에 있어 안 보일 때가 많다)
  const ready = free || (agree && adult && privacy && (!needEmail || emailOk));
  const payRef = useRef<HTMLButtonElement>(null);
  const wasReady = useRef(ready);
  useEffect(() => {
    if (ready && !wasReady.current) payRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    wasReady.current = ready;
  }, [ready]);
  return (
    <div className="panel mt-4" role="alertdialog" aria-label="잠금 해제 확인">
      <p className="text-ui font-bold text-ink">
        {o.kind === 'free' ? `‘${what}’ 고민을 무료로 열까요?` : o.kind === 'partnerFree' ? `${what} 상세 리포트를 무료로 열까요?` : `${o.kind === 'all' ? '전체 묶음 ' : ''}${o.cost.toLocaleString('ko-KR')}원을 결제할까요?`}
      </p>
      {!free && o.kind === 'all' && <p className="mt-1 text-label text-ink-2">{what}</p>}
      {fresh && onRestore && !busy && (
        <p className="mt-3 rounded-xl border border-line bg-bg px-4 py-3 text-label text-ink-2" data-pay-history>
          전에 결제한 적 있나요? 다른 휴대폰이나 카카오톡 안에서 샀다면{' '}
          <button type="button" className="link font-semibold" onClick={onRestore}>
            구매 코드로 먼저 불러오기
          </button>
        </p>
      )}
      <p className="mt-1 text-label text-sub">
        {o.kind === 'free'
          ? '무료로는 고민 하나만 열 수 있어요. 다른 고민이 더 궁금하다면 그쪽에 쓰는 게 좋아요.'
          : o.kind === 'partnerFree'
            ? '무료로는 상대 한 명만 열 수 있어요. 더 궁금한 사람이 있다면 그 사람에게 쓰는 게 좋아요.'
            : TOSS
              ? '아래에 동의하면 토스 결제 화면으로 넘어가요.'
              : PAYWALL_DEMO && !PAY_LIVE
              ? '결제 화면으로 넘어가는 자리예요. 시안이라 실제로 결제되지 않고 바로 열려요.'
              : `아래 세 가지만 하면 돼요. 결제수단을 고르고, ${nameOnly ? '이름을 넣고' : '구매자 정보를 넣고'}, 동의하면 결제 화면으로 넘어가요.`}
      </p>
      {hintApp && (
        <div className="mt-4 rounded-xl border border-line bg-bg px-4 py-3 text-label text-ink-2" data-pay-inapp>
          <p>
            {IN_APP_NAME[hintApp]} 안에서는 결제 화면으로 안 넘어갈 때가 있어요. 그럴 땐 다른 브라우저로 열어 주세요. {isIOS() ? externalHint(hintApp) : ''}
          </p>
          {!isIOS() && (
            <button type="button" className="btn-small mt-3" onClick={() => openExternal()}>
              Chrome으로 열기
            </button>
          )}
        </div>
      )}
      {!free && EASY_PAY_READY && !TOSS && (
        <fieldset className="mt-6" data-pay-method>
          <legend className="text-ui font-bold text-ink">
            <StepNo n={1} />
            결제수단을 골라 주세요
          </legend>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {(more ? PAY_METHODS : PAY_METHODS.slice(0, MAIN_METHODS)).map((m) => (
              <label
                key={m.id}
                className={`flex h-14 cursor-pointer items-center justify-center rounded-xl border-2 px-1 text-center text-label leading-tight font-bold transition-colors ${method === m.id ? 'border-accent bg-accent-tint text-accent-strong' : 'border-line bg-bg text-ink-2'}`}
              >
                <input type="radio" name="pay-method" className="sr-only" checked={method === m.id} onChange={() => setMethod(m.id)} />
                {m.label}
              </label>
            ))}
          </div>
          {!more && PAY_METHODS.length > MAIN_METHODS && (
            <button type="button" className="link tap mt-3 text-label" onClick={() => setMore(true)}>
              다른 결제수단 보기 ({PAY_METHODS.slice(MAIN_METHODS)
                .map((m) => m.label)
                .join(' · ')})
            </button>
          )}
        </fieldset>
      )}
      {needEmail && (
        <div className="mt-8">
          <p className="text-ui font-bold text-ink">
            <StepNo n={2} />
            {nameOnly ? '이름을 넣어 주세요' : '구매자 정보를 넣어 주세요'}
          </p>
          <p className="mt-1 text-label text-sub">결제대행사로만 넘어가고, 명경사주 서버에는 저장하지 않아요.</p>
          <label className="mt-3 block">
            <span className="text-label font-semibold text-ink-2">이름</span>
            <input autoComplete="name" className="field mt-1.5" placeholder="예) 김명경" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {!nameOnly && (
            <>
              <label className="mt-3 block">
                <span className="text-label font-semibold text-ink-2">휴대폰 번호</span>
                <input type="tel" inputMode="numeric" autoComplete="tel" className="field mt-1.5" placeholder="예) 01012345678" value={phone} onChange={(e) => setPhone(e.target.value)} />
              </label>
              <label className="mt-3 block">
                <span className="text-label font-semibold text-ink-2">이메일</span>
                <input id="pay-email" type="email" inputMode="email" autoComplete="email" className="field mt-1.5" placeholder="예) name@naver.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
            </>
          )}
          {needEmail && !emailOk && (name || phone || email) && <p className="mt-2 text-label font-semibold text-ink">{buyerHint(name, digits, email, nameOnly)}</p>}
          <label className="mt-4 flex cursor-pointer items-start gap-3 text-label text-ink-2" data-pay-keep>
            <input type="checkbox" className="mt-0.5 size-6 shrink-0 accent-accent" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            <span>
              <b className="text-ink">(선택)</b> 다음에 살 때 다시 넣지 않게 이 휴대폰에만 기억해요.
            </span>
          </label>
          <details className="mt-3 text-cap text-sub">
            <summary className="cursor-pointer font-semibold text-ink-2">이 정보가 왜 필요한가요?</summary>
            <p className="mt-2">
              {nameOnly ? '이름은' : '이름·휴대폰 번호·이메일은'} 결제대행사가 결제 처리와 결제 안내를 위해 꼭 받는 정보예요. 결제대행사에만 넘기고 명경사주 서버에는 저장하지 않아요. 보관은 전자상거래법에 따라 5년이에요.
              입력하지 않으면 결제할 수 없어요. ‘이 휴대폰에만 기억’을 고르면 이 브라우저에만 남고, 체크를 풀고 결제하면 지워져요(
              <a href="#/privacy" {...BLANK} className="underline">
                개인정보처리방침
              </a>
              ).
            </p>
          </details>
        </div>
      )}
      {!free && (
        <div className="mt-8 space-y-3 text-cap text-ink-2" data-pay-agree>
          <p className="text-ui font-bold text-ink">
            <StepNo n={needEmail ? 3 : EASY_PAY_READY && !TOSS ? 2 : 1} />
            동의해 주세요
          </p>
          {/* 한 번에 누를 수 있는 '모두 동의' — 항목은 아래에 하나씩 그대로 보여 주고, 따로 풀 수도 있다 */}
          <label className={`flex cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3.5 text-ui font-bold ${agree && adult && privacy ? 'border-accent bg-accent-tint text-accent-strong' : 'border-line bg-bg text-ink'}`} data-pay-all>
            <input
              type="checkbox"
              className="size-6 shrink-0 accent-accent"
              checked={agree && adult && privacy}
              onChange={(e) => {
                setAgree(e.target.checked);
                setAdult(e.target.checked);
                setPrivacy(e.target.checked);
              }}
            />
            아래 세 가지에 모두 동의해요
          </label>
          {/* 필수 동의는 하나로 묶지 않고 따로 받는다 (만 14세 · 상품과 환불 · 개인정보) */}
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
            <span>
              <b className="text-ink">(필수)</b> 만 14세 이상이에요.
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
            <span>
              <b className="text-ink">(필수)</b> 상품({what})과 금액({o.cost.toLocaleString('ko-KR')}원)을 확인했어요. 디지털 콘텐츠라{' '}
              <b className="text-ink">리포트를 연 뒤에는 단순 변심으로 환불되지 않는다</b>는{' '}
              <a href="#/refund" {...BLANK} className="underline">
                환불 안내
              </a>
              와{' '}
              <a href="#/terms" {...BLANK} className="underline">
                이용약관
              </a>
              에 동의해요.
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3">
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-accent" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} />
            <span>
              <b className="text-ink">(필수)</b> 개인정보 처리에 동의해요. 구매 기록({TOSS ? '토스 주문 번호' : '구매 코드'} · 상품 · 금액 · {TOSS ? '' : '결제 번호 · '}생일로 만든 짧은 사주 구분값,
              궁합·재회는 상대 구분값도)을 결제 확인과 다시 보기를 위해 5년 보관해요.
              {needEmail ? ` 위 ${nameOnly ? '이름은' : '이름·휴대폰 번호·이메일은'} 결제대행사에만 넘기고, 결제대행사가 전자상거래법에 따라 5년 보관해요.` : ''} 이름·생년월일은 보내지 않아요. 동의하지 않으면 결제할 수 없어요(
              <a href="#/privacy" {...BLANK} className="underline">
                개인정보처리방침
              </a>
              ).
            </span>
          </label>
        </div>
      )}
      {!free && !busy && !(agree && adult && privacy && (!needEmail || emailOk)) && (
        <p className="mt-5 text-center text-label text-sub" aria-live="polite">
          {needEmail && !emailOk ? `${nameOnly ? '이름을' : '구매자 정보를'} 넣으면 결제 버튼이 켜져요.` : '동의에 체크하면 결제 버튼이 켜져요.'}
        </p>
      )}
      <div className="mt-4 grid grid-cols-[1fr_2fr] gap-2">
        <button type="button" className="btn-secondary h-14" onClick={onNo} disabled={busy}>
          {free ? '다시 생각할게요' : '취소'}
        </button>
        {/* 한 번 누르면 끝날 때까지 잠근다 — 두 번 눌러 두 번 결제되지 않게 */}
        <button
          type="button"
          ref={payRef}
          className="btn-primary"
          onClick={() => {
            const buyer = needEmail ? { name: name.trim(), phone: nameOnly ? okPhone : digits, email: nameOnly ? okEmail : email.trim(), method } : undefined;
            if (buyer) rememberBuyer(buyer, keep);
            onYes(buyer);
          }}
          disabled={busy || (!free && !(agree && adult && privacy)) || (needEmail && !emailOk)}
          aria-busy={busy}
        >
          {busy ? '결제하는 중…' : free ? '무료로 열기' : `${o.cost.toLocaleString('ko-KR')}원 결제하기`}
        </button>
      </div>
      {onRestore && !fresh && !busy && (
        <button type="button" className="link tap mx-auto mt-3 block text-label" onClick={onRestore}>
          다른 휴대폰이나 카카오톡에서도 산 적 있다면 먼저 불러오기
        </button>
      )}
    </div>
  );
}

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;

/** 결제 확인 창을 열 때 기록을 하나 쌓는다 — 휴대폰 '뒤로 가기'가 창만 닫게. 풀이 창(Sheet) 안에서는 그 창의 기록을 그대로 쓴다 */
/** 전체 묶음으로 열리는 것 — 결제 완료 창에 적는다 */
const ALL_NAMES = '이직·진로, 연애·결혼, 돈, 시험·합격, 신년운세';

function pushPayState() {
  if (!window.history.state?.mgSheet && !window.history.state?.mgPay) window.history.pushState({ mgPay: true }, '');
}
function popPayState() {
  if (window.history.state?.mgPay) window.history.back();
}

/** 코드를 넣은 뒤의 안내 — 합친 건수와 겹쳐 낸 돈, 앞으로 쓸 코드 */
function redeemNote(r: RedeemResult): PayNote {
  const text = [r.merged ? `이 휴대폰에서 산 ${r.merged}건도 같은 코드로 옮겼어요.` : '', r.refund ? `두 곳에서 겹쳐 낸 ${won(r.refund)}은 환불해 드려요.` : ''].filter(Boolean).join(' ');
  return { title: r.merged ? '두 곳의 구매 기록을 합쳤어요.' : '구매 기록을 불러왔어요.', ...(text ? { text } : {}), code: r.code };
}

/** 다른 기기에서 산 기록 불러오기 — 이 기기에서 따로 산 것이 있으면 합친다. open: 처음부터 펼쳐 둘 때 (결제 전 확인에서 왔을 때) */
/** 'FREE-'로 시작하면 무료 코드 — 구매 코드 칸에 함께 받는다 (따로 칸을 두지 않는다: 산 사람이 손해 본 느낌이 들지 않게) */
const isCoupon = (s: string) => /^FREE/.test(s.toUpperCase().replace(/[^0-9A-Z]/g, ''));
/** 'PASS-'로 시작하면 전체 묶음 코드 — 어느 잠금 화면에서 넣어도 된다 */
const isPass = (s: string) => /^PASS/.test(s.toUpperCase().replace(/[^0-9A-Z]/g, ''));
const PASS_MSG: Record<Exclude<CouponResult, { ok: true }>['reason'], string> = {
  owned: '이미 전부 열려 있어요. 코드는 쓰지 않았어요.',
  where: '지금은 이 코드를 쓸 수 없어요. 잠시 뒤 다시 해 주세요. 코드는 쓰지 않았어요.',
  used: '이미 쓴 코드예요.',
  expired: '사용 기간이 지난 코드예요.',
  coupon: '없는 코드예요. PASS-로 시작하는 코드를 다시 확인해 주세요.',
  fail: '잠시 뒤 다시 해 주세요. 코드는 쓰지 않았어요.',
};
const COUPON_MSG: Record<Exclude<CouponResult, { ok: true }>['reason'], string> = {
  owned: '이미 열려 있는 리포트예요. 코드는 쓰지 않았어요.',
  where: '무료 코드는 이직·진로, 연애·결혼, 돈, 시험·합격 리포트에서 쓸 수 있어요. 그 리포트의 잠금 화면에서 넣어 주세요. 코드는 쓰지 않았어요.',
  used: '이미 쓴 코드예요.',
  expired: '사용 기간이 지난 코드예요.',
  coupon: '없는 코드예요. FREE-로 시작하는 코드를 다시 확인해 주세요.',
  fail: '잠시 뒤 다시 해 주세요. 코드는 쓰지 않았어요.',
};

function Redeem({
  onRedeem,
  onDone,
  onCoupon,
  onCouponDone,
  onPass,
  onPassDone,
  onPromo,
  open: start = false,
  onBack,
}: {
  /** 할인 코드를 넣었을 때 */
  onPromo?: () => void;
  onRedeem: (code: string) => Promise<RedeemResult>;
  onDone: (r: RedeemResult) => void;
  onCoupon?: (code: string) => Promise<CouponResult>;
  onCouponDone?: (code: string) => void;
  /** 전체 묶음 코드(PASS-)를 넣었을 때 */
  onPass?: (code: string) => Promise<CouponResult>;
  onPassDone?: (code: string) => void;
  open?: boolean;
  onBack?: () => void;
}) {
  const [open, setOpen] = useState(start);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  if (!open)
    return (
      <button type="button" className="link mx-auto mt-4 block text-label" onClick={() => setOpen(true)}>
        구매 코드나 할인 코드가 있나요? 코드 넣기
      </button>
    );
  return (
    <form
      className="panel mt-4"
      data-redeem
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        // 할인 코드 — 값만 바꾸고 끝 (서버에 보내는 것은 결제할 때)
        const promo = applyPromo(code);
        if (promo !== 'no') {
          if (promo === 'expired') return setMsg('사용 기간이 지난 코드예요.');
          if (promo === 'used') return setMsg('할인 코드는 구매 코드 하나에 한 번만 쓸 수 있어요. 이미 쓰셨어요.');
          setOpen(false);
          setCode('');
          setMsg('');
          return onPromo?.();
        }
        setBusy(true);
        if (isPass(code)) {
          const c = onPass ? await onPass(code) : ({ ok: false, reason: 'where' } as const);
          setBusy(false);
          if (!c.ok) return setMsg(PASS_MSG[c.reason]);
          setOpen(false);
          setCode('');
          setMsg('');
          return onPassDone?.(c.code);
        }
        if (isCoupon(code)) {
          const c = onCoupon ? await onCoupon(code) : ({ ok: false, reason: 'where' } as const);
          setBusy(false);
          if (!c.ok) return setMsg(COUPON_MSG[c.reason]);
          setOpen(false);
          setCode('');
          setMsg('');
          return onCouponDone?.(c.code);
        }
        const r = await onRedeem(code);
        setBusy(false);
        if (!r.ok)
          return setMsg(
            r.reason === 'promo'
              ? '두 코드 모두 할인 코드로 산 기록이 있어 합칠 수 없어요. 고객센터로 알려 주세요.'
              : r.reason === 'busy'
                ? '지금은 확인이 어려워요. 잠시 뒤 다시 해 주세요.'
                : '코드를 찾지 못했어요. MG-로 시작하는 8자리를 다시 확인해 주세요.',
          );
        setOpen(false);
        setCode('');
        setMsg('');
        onDone(r);
      }}
    >
      <label className="block">
        <span className="text-label font-semibold text-ink">구매 코드 · 할인 코드</span>
        <input className="field mt-2 uppercase tracking-wider" value={code} onChange={(e) => setCode(e.target.value)} placeholder="MG-XXXX-XXXX" autoComplete="off" />
      </label>
      <p className="mt-2 text-cap text-sub" hidden={!promoLive()}>
        할인 코드는 넣고 ‘불러오기’를 누르면 아래 구매 버튼의 값이 바로 반으로 바뀌어요.
      </p>
      <p className="mt-1 text-cap text-sub">이 휴대폰에서 따로 산 것이 있어도 사라지지 않아요. 넣은 코드 쪽으로 합치고, 겹쳐 낸 돈이 있으면 환불해 드려요.</p>
      <p className="mt-1 text-cap text-sub">코드를 잃어버렸다면 결제한 날짜와 금액을 고객센터로 알려 주세요. 찾아 드려요.</p>
      {isPass(code) && onPass && (
        <p className="mt-2 rounded-lg bg-subtle px-3 py-2 text-label text-ink" data-pass-hint>
          <b>전체 묶음이 열리는 코드예요.</b> 고민 리포트 4개와 신년운세, 세부 풀이 카드와 웹툰이 열려요. 궁합·재회는 들어 있지 않아요. 한 번 쓰면 끝이에요.
        </p>
      )}
      {msg && <p className="mt-2 text-label font-semibold text-ink">{msg}</p>}
      <button type="submit" className="btn-primary mt-3 w-full" disabled={busy}>
        {isPass(code) && onPass ? '전체 묶음 열기' : '불러오기'}
      </button>
      {/* 코드를 모르는 사람 — 카카오에 이어 둔 적이 있으면 로그인으로 찾는다 */}
      <KakaoLoginBox className="mt-4 border-t border-line pt-4" label="카카오로 로그인해서 찾기" from="restore" />
      {onBack && (
        <button type="button" className="link mx-auto mt-3 block text-label" onClick={onBack}>
          돌아가기
        </button>
      )}
    </form>
  );
}

/** 결제·불러오기 결과 — 결제가 끝나면 그 자리에서 구매 코드를 보여 준다 (잠금이 풀려도 남는다) */
interface PayNote {
  title: string;
  text?: string;
  code?: string;
  /** 결제 이벤트 선물 코드 */
  gift?: string;
}
function PayNotice({ n }: { n: PayNote }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="panel mt-5" role="status" data-pay-notice>
      <p className="text-ui font-bold text-ink">{n.title}</p>
      {n.text && <p className="mt-1 text-label text-ink-2">{n.text}</p>}
      {n.code && (
        <>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="font-mono text-title3 font-bold tracking-wider text-ink select-all">{n.code}</span>
            <button
              type="button"
              className="btn-small shrink-0"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(n.code!);
                  setCopied(true);
                } catch {
                  /* 길게 눌러 복사 */
                }
              }}
            >
              {copied ? '복사됨' : '복사'}
            </button>
          </div>
          <p className="mt-2 text-cap text-sub">내 구매 코드예요. 다른 휴대폰이나 카카오톡 안에서 열 때 이 코드를 넣으면 다시 결제하지 않아도 돼요. 캡처해 두세요.</p>
        </>
      )}
      {n.gift && <GiftBox code={n.gift} />}
    </div>
  );
}

/** 혜택으로 깎인 값이면 — 혜택 이름 · 원래 값 → 낼 값 (첫 결제 혜택 · 할인 코드) */
function PromoLine({ o }: { o: Offer }) {
  if (!o.promo) return null;
  return (
    <p className="mb-2 flex items-center justify-center gap-2 text-label" data-promo-line>
      <span className="tag-pos">{o.promo.name}</span>
      <s className="text-sub tabular-nums">{won(o.promo.was)}</s>
      <span aria-hidden className="text-sub">
        →
      </span>
      <b className="text-ink tabular-nums">{won(o.cost)}</b>
    </p>
  );
}

/** 측정에 남길 선택지 이름 — 첫 결제 혜택은 따로 */
const offerName = (o: Offer) => (o.promo && !o.promo.code ? 'first' : o.kind);

export function Premium({
  id,
  title,
  what,
  items,
  price,
  locked: lockedProp,
  offers,
  fresh = false,
  onTake,
  onRedeem,
  onCoupon,
  onPass,
  outline,
  teaser,
  keep,
  lead = false,
  onSample,
  cards,
  children,
}: {
  /** '카드 전부 열기' 상자로 그린다 — card: 어느 카드에서 봤는지(측정용), lead: 상자 제목 */
  cards?: { card: string; lead: string; year?: { name: string; cost: number; more: number } };
  /** 지어낸 인물의 견본 리포트 열기 — 있으면 결제 버튼 위에 '견본 리포트 먼저 보기'를 둔다 */
  onSample?: () => void;
  /** 그 칸의 맨 위에 올 때 — 위쪽 굵은 선과 여백을 뺀다 (잠긴 고민은 이 칸이 맨 위로 온다) */
  lead?: boolean;
  /** 측정에도 쓰는 이름 — 고민(career…), 궁합(compat), 재회(reunion) */
  id: string;
  title: string;
  /** 확인 문구에 쓰는 이름 (예: 이직·진로) */
  what?: string;
  items: string[];
  /** 정가 안내 (결제 준비 중 문구에만 쓴다) */
  price?: string;
  /** 잠금 여부를 밖에서 정할 때 (이용권 계산) */
  locked?: boolean;
  /** 잠겼을 때 보여 줄 선택지 — 첫째가 주 버튼 */
  offers?: Offer[];
  /** 이 화면(계정)에 결제 기록이 없는지 — 그러면 결제 전에 '전에 결제한 적 있나요?'를 묻는다 */
  fresh?: boolean;
  /** 결제 — 이미 열렸거나 값이 바뀌었으면 결제하지 않고 까닭을 돌려준다 */
  onTake?: (o: Offer, buyer?: Buyer) => Promise<PayResult>;
  /** 다른 기기의 구매 코드로 불러오기 */
  onRedeem?: (code: string) => Promise<RedeemResult>;
  /** 무료 코드로 열기 (3,900원짜리 고민 리포트만) */
  onCoupon?: (code: string) => Promise<CouponResult>;
  /** 전체 묶음 코드(PASS-)로 열기 — 어느 잠금 화면에서든 */
  onPass?: (code: string) => Promise<CouponResult>;
  /** 잠겼을 때 보여 줄 상세의 제목들 — 내용은 흐린 줄로 */
  outline?: string[];
  /** 열린 리포트를 내 카톡으로 보낼 때 함께 보내는 한 줄 답 */
  keep?: string;
  /** 잠겼을 때 '무엇을 알려 주는지' 한 줄씩 — 답 자리는 [?월]처럼 빈칸 */
  teaser?: string[];
  children: ReactNode;
}) {
  const [note, setNote] = useState(false);
  const [asking, setAsking] = useState<Offer | null>(null);
  /** 고른 뒤의 단계 — 금액 확인 (또는 코드로 불러오기). '전에 결제한 적 있나요?'는 따로 막지 않고 확인 창 맨 위에서 묻는다 */
  const [step, setStep] = useState<'confirm' | 'redeem'>('confirm');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<PayNote | null>(null);
  const locked = lockedProp ?? (previewLocked() || !BETA_FREE);
  const pay = CAN_PAY && !!offers?.length && !!onTake;
  /** 구매 코드로 불러오기 — 토스에서는 쓰지 않는다 (토스 계정으로 구분) */
  const redeem = TOSS ? undefined : onRedeem;
  /** 카드 상자는 어느 카드에서 눌렀는지도 남긴다. 고민 리포트는 웹툰 끝·결제 완료 창에서 넘어왔을 때 그 자리를 남긴다 */
  const card = cards?.card ?? viaOf(id);
  const where: FunnelMeta = card ? { card } : {};
  const askingRef = useRef(asking);
  askingRef.current = asking;
  const choose = (o: Offer) => {
    track('pay_click', { item: id, offer: offerName(o), amount: o.cost, ...where });
    setDone(null);
    setAsking(o);
    setStep('confirm');
    pushPayState();
  };
  // 맨 위 '전체 묶음' 카드를 눌러서 왔으면 '전부 구매하기'를 바로 연다 (신년운세 칸에서만)
  useEffect(() => {
    if (id !== 'year') return;
    const go = () => {
      if (!buyAllWanted() || busy) return;
      takeBuyAll();
      // 묶음 확인 창이 열린 채로 카드를 한 번 더 누르면 닫는다 (다른 고민을 볼 수 있게 칸도 접는다 — ResultPage가 듣는다)
      if (asking) {
        if (asking.kind !== 'all') return;
        back();
        window.dispatchEvent(new Event('mg-buy-all-closed'));
        return;
      }
      const all = pay ? offers!.find((o) => o.kind === 'all') : undefined;
      if (!all) return;
      choose(all);
      // 펼쳐진 칸으로 옮겨 간 뒤(ResultPage의 자리 맞춤이 끝난 뒤) 확인 창이 화면 가운데 오게
      window.setTimeout(() => document.querySelector('[data-pay-ask]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 700);
    };
    go();
    window.addEventListener('mg-buy-all', go);
    return () => window.removeEventListener('mg-buy-all', go);
  });
  /** keepState: 결제 완료 창이 이어서 뜰 때 — 쌓아 둔 기록을 그 창이 이어 쓴다 */
  const close = (keepState = false) => {
    askingRef.current = null;
    setAsking(null);
    setStep('confirm');
    if (!keepState) popPayState();
  };
  // 휴대폰 '뒤로 가기'로 확인 창만 닫는다 (결과 화면을 벗어나지 않게). 결제하는 중에는 그대로 둔다
  const busyRef = useRef(busy);
  busyRef.current = busy;
  useEffect(() => {
    const onPop = () => {
      if (!askingRef.current || busyRef.current || window.history.state?.mgPay) return;
      const o = askingRef.current;
      track('pay_back', { item: id, offer: offerName(o), amount: o.cost, ...where }, false);
      setAsking(null);
      setStep('confirm');
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
  /** 결제창을 열기 전에 금액 확인(또는 '전에 결제한 적 있나요?') 창을 닫음 — 결제창을 닫은 것(pay_cancel)과 따로 센다 */
  const back = () => {
    if (asking && !busy) track('pay_back', { item: id, offer: offerName(asking), amount: asking.cost, ...where }, false);
    close();
  };
  // 결제창으로 넘어갔다가 '뒤로'로 돌아와 예전 화면이 그대로 되살아났으면 '결제하는 중…'을 풀어 준다 (lib/payApi.ts의 resumeAbandoned)
  useEffect(() => {
    const free = () => {
      setBusy(false);
      close();
    };
    window.addEventListener('mg-pay-abandoned', free);
    return () => window.removeEventListener('mg-pay-abandoned', free);
  }, []);
  const payNow = async (buyer?: Buyer) => {
    if (!asking || busy) return;
    const o = asking;
    // 확인 창에서 '결제하기'를 눌러 결제창을 여는 순간 — 여기서부터 결제 완료까지 어디서 끊기는지 본다
    if (o.cost > 0) track('pay_open', { item: id, offer: offerName(o), amount: o.cost, ...(buyer?.method ? { method: buyer.method } : {}), ...where }, false);
    setBusy(true);
    // 시안에서는 흉내 서버가 바로 확인한다. 실제로는 결제 확인 서버가 최신 기록으로 다시 본 뒤에만 승인한다
    const r = await onTake!(o, buyer).catch(() => null);
    setBusy(false);
    close(!!r && r.ok && !TOSS);
    if (!r) {
      track('pay_fail', { item: id, offer: offerName(o), amount: o.cost, ...where }, false);
      return setDone({ title: '결제를 마치지 못했어요.', text: '잠시 뒤 다시 해 주세요.' });
    }
    // 결제창을 닫았거나 결제가 안 된 경우를 따로 센다 (이미 산 것·금액 바뀜은 세지 않는다)
    if (!r.ok && (r.reason === 'cancel' || r.reason === 'fail'))
      track(r.reason === 'cancel' ? 'pay_cancel' : 'pay_fail', { item: id, offer: offerName(o), amount: o.cost, ...(buyer?.method ? { method: buyer.method } : {}), ...(r.why ? { why: r.why } : {}), ...where }, false);
    if (r.ok) {
      track('paid', { item: id, offer: offerName(o), amount: o.cost, ...(buyer?.method ? { method: buyer.method } : {}), ...where }, false);
      if (TOSS) return setDone({ title: '결제됐어요.', text: '바로 아래에서 볼 수 있어요.' });
      showPurchaseCode(r.code, undefined, r.gift, !cards && !o.promo?.code, !!cards, cards ? '세부 풀이 카드와 웹툰' : o.kind === 'all' ? ALL_NAMES : (what ?? title));
      return setDone({
        title: '결제됐어요.',
        code: r.code,
        gift: r.gift,
        ...(o.promo?.code ? { text: `${PROMO.name}로 ${o.promo.was.toLocaleString('ko-KR')}원짜리를 ${o.cost.toLocaleString('ko-KR')}원에 샀어요.` } : {}),
      });
    }
    setDone(
      r.reason === 'owned'
        ? { title: '이미 결제한 리포트예요.', text: TOSS ? '그래서 다시 결제하지 않았어요.' : '그래서 다시 결제하지 않았어요. 결제창에서 결제가 됐다면 자동으로 취소돼요.' }
        : r.reason === 'price'
          ? { title: '금액이 바뀌었어요.', text: '다른 화면에서 결제한 것이 반영됐어요. 아래에서 다시 골라 주세요.' }
          : r.reason === 'cancel'
            ? { title: '결제를 하지 않았어요.', text: `결제창을 닫아서 돈이 나가지 않았어요.${r.detail ? ` (${r.detail})` : ''}` }
            : {
                title: '결제를 마치지 못했어요.',
                text: `돈이 나갔는데 열리지 않았다면 ${TOSS ? '' : '구매 코드와 '}결제 시각을 고객센터로 알려 주세요. 확인 뒤 열어 드리거나 환불해 드려요.${r.detail ? ` (${r.detail})` : ''}`,
              },
    );
  };
  const restored = (r: RedeemResult) => {
    close();
    setDone(redeemNote(r));
  };
  const passDone = (code: string) => {
    close(true);
    showPurchaseCode(code, '코드로 열었어요', undefined, false, false, `${ALL_NAMES}, 세부 풀이 카드와 웹툰`);
    setDone({ title: '전체 묶음을 코드로 열었어요.', text: '고민 리포트 4개와 신년운세, 세부 풀이 카드와 웹툰이 열렸어요.', code });
  };
  const promoDone = () => {
    close();
    setDone({ title: `${PROMO.name}를 넣었어요.`, text: `전체 묶음 값이 반으로 바뀌었어요. 하나씩 살 때와 궁합·재회는 정가예요. 결제 한 건에만 쓸 수 있고, ${PROMO.untilLabel}까지예요.` });
  };
  // 상세(또는 잠금 화면)의 제목이 화면에 들어오면 한 번 센다 — 무료로 열려 있으면 '상세까지 봄', 잠겼으면 '가격 화면 봄'
  const head = useRef<HTMLHeadingElement>(null);
  const firstCost = pay ? offers![0].cost : undefined;
  useEffect(() => {
    const el = head.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (es) => {
        if (!es.some((x) => x.isIntersecting)) return;
        track(locked ? 'lock_view' : 'detail_view', { item: id, ...(locked && firstCost !== undefined ? { amount: firstCost } : {}), ...(card ? { card } : {}) });
        io.disconnect();
      },
      { threshold: 0.6 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [id, locked, firstCost, card]);
  const status = locked ? '잠금 해제하면 볼 수 있어요' : lockedProp === false ? '열려 있어요' : `${price ? `정가 ${price} · ` : ''}결제 준비 중이라 지금은 무료로 열려 있어요`;
  // 카드 전부 열기 — 가린 자리(회색 줄) 사이에 상자 하나. 가린 글은 화면에 넣지 않는다
  if (cards) {
    if (!locked) return <>{children}</>;
    return (
      <section className="mt-8" aria-label={title} data-premium={id} data-cards-gate={cards.card}>
        <Veil rows={3} className="" />
        {done && <PayNotice n={done} />}
        {pay && asking ? (
          <div data-pay-ask>
            {step === 'redeem' && redeem ? (
              <Redeem onPromo={promoDone} open onRedeem={redeem} onPass={TOSS ? undefined : onPass} onPassDone={passDone} onDone={restored} onBack={() => setStep('confirm')} />
            ) : (
              <Confirm o={asking} what={what ?? title} busy={busy} onNo={back} onYes={payNow} fresh={fresh} onRestore={redeem ? () => setStep('redeem') : undefined} />
            )}
          </div>
        ) : (
          <div className="panel mt-6 text-center">
            <h3 ref={head} className="text-title3 text-ink">
              {cards.lead}
            </h3>
            {pay ? (
              <>
                <div className="mt-4">
                  <PromoLine o={offers![0]} />
                </div>
                <button type="button" className="btn-primary w-full" onClick={() => choose(offers![0])} data-cards-buy>
                  {offers![0].label}
                </button>
                <p className="mt-2.5 text-cap leading-relaxed text-sub" data-pay-facts>
                  결제하면 바로 열려요 · 결제일부터 1년 동안 다시 볼 수 있어요 · 연 뒤에는 단순 변심으로 환불되지 않아요
                </p>
                {/* 보조 선택지 — 지금 있는 신년운세 구매로 잇는다 (새 상품이 아니다). 버튼 안에 실제로 낼 금액을 함께 적는다 */}
                {cards.year && (
                  <div className="mt-4" data-cards-year>
                    <button
                      type="button"
                      className="w-full rounded-2xl bg-fill px-4 py-3 text-center active:scale-[0.98]"
                      onClick={() => window.dispatchEvent(new CustomEvent('mg-open-concern', { detail: { id: 'year', via: 'cards_box_year' } }))}
                    >
                      <span className="block text-ui font-semibold text-ink">
                        {won(cards.year.more)}만 더하면 {cards.year.name}까지
                      </span>
                      <span className="mt-0.5 block text-label text-ink-2">모두 {won(cards.year.cost)} 결제</span>
                    </button>
                    <p className="mt-1.5 text-cap text-sub">카드 6장과 웹툰도 함께 열려요</p>
                  </div>
                )}
              </>
            ) : (
              <p className="mt-2 text-label text-sub">결제는 준비 중이에요. 조금만 기다려 주세요.</p>
            )}
            {pay && redeem && (
              <div className="mt-3 text-left">
                <Redeem onPromo={promoDone} onRedeem={redeem} onPass={TOSS ? undefined : onPass} onPassDone={passDone} onDone={restored} />
              </div>
            )}
          </div>
        )}
        {/* 상자 밖의 조용한 두 길 — 고민 리포트나 궁합을 사면 카드도 함께 열린다 (lib/entitlements.ts의 cards) · 나중에 이어 보기 */}
        {pay && !asking && (
          <div className="mt-4 space-y-1 text-center">
            <p className="text-cap text-sub">고민 리포트나 궁합을 사도 카드가 함께 열려요.</p>
            <button type="button" className="link tap text-label" onClick={() => window.dispatchEvent(new CustomEvent('mg-open-concern', { detail: 'match' }))} data-cards-to-match>
              궁합부터 볼래요
            </button>
            <KeepLater />
          </div>
        )}
        <Veil rows={5} className="mt-6" />
      </section>
    );
  }
  return (
    <section className={lead ? '' : 'mt-14 border-t-2 border-ink pt-5'} aria-label={title} data-premium={id}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="tag">상세 리포트</span>
        <span className="text-cap text-sub">{status}</span>
      </div>
      <h3 ref={head} className="mt-3 text-title2 text-ink">
        {title}
      </h3>
      {locked ? (
        <div className="mt-5">
          {!outline?.length && (
            <ul className="space-y-2">
              {items.map((t) => (
                <li key={t} className="flex gap-2.5 text-ui text-ink-2">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                  {t}
                </li>
              ))}
            </ul>
          )}
          {/* 무엇을 알게 되는지(빈칸) → 결제 버튼 → 들어 있는 내용의 제목들 순서 — 궁금할 때 바로 살 수 있게 버튼을 위에 둔다 */}
          {teaser?.length ? <Teaser lines={teaser} /> : null}
          {done && <PayNotice n={done} />}
          {pay ? (
            asking ? (
              <div data-pay-ask>
                {step === 'redeem' && redeem ? (
                  <Redeem
                    open
                    onRedeem={redeem}
                    onPass={TOSS ? undefined : onPass}
                    onPassDone={passDone}
                    onCoupon={onCoupon}
                    onCouponDone={(code) => (showPurchaseCode(code, '코드로 열었어요'), setDone({ title: '코드로 열었어요.', code }))}
                    onDone={restored}
                    onBack={() => setStep('confirm')}
                  />
                ) : (
                  <Confirm
                    o={asking}
                    what={asking.kind === 'all' ? '전체 묶음 — 고민 리포트 4개와 신년운세, 세부 풀이 카드와 웹툰' : (what ?? title)}
                    busy={busy}
                    onNo={back}
                    onYes={payNow}
                    fresh={fresh}
                    onRestore={redeem ? () => setStep('redeem') : undefined}
                  />
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {/* 견본은 결제 버튼 위에 — 값을 보기 전에 어떤 리포트인지 먼저 확인할 수 있게. 결제 버튼보다 조용한 테두리 줄로 둔다 */}
                {onSample && (
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-field-edge px-4 py-3 text-left active:bg-fill"
                    onClick={onSample}
                    data-sample-open
                  >
                    <span>
                      <span className="block text-ui font-semibold text-ink">견본 리포트 먼저 보기</span>
                      <span className="mt-0.5 block text-cap text-sub">지어낸 인물 ‘김명경’의 같은 리포트를 끝까지 볼 수 있어요</span>
                    </span>
                    <span aria-hidden className="text-title3 text-sub">
                      ›
                    </span>
                  </button>
                )}
                {offers!.map((o, i) => (
                  <div key={o.label}>
                    <PromoLine o={o} />
                    <button type="button" className={`${i === 0 ? 'btn-primary' : 'btn-secondary'} w-full`} onClick={() => choose(o)}>
                      {o.label}
                    </button>
                    {o.note && <p className="mt-1.5 text-center text-cap text-sub">{o.note}</p>}
                  </div>
                ))}
                {offers!.some((o) => o.kind === 'all') && offers!.some((o) => o.kind === 'one') && (
                  <p className="text-center text-cap text-ink-2" data-bundle-first>
                    하나를 먼저 사면 전체 묶음은 살 수 없고, 나머지는 하나씩 사야 해요.
                  </p>
                )}
                <p className="text-center text-cap leading-relaxed text-sub" data-pay-facts>
                  결제하면 이 자리에서 바로 열려요 · 결제일부터 1년 동안 다시 볼 수 있어요 · 연 뒤에는 단순 변심으로 환불되지 않아요
                </p>
                <KeepLater />
                {redeem && (
                  <Redeem
                    onPromo={promoDone}
                    onRedeem={redeem}
                    onPass={TOSS ? undefined : onPass}
                    onPassDone={passDone}
                    onCoupon={onCoupon}
                    onCouponDone={(code) => (showPurchaseCode(code, '코드로 열었어요'), setDone({ title: '코드로 열었어요.', code }))}
                    onDone={restored}
                  />
                )}
              </div>
            )
          ) : (
            <>
              <button type="button" className="btn-primary mt-4 w-full" onClick={() => setNote(true)}>
                잠금 해제하기
              </button>
              {note && <p className="mt-2 text-label font-semibold text-accent">결제는 준비 중이에요. 조금만 기다려 주세요.</p>}
            </>
          )}
          <LockedBlur outline={outline} />
        </div>
      ) : (
        <>
          {done && <PayNotice n={done} />}
          <div className="mt-6 space-y-12">{children}</div>
          {/* 돈을 내고 연 리포트에만 — 결제 전 무료로 열려 있던 때(lockedProp 없음)에는 두지 않는다 */}
          {lockedProp === false && CAN_PAY && <KeepReport id={id} what={what ?? title} line={keep} />}
        </>
      )}
    </section>
  );
}
