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

-- ---------------------------------------------------------------------------
-- A repeated lot that has since been drawn from
-- ---------------------------------------------------------------------------
-- The shape that stopped the first run. Since Use inputs started drawing
-- oldest-first, a second copy of a repeated purchase can have real draws
-- against it. Any correction written against these rules must take off what
-- it safely can, leave that one standing, and above all not raise — a
-- correction to a few rows taking the schema down with it is what made the
-- first attempt expensive.

begin;

insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c0000000-0000-0000-0000-00000000000b', id, 'pineapple', 'growing',
       date '2026-01-10'
from plots where code = '2';

insert into input_purchases
  (id, date, input_type, quantity, unit, unit_cost_centavos, total_centavos)
values
  ('b1000000-0000-0000-0000-000000000001', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000),
  ('b1000000-0000-0000-0000-000000000002', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000),
  ('b1000000-0000-0000-0000-000000000003', date '2026-11-05', 'urea',
   250, 'kg', 4400, 1100000);

insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
values
  ('b1000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-00000000000b', date '2026-11-06', 200, 'applied'),
  ('b1000000-0000-0000-0000-000000000002',
   'c0000000-0000-0000-0000-00000000000b', date '2026-12-20', 27, 'applied');

do $$
declare
  repeat_lot record;
  voided     int := 0;
  held_back  text[] := '{}';
  still_live int;
begin
  for repeat_lot in
    select p.id,
           p.date,
           row_number() over (
             partition by p.input_type, p.date, p.quantity, p.unit_cost_centavos
             order by
               coalesce((select sum(d.quantity) from input_draws d
                         where d.purchase_id = p.id), 0) desc,
               (p.supplier is not null) desc,
               p.created_at,
               p.id
           ) as copy,
           coalesce((select sum(d.quantity) from input_draws d
                     where d.purchase_id = p.id), 0) as drawn
    from input_purchases p
    where p.input_type = 'urea'
      and p.date = date '2026-11-05'
      and p.quantity = 250
      and p.voided_at is null
    order by copy
  loop
    if repeat_lot.copy = 1 then continue; end if;
    if repeat_lot.drawn > 0 then
      held_back := held_back || repeat_lot.id::text;
      continue;
    end if;
    update input_purchases
    set voided_at = now(), void_reason = 'Entered twice.'
    where id = repeat_lot.id;
    voided := voided + 1;
  end loop;

  if voided <> 1 then
    raise exception 'TEST FAILED: expected 1 lot voided, got %', voided;
  end if;
  raise notice 'ok  the repeat nothing was drawn from still comes off';

  if array_length(held_back, 1) <> 1 then
    raise exception 'TEST FAILED: expected 1 lot held back, got %',
      coalesce(array_length(held_back, 1), 0);
  end if;
  raise notice 'ok  the repeat that has been drawn from is left standing, not forced';

  -- The one with the most drawn from it is the one kept, so no recorded use
  -- is ever orphaned by this.
  select count(*) into still_live from input_purchases
  where id = 'b1000000-0000-0000-0000-000000000001' and voided_at is null;
  if still_live <> 1 then
    raise exception 'TEST FAILED: the lot with the most drawn from it was voided';
  end if;
  raise notice 'ok  the lot with the most drawn from it is the one kept';
end $$;

rollback;

-- ---------------------------------------------------------------------------
-- Taking a draw back
-- ---------------------------------------------------------------------------
-- A round written down twice has to be correctable, and correcting it has to
-- put the stock back: otherwise the lot stays full in the eyes of the rule
-- that stops it going negative, and the next real draw is refused.

begin;

-- The balance rule is a deferred constraint trigger, so inside one
-- transaction it would not fire until commit. These checks are about the
-- moment of the insert, so it is made immediate here.
set constraints all immediate;

insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c0000000-0000-0000-0000-00000000000c', id, 'pineapple', 'growing',
       date '2026-01-10'
from plots where code = '3';

insert into input_purchases
  (id, date, input_type, quantity, unit, unit_cost_centavos, total_centavos)
values
  ('b2000000-0000-0000-0000-000000000001', date '2026-11-05', 'urea',
   100, 'kg', 4400, 440000);

insert into input_draws (id, purchase_id, cycle_id, date, quantity, reason)
values
  ('d2000000-0000-0000-0000-000000000001',
   'b2000000-0000-0000-0000-000000000001',
   'c0000000-0000-0000-0000-00000000000c', date '2026-11-06', 100, 'applied');

do $$
declare drawn numeric;
begin
  begin
    insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
    values ('b2000000-0000-0000-0000-000000000001',
            'c0000000-0000-0000-0000-00000000000c', date '2026-11-07', 10, 'applied');
    raise exception 'TEST FAILED: the lot gave out more than it held';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
    raise notice 'ok  a full lot still refuses one more kilo';
  end;

  update input_draws
  set voided_at = now(), void_reason = 'Written down twice.'
  where id = 'd2000000-0000-0000-0000-000000000001';
  raise notice 'ok  a draw can be taken back';

  select coalesce(sum(quantity), 0) into drawn from input_draws
  where purchase_id = 'b2000000-0000-0000-0000-000000000001' and voided_at is null;
  if drawn <> 0 then
    raise exception 'TEST FAILED: the voided draw still counts as drawn, got %', drawn;
  end if;

  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('b2000000-0000-0000-0000-000000000001',
          'c0000000-0000-0000-0000-00000000000c', date '2026-11-07', 100, 'applied');
  raise notice 'ok  the stock it held is back in the shed';

  -- And the lot itself: a draw that was taken back must not go on blocking
  -- the correction of a lot that was entered twice.
  update input_draws set voided_at = now(), void_reason = 'Written down twice.'
  where purchase_id = 'b2000000-0000-0000-0000-000000000001';
  update input_purchases set voided_at = now(), void_reason = 'Entered twice.'
  where id = 'b2000000-0000-0000-0000-000000000001';
  raise notice 'ok  a lot whose draws were all taken back can be voided too';

  begin
    update input_draws set voided_at = now()
    where id = 'd2000000-0000-0000-0000-000000000001' and voided_at is null;
    -- Already void above, so this changes nothing; prove the rule separately.
    insert into input_draws (id, purchase_id, cycle_id, date, quantity, reason)
    values ('d2000000-0000-0000-0000-000000000002',
            'b2000000-0000-0000-0000-000000000001',
            'c0000000-0000-0000-0000-00000000000c', date '2026-11-08', 1, 'applied');
    update input_draws set voided_at = now()
    where id = 'd2000000-0000-0000-0000-000000000002';
    raise exception 'TEST FAILED: a take-back with no reason was allowed';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
    raise notice 'ok  taking a draw back has to say why';
  end;
end $$;

rollback;
