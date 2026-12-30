-- void_purchase.test.sql — a lot entered twice comes off the shed, and a lot
-- that fed a plot does not.
--
-- The farm recorded one purchase of urea three times. Voiding is the cure,
-- and the dangerous half of it is the lot that looks like a repeat but has
-- stock drawn from it: voiding that would drop 250 kg out of the shed while
-- the plots it fed kept their costs, and nothing on screen would say why.

\set ON_ERROR_STOP on
set client_min_messages to notice;

begin;

insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c0000000-0000-0000-0000-00000000000a', id, 'pineapple', 'growing',
       date '2026-01-10'
from plots where code = '1';

insert into input_purchases
  (id, date, input_type, quantity, unit, unit_cost_centavos, total_centavos, supplier)
values
  ('a0000000-0000-0000-0000-000000000001', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000, 'great deals'),
  ('a0000000-0000-0000-0000-000000000002', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000, null),
  ('a0000000-0000-0000-0000-000000000003', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000, null);

insert into input_draws (id, purchase_id, cycle_id, date, quantity, reason)
values ('d0000000-0000-0000-0000-000000000001',
        'a0000000-0000-0000-0000-000000000001',
        'c0000000-0000-0000-0000-00000000000a', date '2026-11-06', 27, 'applied');

do $$
declare left_on_hand numeric;
begin
  -- The repeat: nothing ever came out of it.
  update input_purchases
  set voided_at = now(), void_reason = 'Entered twice.'
  where id = 'a0000000-0000-0000-0000-000000000002';
  raise notice 'ok  a lot nothing was drawn from can be taken off the shed';

  begin
    update input_purchases
    set voided_at = now(), void_reason = 'Entered twice.'
    where id = 'a0000000-0000-0000-0000-000000000001';
    raise exception 'TEST FAILED: a lot that fed a plot was voided';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
    raise notice 'ok  a lot stock was drawn from cannot be voided';
  end;

  begin
    update input_purchases set voided_at = now()
    where id = 'a0000000-0000-0000-0000-000000000003';
    raise exception 'TEST FAILED: a void with no reason was allowed';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
    raise notice 'ok  a void has to say why';
  end;

  -- What the shed holds afterwards: the surviving lot, less what it fed.
  select sum(p.quantity) - coalesce(sum(d.drawn), 0) into left_on_hand
  from input_purchases p
  left join (
    select purchase_id, sum(quantity) as drawn from input_draws group by purchase_id
  ) d on d.purchase_id = p.id
  where p.input_type = 'urea' and p.voided_at is null;

  -- The third lot is still standing: this counts what survives the void.
  if left_on_hand <> 473 then
    raise exception 'TEST FAILED: expected 473 kg on hand, found %', left_on_hand;
  end if;
  raise notice 'ok  the voided lot leaves the stock figure, the draws do not';
end $$;

-- ---------------------------------------------------------------------------
-- Which of a group of repeats survives
-- ---------------------------------------------------------------------------
-- 0043 ran before this data existed, so the choosing is repeated here, as
-- kilos.test.sql does. The lot that fed a plot must be the one left standing:
-- its draws point at it and they are real work.

do $$
declare
  doomed uuid[];
begin
  update input_purchases set voided_at = null, void_reason = null
  where input_type = 'urea';

  select coalesce(array_agg(id), '{}') into doomed
  from (
    select p.id,
           row_number() over (
             partition by p.input_type, p.date, p.quantity, p.unit_cost_centavos
             order by
               (exists (select 1 from input_draws d where d.purchase_id = p.id)) desc,
               (p.supplier is not null) desc,
               p.created_at,
               p.id
           ) as copy
    from input_purchases p
    where p.input_type = 'urea' and p.voided_at is null
  ) ranked
  where copy > 1;

  if array_length(doomed, 1) <> 2 then
    raise exception 'TEST FAILED: expected 2 repeats, found %',
      coalesce(array_length(doomed, 1), 0);
  end if;
  if 'a0000000-0000-0000-0000-000000000001' = any(doomed) then
    raise exception 'TEST FAILED: the lot that fed a plot was marked a repeat';
  end if;
  raise notice 'ok  the lot that fed a plot is the one kept';
end $$;

rollback;
