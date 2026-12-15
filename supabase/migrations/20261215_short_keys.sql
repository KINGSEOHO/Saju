-- 2026-12-15 사주 구분값을 짧은 값(256칸, k00~kff)으로 바꾼다.
-- 예전 값(생일 글자의 32비트 FNV-1a를 36진수로)은 날짜를 모두 대입하면 생일을 되찾을 수 있었다 — 궁합 상대 값도 같았다.
-- 셈은 src/lib/entitlements.ts의 shortKey와 같다: 36진수 → 32비트 → 네 바이트를 XOR로 접어 아래 8비트.
-- 순서: 결제 확인 함수(새 셈)를 먼저 올리고 사이트를 올린 다음에 이 파일을 돌린다 (예전 함수는 짧은 값을 같은 사람으로 보지 못한다).
create or replace function pg_temp.mg_short(t text) returns text language sql immutable as $$
  select case
    when t ~ '^k[0-9a-f]{2}$' then t
    when t ~ '^[0-9a-z]{1,7}$' then (
      select case when x.h <= 4294967295 then 'k' || lpad(to_hex((x.h # (x.h >> 8) # (x.h >> 16) # (x.h >> 24)) & 255), 2, '0') else t end
      from (
        select sum((strpos('0123456789abcdefghijklmnopqrstuvwxyz', substr(t, i, 1)) - 1)::numeric * power(36::numeric, length(t) - i))::bigint as h
        from generate_series(1, length(t)) as i
      ) x
    )
    else t
  end
$$;

create or replace function pg_temp.mg_short_target(t text) returns text language sql immutable as $$
  select string_agg(pg_temp.mg_short(u.part), '>' order by u.n) from unnest(string_to_array(t, '>')) with ordinality as u(part, n)
$$;

update public.pay_purchases set target = pg_temp.mg_short_target(target) where target is distinct from pg_temp.mg_short_target(target);

update public.pay_orders
set purchase = jsonb_set(purchase, '{target}', to_jsonb(pg_temp.mg_short_target(purchase ->> 'target')))
where purchase ? 'target' and (purchase ->> 'target') is distinct from pg_temp.mg_short_target(purchase ->> 'target');
