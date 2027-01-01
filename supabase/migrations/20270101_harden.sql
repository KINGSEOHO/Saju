-- 2027-01-01 결제 서버 보강 — Supabase SQL Editor에 붙여 넣고 Run (여러 번 돌려도 같다)
-- 순서: 이 파일을 먼저 돌리고 → 결제 확인 함수('Deploy payment function')를 올린다.
--   함수를 먼저 올려도 결제는 된다: 횟수 제한이 세지 못해 막지 않고 보내고(함수 기록에 'rate limit not counting'),
--   무료 코드의 '이미 쓴 코드·기간 지남' 안내가 '없는 코드'로만 나온다. 이 파일을 돌리면 바로 제대로 돈다.
-- 이미 있는 기록은 바뀌지 않는다 (표 하나, 함수 둘, 색인 하나를 더한다).

-- 1) 횟수 제한 — 같은 곳(IP)에서 10분 동안 부른 횟수. IP는 저장하지 않는다:
--    key는 함수 비밀값·묶음 이름·구간·IP를 섞은 SHA-256의 앞 32자라 이 표만으로는 IP를 알 수 없고, 구간이 바뀌면 같은 IP도 다른 값이 된다.
create table if not exists public.pay_rate (
  key text not null check (key ~ '^[0-9a-f]{32}$'),
  win bigint not null,
  n integer not null default 0,
  primary key (key, win)
);
alter table public.pay_rate enable row level security;
-- 정책을 두지 않는다 → 사이트의 공개 키로는 읽기·쓰기가 막히고, 결제 확인 함수(service_role)만 쓴다
revoke all on public.pay_rate from anon, authenticated, public;
grant select, insert, update, delete on public.pay_rate to service_role;

-- 횟수를 하나 올리고 올린 뒤의 값을 돌려준다 (한 문장이라 동시에 불러도 빠지지 않는다).
-- 가끔(50번에 한 번쯤) 한 시간 넘게 지난 줄을 지워서 표가 저절로 작게 유지된다.
create or replace function public.pay_hit(p_key text, p_win bigint) returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  insert into pay_rate (key, win, n) values (p_key, p_win, 1)
  on conflict (key, win) do update set n = pay_rate.n + 1
  returning n into v;
  if v = 1 and random() < 0.02 then
    delete from pay_rate where win < p_win - 6;
  end if;
  return v;
end $$;
revoke all on function public.pay_hit(text, bigint) from public, anon, authenticated;
grant execute on function public.pay_hit(text, bigint) to service_role;

-- 2) 청소 — 결제창을 열기만 하고 끝내지 않은 주문(ready)은 하루가 지나면 지운다. 횟수 표의 지난 줄도 함께.
--    주문은 만든 지 3시간 안에 결제된 것만 받으므로(ORDER_TTL) 하루 지난 ready 주문은 더 쓸 일이 없다.
--    (아주 드물게 돈은 나갔는데 화면·웹훅 확인이 하루 넘게 오지 않은 결제가 있으면 주문이 지워져 저절로 기록되지 않는다.
--     그런 결제는 포트원 콘솔에 '결제됨'으로 남아 있으니 고객센터에서 결제 번호로 확인해 환불하거나 열어 준다.)
--    손으로 돌릴 때: select public.pay_cleanup();
--    날마다 저절로 돌리려면(Database → Extensions에서 pg_cron을 켠 뒤 한 번만):
--      select cron.schedule('pay-cleanup', '17 19 * * *', $$select public.pay_cleanup()$$);
create or replace function public.pay_cleanup() returns integer
language plpgsql security definer set search_path = public as $$
declare v integer;
begin
  delete from pay_orders where status = 'ready' and created_at < now() - interval '1 day';
  get diagnostics v = row_count;
  delete from pay_rate where win < floor(extract(epoch from now()) * 1000 / 600000)::bigint - 6;
  return v;
end $$;
revoke all on function public.pay_cleanup() from public, anon, authenticated;
grant execute on function public.pay_cleanup() to service_role;

-- 3) 할인 코드는 구매 코드 하나에 한 건 — 표에서도 지킨다 (코드를 나눠 산 뒤 합치거나, 동시에 두 번 결제해도 두 건이 되지 않게).
--    이미 두 건인 구매 코드가 있으면 색인을 만들지 않고 알려 준다 (그 기록을 확인한 뒤 다시 돌린다). 함수는 색인이 없어도 합치기 전에 스스로 막는다.
do $$
begin
  if exists (select 1 from public.pay_purchases where promo is not null group by code having count(*) > 1) then
    raise notice 'pay_purchases: 할인 코드 결제가 두 건 이상인 구매 코드가 있어 색인(pay_purchases_one_promo)을 만들지 않았어요. 확인한 뒤 다시 돌려 주세요.';
  else
    create unique index if not exists pay_purchases_one_promo on public.pay_purchases (code) where promo is not null;
  end if;
end $$;

-- 환불(포트원 콘솔에서 취소)은 표를 바꾸지 않는다 — pay_purchases.refunded를 낸 돈까지 올리고 pay_orders.status를 'cancelled'로 바꿀 뿐이다.
