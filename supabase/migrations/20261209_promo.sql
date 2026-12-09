-- 할인 코드(MG50) — 할인 코드로 산 결제에 그 코드를 적어 둔다 (구매 코드 하나에 한 건만 할인하려고).
-- 이미 있는 기록은 바뀌지 않는다 (빈 열 하나를 더한다).
alter table public.pay_purchases add column if not exists promo text;
