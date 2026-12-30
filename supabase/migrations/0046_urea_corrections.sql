-- 0046_urea_corrections.sql — the urea book, put straight.
--
-- Four things went wrong at once and they have to be undone together.
--
-- 1. Six lots of urea stand in the shed, each 250 kg at ₱11,000. Jamie says
--    only two of those purchases were ever made: one on 5 November and one on
--    29 December. The other four are the same sacks written down again —
--    1,000 kg the farm has never had.
--
-- 2. Plot 7's round of 21 December was written up twice. The set entered on
--    29 December is the incomplete one — no potash in it — and the set
--    entered on 30 December is the real write-up. The first set comes off.
--
-- 3. The fertiliser recorded against Plot 7 on 2 December was Plot 23's. The
--    sacks did leave the shed, so nothing is voided; the work moves to the
--    plot that got it, and so does the cost.
--
-- 4. With all that done, two lots still carry draws that belong to lots being
--    kept, and a lot with draws cannot be voided. Those draws move first.
--
-- This file changes rows and creates nothing. It carries no schema, so when
-- a check below fails and the whole thing rolls back, it leaves the database
-- exactly as it found it — which is the lesson of 0043, where a failing row
-- correction took the column the app needed down with it.
--
-- Every step counts what it touched and raises if the count is not what
-- Jamie confirmed. A half-done correction to a ledger is worse than none.

do $$
declare
  keep_nov  uuid;   -- the 5 November purchase that is real
  keep_dec  uuid;   -- the 29 December purchase that is real
  drop_dec  uuid;   -- the 29 December repeat, to be emptied and voided
  plot7     uuid;
  plot23    uuid;
  cycle7    uuid;
  cycle23   uuid;
  alloc     record;
  mate      uuid;
  moved_costs integer := 0;
  plants23  integer;
  n         integer;
  spare     numeric(14,3);
