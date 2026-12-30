-- The urea correction of 30 December, run against the shed it was written for.
--
-- 0046 names no row ids. It finds its rows by what they are — the plot, the
-- day the fertiliser went on, the evening it was typed — because ids read off
-- a screen are the easiest thing in this whole business to get wrong. That
-- makes it worth proving, on a shed built to look like the real one, that it
-- finds exactly the rows Jamie confirmed and nothing beside them.

begin;

-- The two plots, and a cycle on each.
insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c7000000-0000-0000-0000-000000000007', id, 'pineapple', 'growing',
       date '2026-01-09'
from plots where code = '7';

insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c2300000-0000-0000-0000-000000000023', id, 'pineapple', 'growing',
       date '2026-01-01'
from plots where code = '23';

insert into plant_count_observations (cycle_id, date, count)
values ('c2300000-0000-0000-0000-000000000023', date '2026-11-01', 18000);

-- Six lots of urea: three dated 5 November, one 5 December, two 29 December,
-- every one 250 kg at ₱44. Only the second 5 November lot records a supplier.
insert into input_purchases
  (id, date, input_type, quantity, unit, unit_cost_centavos, total_centavos, supplier)
values
  ('a1000000-0000-0000-0000-000000000001', date '2026-11-05', 'urea', 250, 'kg', 4400, 1100000, null),
  ('a1000000-0000-0000-0000-000000000002', date '2026-11-05', 'urea', 250, 'kg', 4400, 1100000, 'great deals'),
  ('a1000000-0000-0000-0000-000000000003', date '2026-11-05', 'urea', 250, 'kg', 4400, 1100000, null),
  ('a1000000-0000-0000-0000-000000000004', date '2026-12-05', 'urea', 250, 'kg', 4400, 1100000, null),
  ('a1000000-0000-0000-0000-000000000005', date '2026-12-29', 'urea', 250, 'kg', 4400, 1100000, null),
  ('a1000000-0000-0000-0000-000000000006', date '2026-12-29', 'urea', 250, 'kg', 4400, 1100000, null);

-- The other inputs of those two rounds.
insert into input_purchases
  (id, date, input_type, quantity, unit, unit_cost_centavos, total_centavos)
values
  ('a2000000-0000-0000-0000-000000000001', date '2026-11-05', 'iron_sulfate', 100, 'kg', 3000, 300000),
  ('a2000000-0000-0000-0000-000000000002', date '2026-11-05', 'zinc_sulfate', 100, 'kg', 6500, 650000),
  ('a2000000-0000-0000-0000-000000000003', date '2026-11-05', 'epsom',        100, 'kg', 2400, 240000),
  ('a2000000-0000-0000-0000-000000000004', date '2026-11-05', 'fert_0_0_60',  100, 'kg', 4300, 430000);

-- Lot 5 is drawn to exactly 250: the round written up twice, the second half
-- of the 21 December application, and the rest of the month's work.
insert into input_draws (id, purchase_id, cycle_id, date, quantity, created_at, dose_note)
values
  ('d0000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000005',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 55.900,
   timestamptz '2026-12-29 19:39:36+07', '25,000 plants at 40g'),
  ('d0000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000005',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 4.198,
   timestamptz '2026-12-30 17:55:11+07', 'may part 2 pa to'),
  ('d0000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000005',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-10', 189.902,
   timestamptz '2026-12-29 16:00:00+07', 'the rest of the month');

-- The rest of the repeated set, and the rest of the set that is kept.
insert into input_draws (id, purchase_id, cycle_id, date, quantity, created_at, dose_note)
values
  ('d1000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 4.940,
   timestamptz '2026-12-29 19:39:48+07', '25,000 plants at 40g'),
  ('d1000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000002',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 0.298,
   timestamptz '2026-12-29 19:40:08+07', '25,000 plants at 40g'),
  ('d1000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000003',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 11.220,
   timestamptz '2026-12-29 19:40:22+07', '25,000 plants at 40g'),
  ('d2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000004',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 8.660,
   timestamptz '2026-12-30 18:04:00+07', '25,000 plants at 40g'),
  ('d2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000003',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 12.820,
   timestamptz '2026-12-30 18:04:11+07', '25,000 plants at 40g');

