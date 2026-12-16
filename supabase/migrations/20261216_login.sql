-- 카카오 로그인(2026-12-16) — 카카오 계정에 구매 코드를 이어 두는 표와, 손님이 따로 동의하고 저장한 '내 사주' 표.
-- uid는 카카오 회원 번호를 함수 비밀값(LOGIN_SECRET)으로 바꾼 값이라 이 표만으로는 누구인지 알 수 없다.
-- data는 결과 주소(#/r?…)를 같은 비밀값으로 암호화한 글자다. 둘 다 결제 확인 함수(service_role)만 쓴다.
create table if not exists public.pay_logins (
  uid text primary key,
  code text not null references public.pay_accounts (code),
  created_at timestamptz not null default now()
);
create table if not exists public.pay_profiles (
  uid text primary key references public.pay_logins (uid) on delete cascade,
  data text not null,
  updated_at timestamptz not null default now()
);
alter table public.pay_logins enable row level security;
alter table public.pay_profiles enable row level security;
revoke all on public.pay_logins, public.pay_profiles from anon, authenticated, public;
-- 결제 확인 함수(service_role)가 읽고 쓸 수 있게 — 이 프로젝트는 새 표에 권한이 저절로 붙지 않는다 (빠뜨리면 함수가 db 403을 받는다)
grant select, insert, update, delete on public.pay_logins, public.pay_profiles to service_role;