begin
  -- -------------------------------------------------------------------------
  -- Is this the shed we are talking about?
  -- -------------------------------------------------------------------------
  -- Checked before anything is touched, and answered by doing nothing. A
  -- correction written for named rows has no business running against a
  -- database that does not hold them — a fresh one, a test one, or this one
  -- the second time round. It says so and stops, rather than raising, because
  -- `supabase db push` applies every file in order and a correction has no
  -- right to block a later one.

  if (select count(*) from input_purchases
      where input_type = 'urea' and voided_at is null
        and date in (date '2026-11-05', date '2026-12-05', date '2026-12-29')) <> 6
  then
    raise notice '0046: the six urea lots are not there; nothing to correct';
    return;
  end if;

  -- -------------------------------------------------------------------------
  -- The lots
  -- -------------------------------------------------------------------------
  -- Kept: the 5 November lot that records a supplier, and the 29 December lot
  -- that fed the farm all month. Both are the fullest record of their day.

  select id into keep_nov from input_purchases
  where input_type = 'urea' and date = date '2026-11-05' and voided_at is null
  order by (supplier is not null) desc, created_at
  limit 1;

  select id into keep_dec from input_purchases p
  where p.input_type = 'urea' and p.date = date '2026-12-29' and p.voided_at is null
  order by (select coalesce(sum(d.quantity), 0) from input_draws d
            where d.purchase_id = p.id and d.voided_at is null) desc,
           p.created_at
  limit 1;

  select id into drop_dec from input_purchases
  where input_type = 'urea' and date = date '2026-12-29' and voided_at is null
    and id <> keep_dec;

  if keep_nov is null or keep_dec is null or drop_dec is null then
    raise exception
      'the urea lots are not the six expected: keep_nov %, keep_dec %, drop_dec %',
      keep_nov, keep_dec, drop_dec;
  end if;

  -- -------------------------------------------------------------------------
  -- 1. Plot 7, 21 December: the set written up twice
  -- -------------------------------------------------------------------------
  -- Named by what they are, not by id: the plot, the day they were applied,
  -- and the evening they were typed. Jamie read these four rows off the
  -- screen and confirmed them.

  select pl.id, c.id into plot7, cycle7
  from plots pl
  join crop_cycles c on c.plot_id = pl.id
  join input_draws d on d.cycle_id = c.id
  where pl.code = '7' and d.date = date '2026-12-21'
  limit 1;

  if cycle7 is null then
    raise exception 'no cycle on plot 7 carries the draws of 21 December';
  end if;

  update input_draws
  set voided_at = now(),
      void_reason = 'Plot 7''s round of 21 December was written up twice. '
                    'This is the first, incomplete set; the set entered the '
                    'next evening is the one kept.'
  where cycle_id = cycle7
    and date = date '2026-12-21'
    and voided_at is null
    and created_at < timestamptz '2026-12-30 00:00:00+07';
  get diagnostics n = row_count;
  if n <> 4 then
    raise exception 'expected 4 rows of the repeated 21 December set, found %', n;
  end if;
  raise notice 'voided % rows of the repeated 21 December round', n;

  -- -------------------------------------------------------------------------
  -- 2. The 2 December work belongs to Plot 23
  -- -------------------------------------------------------------------------
  -- Moved, not voided: the fertiliser did leave the shed. The dose note goes
  -- with it, because every one of these rows quotes Plot 7's 25,000 plants,
  -- and a note that names the wrong plot's count would outlive the mistake.

  select c.id, pl.id into cycle23, plot23
  from crop_cycles c join plots pl on pl.id = c.plot_id
  where pl.code = '23'
    and (c.date_started is null or c.date_started <= date '2026-12-02')
    and (c.date_closed is null or c.date_closed >= date '2026-12-02')
  order by c.date_started desc nulls last
  limit 1;

  if cycle23 is null then
    raise exception 'no cycle was open on plot 23 on 2 December, so the work has nowhere to go';
  end if;

  select pc.count into plants23
  from plant_count_observations pc
  where pc.cycle_id = cycle23
  order by pc.date desc
  limit 1;

  update input_draws
  set cycle_id = cycle23,
      dose_note = case
        when plants23 is null then 'Moved from plot 7; this was plot 23''s round.'
        else format('%s plants, moved from plot 7', to_char(plants23, 'FM999,999'))
      end
  where cycle_id = cycle7
    and date = date '2026-12-02'
    and voided_at is null;
  get diagnostics n = row_count;
  if n <> 5 then
    raise exception 'expected 5 rows of the 2 December round, found %', n;
  end if;
  raise notice 'moved % rows of 2 December from plot 7 to plot 23', n;

  -- -------------------------------------------------------------------------
  -- 2b. The labour of that day moves with the work
  -- -------------------------------------------------------------------------
  -- One cost on 2 December, mixing and equipment prepping, is booked to
  -- plot 7. Jamie says it was plot 23's. Only plot 7's share moves: the cost
  -- may be split across other plots, and their shares are not in question.
  --
  -- A plot can hold only one share of a cost, so if plot 23 already has one,
  -- the two are added and plot 7's row goes. Either way the cost's own total
  -- is untouched, which is what keeps the books balanced.

  for alloc in
    select ea.id, ea.expense_id, ea.amount_centavos
    from expense_allocations ea
    join expenses e on e.id = ea.expense_id
    where ea.plot_id = plot7
      and e.date = date '2026-12-02'
      and e.voided_at is null
  loop
    select id into mate from expense_allocations
    where expense_id = alloc.expense_id and plot_id = plot23;

    if mate is null then
      update expense_allocations
      set plot_id = plot23, cycle_id = cycle23
      where id = alloc.id;
    else
      update expense_allocations
      set amount_centavos = amount_centavos + alloc.amount_centavos,
          cycle_id = cycle23
      where id = mate;
      delete from expense_allocations where id = alloc.id;
    end if;
    moved_costs := moved_costs + 1;
  end loop;

  if moved_costs <> 1 then
    raise exception 'expected 1 cost on plot 7 dated 2 December, found %', moved_costs;
  end if;
  raise notice 'moved % cost of 2 December from plot 7 to plot 23', moved_costs;

  -- -------------------------------------------------------------------------
  -- 3. Empty the repeated 29 December lot
  -- -------------------------------------------------------------------------
  -- Its draws are real; only the lot they hang off is. They go to the kept
  -- 29 December lot as far as it has room — the voided set above left room —
  -- and the rest to the 5 November lot, which is in truth where any draw
  -- dated before 29 December came from, since no other stock existed then.

  select p.quantity - coalesce(sum(d.quantity), 0) into spare
  from input_purchases p
  left join input_draws d on d.purchase_id = p.id and d.voided_at is null
  where p.id = keep_dec
  group by p.quantity;

  n := 0;
  for alloc in
    select id, quantity from input_draws
    where purchase_id = drop_dec and voided_at is null
    order by date, created_at
  loop
    if alloc.quantity <= spare then
      update input_draws set purchase_id = keep_dec where id = alloc.id;
      spare := spare - alloc.quantity;
    else
      update input_draws set purchase_id = keep_nov where id = alloc.id;
    end if;
    n := n + 1;
  end loop;
  raise notice 'moved % draws off the repeated 29 December lot', n;

  if exists (select 1 from input_draws
             where purchase_id = drop_dec and voided_at is null) then
    raise exception 'the repeated 29 December lot still carries draws';
  end if;

  -- -------------------------------------------------------------------------
  -- 4. The four lots that were never bought
  -- -------------------------------------------------------------------------

  update input_purchases
  set voided_at = now(),
      void_reason = 'The same purchase written down more than once. Only '
                    '5 November and 29 December were real.'
  where input_type = 'urea'
    and voided_at is null
    and id not in (keep_nov, keep_dec);
  get diagnostics n = row_count;
  if n <> 4 then
    raise exception 'expected 4 repeated urea lots, found %', n;
  end if;
  raise notice 'voided % repeated urea lots', n;

  -- -------------------------------------------------------------------------
  -- What the shed should now say
  -- -------------------------------------------------------------------------

  select sum(p.quantity) - coalesce((
           select sum(d.quantity) from input_draws d
           join input_purchases dp on dp.id = d.purchase_id
           where dp.input_type = 'urea' and d.voided_at is null
             and dp.voided_at is null
         ), 0)
  into spare
  from input_purchases p
  where p.input_type = 'urea' and p.voided_at is null;
  raise notice 'urea remaining: % kg', spare;
end $$;