-- Lot 6, the repeat: the second half of 21 December, and the 2 December round
-- that was really plot 23's.
insert into input_draws (id, purchase_id, cycle_id, date, quantity, created_at, dose_note)
values
  ('d3000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000006',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-21', 56.632,
   timestamptz '2026-12-30 18:03:38+07', 'ito yung part 2'),
  ('d3000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000006',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-02', 19.540,
   timestamptz '2026-12-30 18:06:15+07', '25,000 plants at 40g'),
  ('d3000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000004',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-02', 2.620,
   timestamptz '2026-12-30 18:06:29+07', '25,000 plants at 40g'),
  ('d3000000-0000-0000-0000-000000000004', 'a2000000-0000-0000-0000-000000000003',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-02', 3.880,
   timestamptz '2026-12-30 18:06:39+07', '25,000 plants at 40g'),
  ('d3000000-0000-0000-0000-000000000005', 'a2000000-0000-0000-0000-000000000001',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-02', 1.490,
   timestamptz '2026-12-30 18:06:50+07', '25,000 plants at 40g'),
  ('d3000000-0000-0000-0000-000000000006', 'a2000000-0000-0000-0000-000000000002',
   'c7000000-0000-0000-0000-000000000007', date '2026-12-02', 0.090,
   timestamptz '2026-12-30 18:07:05+07', '25,000 plants at 40g');

-- The three small rounds of 14 December, on three other plots, which are
-- correct as they stand and have to come through untouched.
insert into crop_cycles (id, plot_id, crop, status, date_started)
select 'c1900000-0000-0000-0000-000000000019', id, 'pineapple', 'growing',
       date '2026-01-05'
from plots where code = '19';

insert into input_draws (id, purchase_id, cycle_id, date, quantity, created_at, dose_note)
values
  ('d4000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000006',
   'c1900000-0000-0000-0000-000000000019', date '2026-12-14', 4.613,
   timestamptz '2026-12-30 18:10:00+07', 'block 19'),
  ('d4000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000006',
   'c1900000-0000-0000-0000-000000000019', date '2026-12-14', 4.613,
   timestamptz '2026-12-30 18:11:00+07', 'block 20'),
  ('d4000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000006',
   'c1900000-0000-0000-0000-000000000019', date '2026-12-14', 4.613,
   timestamptz '2026-12-30 18:12:00+07', 'block 21');

-- The mixing and equipment prepping of 2 December, split between plot 7 and
-- another plot. Only plot 7's share is in question.
insert into expenses (id, date, category, activity, activity_other_note,
                      attribution, amount_centavos, note)
values ('e0000000-0000-0000-0000-000000000001', date '2026-12-02', 'Labor', 'other',
        'Mixing and equipment prepping', 'split', 150000,
        'Mixing (weighing ang organzing) and equipment prepping');

insert into expense_allocations (expense_id, plot_id, cycle_id, amount_centavos)
select 'e0000000-0000-0000-0000-000000000001', id,
       'c7000000-0000-0000-0000-000000000007', 100000
from plots where code = '7';

insert into expense_allocations (expense_id, plot_id, amount_centavos)
select 'e0000000-0000-0000-0000-000000000001', id, 50000
from plots where code = '1';

\i supabase/migrations/0046_urea_corrections.sql

do $$
declare
  n        integer;
  total    numeric(14,3);
  moved    integer;
  plot23   uuid;
