-- 카드 전부 열기(2,900원) — 구매 기록에 새 종류(kind 'cards', item 'cards')를 받는다.
-- 이미 있는 기록은 바뀌지 않는다 (허용 값만 하나씩 더한다).
alter table public.pay_purchases drop constraint if exists pay_purchases_kind_check;
alter table public.pay_purchases add constraint pay_purchases_kind_check check (kind in ('one', 'all', 'partner', 'free', 'cards'));
alter table public.pay_purchases drop constraint if exists pay_purchases_item_check;
alter table public.pay_purchases add constraint pay_purchases_item_check check (item in ('career', 'love', 'money', 'exam', 'year', 'match', 'cards'));