begin
  select id into plot23 from plots where code = '23';

  -- The four of the repeated round, and only those four.
  select count(*) into n from input_draws
  where id in ('d0000000-0000-0000-0000-000000000001',
               'd1000000-0000-0000-0000-000000000001',
               'd1000000-0000-0000-0000-000000000002',
               'd1000000-0000-0000-0000-000000000003')
    and voided_at is not null;
  if n <> 4 then
    raise exception 'TEST FAILED: expected the 4 repeated rows voided, got %', n;
  end if;
  raise notice 'ok  the round written up twice comes off once';

  select count(*) into n from input_draws
  where id in ('d0000000-0000-0000-0000-000000000002',
               'd2000000-0000-0000-0000-000000000001',
               'd2000000-0000-0000-0000-000000000002',
               'd3000000-0000-0000-0000-000000000001')
    and voided_at is null;
  if n <> 4 then
    raise exception 'TEST FAILED: the round that was kept lost % of its 4 rows', 4 - n;
  end if;
  raise notice 'ok  the round that was really done is left alone';

  -- The 2 December work, and its cost, now belong to plot 23.
  select count(*) into n from input_draws
  where cycle_id = 'c2300000-0000-0000-0000-000000000023' and date = date '2026-12-02';
  if n <> 5 then
    raise exception 'TEST FAILED: plot 23 has % of the 5 rows of 2 December', n;
  end if;
  raise notice 'ok  the 2 December round is charged to the plot that got it';

  select count(*) into n from input_draws
  where cycle_id = 'c2300000-0000-0000-0000-000000000023'
    and dose_note like '%25,000%';
  if n <> 0 then
    raise exception 'TEST FAILED: % moved rows still quote plot 7''s plant count', n;
  end if;
  raise notice 'ok  the dose note stops quoting the wrong plot''s plant count';

  select count(*), sum(amount_centavos) into moved, total
  from expense_allocations where expense_id = 'e0000000-0000-0000-0000-000000000001';
  if total <> 150000 then
    raise exception 'TEST FAILED: the cost of 2 December now totals %, not 150000', total;
  end if;
  if not exists (select 1 from expense_allocations
                 where expense_id = 'e0000000-0000-0000-0000-000000000001'
                   and plot_id = plot23 and amount_centavos = 100000) then
    raise exception 'TEST FAILED: plot 23 did not get the share of the 2 December cost';
  end if;
  raise notice 'ok  the labour of that day follows the work, and the cost still adds up';

  -- Four lots off, two left, and nothing hanging off a voided lot.
  select count(*) into n from input_purchases
  where input_type = 'urea' and voided_at is null;
  if n <> 2 then
    raise exception 'TEST FAILED: % urea lots left standing, expected 2', n;
  end if;
  raise notice 'ok  only the two real purchases are left in the shed';

  if exists (
    select 1 from input_draws d join input_purchases p on p.id = d.purchase_id
    where p.input_type = 'urea' and p.voided_at is not null and d.voided_at is null
  ) then
    raise exception 'TEST FAILED: live draws are hanging off a voided lot';
  end if;
  raise notice 'ok  no recorded use is left hanging off a lot that came off';

  -- And the figure Jamie is checking against the shed.
  select sum(p.quantity) - coalesce((
           select sum(d.quantity) from input_draws d
           join input_purchases dp on dp.id = d.purchase_id
           where dp.input_type = 'urea' and d.voided_at is null and dp.voided_at is null
         ), 0)
  into total
  from input_purchases p where p.input_type = 'urea' and p.voided_at is null;
  if total <> 215.889 then
    raise exception 'TEST FAILED: urea remaining is % kg, expected 215.889', total;
  end if;
  raise notice 'ok  the shed reads 215.889 kg of urea';

  select count(*) into n from input_draws
  where id::text like 'd4000000%' and voided_at is null
    and cycle_id = 'c1900000-0000-0000-0000-000000000019';
  if n <> 3 then
    raise exception 'TEST FAILED: the three rounds of 14 December did not survive, % left', n;
  end if;
  raise notice 'ok  the rounds that were right are not touched';
end $$;

-- Run twice, change once.
\i supabase/migrations/0046_urea_corrections.sql

do $$
declare n integer;
begin
  select count(*) into n from input_purchases
  where input_type = 'urea' and voided_at is null;
  if n <> 2 then
    raise exception 'TEST FAILED: a second run changed the shed, % lots left', n;
  end if;
  raise notice 'ok  running it twice does nothing the second time';
end $$;

rollback;
