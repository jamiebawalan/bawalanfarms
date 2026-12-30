-- rules.test.sql — proves the database refuses the things that corrupted the
-- old spreadsheet. Run with: ./scripts/db-test.sh

\set ON_ERROR_STOP on
set client_min_messages to notice;

create or replace function assert_rejects(stmt text, label text)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
    -- Deferred constraint triggers only fire at commit, so force them now.
    set constraints all immediate;
    raise exception 'TEST FAILED: % was accepted but should have been rejected', label;
  exception
    when others then
      if sqlerrm like 'TEST FAILED%' then raise; end if;
      raise notice 'ok  %', label;
  end;
  set constraints all deferred;
end;
$$;

create or replace function assert_accepts(stmt text, label text)
returns void language plpgsql as $$
begin
  execute stmt;
  set constraints all immediate;
  raise notice 'ok  %', label;
  set constraints all deferred;
end;
$$;

begin;
set constraints all deferred;

-- Fixtures ------------------------------------------------------------------
insert into app_users (email, role, display_name)
  values ('owner@example.com','owner','Owner');

create temp table ids as
select
  (select id from plots where code = '1')  as plot1,
  (select id from plots where code = '2')  as plot2,
  (select id from plots where code = '3')  as plot3;

insert into crop_cycles (id, plot_id, crop, status, date_started, date_planted)
select '11111111-1111-1111-1111-111111111111', plot1, 'pineapple', 'growing',
       date '2024-01-10', date '2024-02-01' from ids;

-- 1. One live cycle per plot ------------------------------------------------
select assert_rejects($$
  insert into crop_cycles (plot_id, crop, status, date_started)
  select plot1, 'peanut', 'land_prep', current_date from ids $$,
  'a plot cannot carry two live cycles');

-- 2. ...but one planned cycle may queue behind it (peanuts out, pineapple in)
select assert_accepts($$
  insert into crop_cycles (plot_id, crop, status)
  select plot1, 'pineapple', 'planned' from ids $$,
  'a planned cycle may queue behind a live one');

select assert_rejects($$
  insert into crop_cycles (plot_id, crop, status)
  select plot1, 'corn', 'planned' from ids $$,
  'only one planned cycle may queue per plot');

-- 3. Expense attribution shapes ---------------------------------------------
select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution, amount_centavos)
    values (current_date, 'Labor', 'deweed', 'direct', 50000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 25000 from e, ids i
  union all select e.id, i.plot2, 25000 from e, ids i $$,
  'a direct expense cannot name two plots');

select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution, amount_centavos)
    values (current_date, 'Labor', 'deweed', 'split', 50000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 50000 from e, ids i $$,
  'a split expense cannot name only one plot');

select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution, amount_centavos)
    values (current_date, 'Labor', 'deweed', 'split', 50000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 20000 from e, ids i
  union all select e.id, i.plot2, 20000 from e, ids i $$,
  'a split must add up to the amount entered, to the centavo');

select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution, farm_wide_reason, amount_centavos)
    values (current_date, 'Machines', 'barang', 'farm_wide', 'vehicle', 50000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 50000 from e, ids i $$,
  'a farm-wide expense cannot name plots');

-- 4. Rule 5: blank plot is not an accident state -----------------------------
select assert_rejects($$
  insert into expenses (date, category, activity, attribution, amount_centavos)
  values (current_date, 'Machines', 'barang', 'farm_wide', 50000) $$,
  'farm-wide demands a stated reason');

-- 5. Rule 2: the vocabulary escape hatch demands a note ----------------------
select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution, amount_centavos)
    values (current_date, 'Miscellaneous', 'other', 'direct', 50000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 50000 from e, ids i $$,
  '"other" activity demands a note');

-- 6. Rule 7: amounts are computed, never typed twice -------------------------
select assert_rejects($$
  with e as (
    insert into expenses (date, category, activity, attribution,
                          unit_price_centavos, quantity, amount_centavos)
    values (current_date, 'Labor', 'deweed', 'direct', 45000, 3, 100000) returning id)
  insert into expense_allocations (expense_id, plot_id, amount_centavos)
  select e.id, i.plot1, 100000 from e, ids i $$,
  'amount must equal unit price x quantity');

-- 7. Rule 6: nine rows in the old book were dated a year late -----------------
select assert_rejects($$
  insert into expenses (date, category, activity, attribution, farm_wide_reason, amount_centavos)
  values (current_date + 400, 'Machines', 'barang', 'farm_wide', 'vehicle', 50000) $$,
  'a date a year out is refused at the storage layer');

-- 8. Labour mode belongs to labour only --------------------------------------
select assert_rejects($$
  insert into expenses (date, category, activity, attribution, farm_wide_reason,
                        labour_mode, amount_centavos)
  values (current_date, 'Machines', 'diesel', 'farm_wide', 'vehicle', 'daily', 50000) $$,
  'labour mode cannot attach to a non-labour cost');

-- 9. Input stock cannot go negative ------------------------------------------
insert into input_purchases (id, date, input_type, quantity, unit,
                             unit_cost_centavos, total_centavos, supplier)
values ('22222222-2222-2222-2222-222222222222', date '2024-03-01', 'fert_21_0_0',
        250, 'sack', 110000, 27500000, 'Bulk lot');

select assert_accepts($$
  insert into input_draws (purchase_id, cycle_id, date, quantity)
  values ('22222222-2222-2222-2222-222222222222',
          '11111111-1111-1111-1111-111111111111', date '2024-03-05', 209) $$,
  'drawing 209 of 250 sacks is allowed');

select assert_rejects($$
  insert into input_draws (purchase_id, cycle_id, date, quantity)
  values ('22222222-2222-2222-2222-222222222222',
          '11111111-1111-1111-1111-111111111111', date '2024-03-06', 42) $$,
  'drawing 42 more from a lot holding 41 is refused');

-- 10. Closing a cycle freezes its ledger --------------------------------------
insert into crop_cycles (id, plot_id, crop, status, date_started, date_closed)
select '33333333-3333-3333-3333-333333333333', plot2, 'peanut', 'closed',
       date '2023-01-01', date '2023-08-01' from ids;

select assert_rejects($$
  insert into harvests (cycle_id, date) values
    ('33333333-3333-3333-3333-333333333333', current_date) $$,
  'a closed cycle accepts no new harvest');

-- ...unless the historical import is running, which must backdate onto
-- cycles that closed years ago.
select set_config('farm.importing', 'on', true);
select assert_accepts($$
  insert into harvests (cycle_id, date) values
    ('33333333-3333-3333-3333-333333333333', date '2023-07-01') $$,
  'the import may write onto a closed cycle');
select set_config('farm.importing', 'off', true);

-- 11. cycle_for_plot_on picks the cycle live on that date ---------------------
do $$
declare got uuid;
begin
  select cycle_for_plot_on((select plot1 from ids), date '2024-06-01') into got;
  if got is distinct from '11111111-1111-1111-1111-111111111111' then
    raise exception 'TEST FAILED: expected the growing cycle, got %', got;
  end if;
  select cycle_for_plot_on((select plot2 from ids), date '2023-05-01') into got;
  if got is distinct from '33333333-3333-3333-3333-333333333333' then
    raise exception 'TEST FAILED: expected the closed 2023 cycle, got %', got;
  end if;
  -- After that cycle closed, the plot carried nothing.
  select cycle_for_plot_on((select plot2 from ids), date '2023-12-01') into got;
  if got is not null then
    raise exception 'TEST FAILED: expected no cycle, got %', got;
  end if;
  raise notice 'ok  cycle_for_plot_on resolves the cycle live on a given date';
end $$;

-- 12. plot_area_on respects effective dating ----------------------------------
do $$
declare a numeric;
begin
  -- 6364.30, the traced boundary from 0018. The 7056 this used to assert was
  -- the pre-survey figure, and the test was not updated when 0016 corrected
  -- the areas and 0018 traced them — so it has been failing, and stopping
  -- this whole suite on its first error, ever since.
  select plot_area_on((select plot1 from ids), current_date) into a;
  if a <> 6364.30 then raise exception 'TEST FAILED: plot 1 area was %', a; end if;
  -- The coffee plot has no surveyed area yet, and must report that honestly
  -- rather than defaulting to zero and silently skewing every split.
  select plot_area_on((select id from plots where code='27'), current_date) into a;
  if a is not null then raise exception 'TEST FAILED: coffee area was %', a; end if;
  raise notice 'ok  areas are effective-dated, and an unsurveyed plot reads null';
end $$;

-- 13. A good expense still gets through ---------------------------------------
select assert_accepts($$
  with e as (
    insert into expenses (date, category, activity, attribution, labour_mode,
                          unit_price_centavos, quantity, amount_centavos)
    values (current_date, 'Labor', 'deweed', 'split', 'daily', 45000, 4, 180000)
    returning id)
  insert into expense_allocations (expense_id, plot_id, cycle_id, amount_centavos)
  select e.id, i.plot1, '11111111-1111-1111-1111-111111111111'::uuid, 100000 from e, ids i
  union all select e.id, i.plot3, null::uuid, 80000 from e, ids i $$,
  'a well-formed split expense saves');

-- 14. save_expense: one call, one transaction ---------------------------------
select assert_accepts($$
  select save_expense(jsonb_build_object(
    'id', '44444444-4444-4444-4444-444444444444',
    'date', current_date::text,
    'category', 'Labor',
    'activity', 'deweed',
    'attribution', 'direct',
    'labour_mode', 'daily',
    'unit_price_centavos', 45000,
    'quantity', 4,
    'amount_centavos', 180000,
    'allocations', jsonb_build_array(
      jsonb_build_object('plot_id', (select plot1 from ids)::text,
                         'amount_centavos', 180000))
  )) $$,
  'save_expense writes an expense and its allocation together');

do $$
declare got uuid;
begin
  -- The cycle was never named, so it has to have been derived from the plot
  -- and the date. This is what lets him log a cost without thinking about
  -- cycles at all.
  select cycle_id into got from expense_allocations
   where expense_id = '44444444-4444-4444-4444-444444444444';
  if got is distinct from '11111111-1111-1111-1111-111111111111' then
    raise exception 'TEST FAILED: cycle was not derived, got %', got;
  end if;
  raise notice 'ok  save_expense derives the cycle from the plot and the date';
end $$;

do $$
declare n int;
begin
  -- Replaying a queued write must not double it up.
  perform save_expense(jsonb_build_object(
    'id', '44444444-4444-4444-4444-444444444444',
    'date', current_date::text, 'category', 'Labor', 'activity', 'deweed',
    'attribution', 'direct', 'amount_centavos', 180000,
    'allocations', jsonb_build_array(
      jsonb_build_object('plot_id', (select plot1 from ids)::text,
                         'amount_centavos', 180000))));
  select count(*) into n from expenses where id = '44444444-4444-4444-4444-444444444444';
  if n <> 1 then raise exception 'TEST FAILED: replay created % rows', n; end if;
  select count(*) into n from expense_allocations
   where expense_id = '44444444-4444-4444-4444-444444444444';
  if n <> 1 then raise exception 'TEST FAILED: replay created % allocations', n; end if;
  raise notice 'ok  replaying a queued write is a no-op, not a duplicate';
end $$;

select assert_rejects($$
  select save_expense(jsonb_build_object(
    'id', '55555555-5555-5555-5555-555555555555',
    'date', current_date::text, 'category', 'Labor', 'activity', 'deweed',
    'attribution', 'split', 'amount_centavos', 100000,
    'allocations', jsonb_build_array(
      jsonb_build_object('plot_id', (select plot1 from ids)::text, 'amount_centavos', 40000),
      jsonb_build_object('plot_id', (select plot3 from ids)::text, 'amount_centavos', 40000))
  )) $$,
  'save_expense refuses a split that does not add up');

-- 15. A capital purchase creates its asset in the same call --------------------
do $$
declare asset uuid;
begin
  perform save_expense(jsonb_build_object(
    'date', current_date::text, 'category', 'Machines', 'activity', 'other',
    'activity_other_note', 'Knapsack sprayer purchase',
    'attribution', 'capital', 'amount_centavos', 600000,
    'new_capital_asset', jsonb_build_object('name', 'Knapsack sprayer',
                                            'useful_life_months', 60)));
  select capital_asset_id into asset from expenses
   where attribution = 'capital' order by created_at desc limit 1;
  if asset is null then raise exception 'TEST FAILED: no asset was created'; end if;
  if not exists (select 1 from capital_assets where id = asset and name = 'Knapsack sprayer') then
    raise exception 'TEST FAILED: the asset register does not match the ledger';
  end if;
  raise notice 'ok  a capital purchase creates its asset in the same call';
end $$;

-- 16. Closing and reopening ---------------------------------------------------
do $$
begin
  perform close_cycle('11111111-1111-1111-1111-111111111111', current_date);
  if (select status from crop_cycles where id = '11111111-1111-1111-1111-111111111111')
     <> 'closed' then
    raise exception 'TEST FAILED: cycle did not close';
  end if;
  raise notice 'ok  closing a cycle stamps its close date';
end $$;

-- With c1 closed, a fresh cycle starts on the same plot. Reopening the old one
-- would put two live cycles on one plot, so it has to be refused with a reason
-- rather than a bare unique-index violation.
insert into crop_cycles (plot_id, crop, status, date_started)
select plot1, 'peanut', 'land_prep', current_date from ids;

select assert_rejects($$
  select reopen_cycle('11111111-1111-1111-1111-111111111111') $$,
  'a cycle cannot reopen while another is running on the same plot');

-- 17. The import is transactional, idempotent and honest ----------------------
update app_users set role = 'owner' where email = 'owner@example.com';
select set_config('request.jwt.claims', '{"email":"owner@example.com"}', true);

do $$
declare result jsonb; n int;
begin
  result := import_expenses(jsonb_build_object('expenses', jsonb_build_array(
    jsonb_build_object(
      'import_key', 'sheet:2', 'date', '2024-03-01', 'category', 'Labor',
      'activity', 'deweed', 'attribution', 'direct', 'amount_centavos', 180000,
      'allocations', jsonb_build_array(jsonb_build_object(
        'plot_id', (select plot1 from ids)::text, 'amount_centavos', 180000))),
    jsonb_build_object(
      'import_key', 'sheet:3', 'date', '2024-03-02', 'category', 'Machines',
      'activity', 'barang', 'attribution', 'farm_wide',
      'farm_wide_reason', 'vehicle', 'amount_centavos', 50000,
      'allocations', '[]'::jsonb)
  )));
  if (result ->> 'written')::int <> 2 then
    raise exception 'TEST FAILED: wrote % rows', result ->> 'written';
  end if;
  raise notice 'ok  the import writes rows and reports how many';
end $$;

do $$
declare got uuid;
begin
  -- The 1 March cost has to have found the cycle that was running that day.
  select a.cycle_id into got from expense_allocations a
    join expenses e on e.id = a.expense_id where e.import_key = 'sheet:2';
  if got is distinct from '11111111-1111-1111-1111-111111111111' then
    raise exception 'TEST FAILED: historical cost did not attach, got %', got;
  end if;
  raise notice 'ok  a backdated cost attaches to the cycle open on that date';
end $$;

do $$
declare result jsonb; n int;
begin
  -- Re-importing a corrected file replaces those rows rather than doubling them.
  result := import_expenses(jsonb_build_object('expenses', jsonb_build_array(
    jsonb_build_object(
      'import_key', 'sheet:2', 'date', '2024-03-01', 'category', 'Labor',
      'activity', 'deweed', 'attribution', 'direct', 'amount_centavos', 999900,
      'allocations', jsonb_build_array(jsonb_build_object(
        'plot_id', (select plot1 from ids)::text, 'amount_centavos', 999900))))));
  if (result ->> 'replaced')::int <> 1 then
    raise exception 'TEST FAILED: replaced % rows', result ->> 'replaced';
  end if;
  select count(*) into n from expenses where import_key = 'sheet:2';
  if n <> 1 then raise exception 'TEST FAILED: re-import left % rows', n; end if;
  select count(*) into n from expenses where amount_centavos = 999900;
  if n <> 1 then raise exception 'TEST FAILED: the correction did not take'; end if;
  raise notice 'ok  re-importing a corrected file replaces rows, never doubles them';
end $$;

do $$
declare before_count int; after_count int;
begin
  -- A bad batch must leave nothing behind, not a partial file.
  select count(*) into before_count from expenses;
  begin
    perform import_expenses(jsonb_build_object('expenses', jsonb_build_array(
      jsonb_build_object(
        'import_key', 'bad:2', 'date', '2024-03-01', 'category', 'Labor',
        'activity', 'deweed', 'attribution', 'direct', 'amount_centavos', 100000,
        'allocations', jsonb_build_array(jsonb_build_object(
          'plot_id', (select plot1 from ids)::text, 'amount_centavos', 100000))),
      jsonb_build_object(
        'import_key', 'bad:3', 'date', '2024-03-02', 'category', 'Labor',
        'activity', 'deweed', 'attribution', 'split', 'amount_centavos', 100000,
        'allocations', jsonb_build_array(jsonb_build_object(
          'plot_id', (select plot1 from ids)::text, 'amount_centavos', 40000)))
    )));
    raise exception 'TEST FAILED: a malformed batch was accepted';
  exception when others then
    if sqlerrm like 'TEST FAILED%' then raise; end if;
  end;
  select count(*) into after_count from expenses;
  if after_count <> before_count then
    raise exception 'TEST FAILED: a failed import left % rows behind',
      after_count - before_count;
  end if;
  raise notice 'ok  a batch that fails halfway leaves nothing behind';
end $$;

-- 18. The import knows who is running it -------------------------------------
--
-- The import runs with the service role, which carries no user identity at all.
-- Without the actor argument, current_email() is null inside the function and
-- every import is refused — including a genuine owner's, which is exactly what
-- happened in production.

insert into app_users (email, role, display_name)
values ('manager@example.com', 'manager', 'Manager')
on conflict (email) do nothing;

do $$
declare result jsonb;
begin
  -- No JWT at all, the way the service role arrives.
  perform set_config('request.jwt.claims', '', true);
  result := import_expenses(jsonb_build_object('expenses', jsonb_build_array(
    jsonb_build_object(
      'import_key', 'actor:1', 'date', '2024-03-01', 'category', 'Labor',
      'activity', 'deweed', 'attribution', 'direct', 'amount_centavos', 180000,
      'allocations', jsonb_build_array(jsonb_build_object(
        'plot_id', (select plot1 from ids)::text, 'amount_centavos', 180000)))
  )), 'owner@example.com');
  if (result ->> 'written')::int <> 1 then
    raise exception 'TEST FAILED: an owner named as actor could not import';
  end if;
  raise notice 'ok  the import accepts an owner named as the actor, with no JWT';
end $$;

do $$
begin
  if (select created_by from expenses where import_key = 'actor:1')
     <> 'owner@example.com' then
    raise exception 'TEST FAILED: the import did not record who ran it';
  end if;
  raise notice 'ok  the import records which owner ran it';
end $$;

select assert_rejects($$
  select import_expenses('{"expenses":[]}'::jsonb, 'manager@example.com') $$,
  'a manager cannot run the import, even named as the actor');

select assert_rejects($$
  select import_expenses('{"expenses":[]}'::jsonb, 'stranger@example.com') $$,
  'naming yourself as actor does not make you an owner');

select assert_rejects($$
  select import_expenses('{"expenses":[]}'::jsonb, null) $$,
  'the import refuses when nobody is named at all');

-- 19. Moving a cycle's dates takes its costs with it ---------------------------
--
-- An allocation stores the cycle it belongs to, decided once. Move the cycle's
-- start date and every cost already on that plot kept pointing at the old
-- answer. Plot 7 showed PHP 23,700 of a PHP 154,196 spend for exactly this
-- reason: the costs before its start date belonged to nothing.

do $$
declare c_id uuid; plot uuid; got uuid;
begin
  select plot3 into plot from ids;
  -- A cost in March, and a cycle that does not start until June.
  insert into crop_cycles (id, plot_id, crop, status, date_started)
  values (gen_random_uuid(), plot, 'pineapple', 'growing', date '2024-06-01')
  returning id into c_id;

  insert into expenses (id, date, category, activity, attribution, amount_centavos)
  values ('66666666-6666-6666-6666-666666666666', date '2024-03-15', 'Labor',
          'deweed', 'direct', 500000);
  insert into expense_allocations (expense_id, plot_id, cycle_id, amount_centavos)
  values ('66666666-6666-6666-6666-666666666666', plot,
          cycle_for_plot_on(plot, date '2024-03-15'), 500000);

  select cycle_id into got from expense_allocations
   where expense_id = '66666666-6666-6666-6666-666666666666';
  if got is not null then
    raise exception 'TEST FAILED: a March cost attached to a June cycle';
  end if;
  raise notice 'ok  a cost before the cycle start attaches to no cycle';

  -- Now pull the start date back, the way the owner did for plot 7.
  update crop_cycles set date_started = date '2024-01-01' where id = c_id;

  select cycle_id into got from expense_allocations
   where expense_id = '66666666-6666-6666-6666-666666666666';
  if got is distinct from c_id then
    raise exception 'TEST FAILED: moving the start date left the cost behind (got %)', got;
  end if;
  raise notice 'ok  moving a cycle start date pulls its costs in with it';

  -- And pushing it forward again releases them.
  update crop_cycles set date_started = date '2024-06-01' where id = c_id;
  select cycle_id into got from expense_allocations
   where expense_id = '66666666-6666-6666-6666-666666666666';
  if got is not null then
    raise exception 'TEST FAILED: pushing the start date forward kept the cost';
  end if;
  raise notice 'ok  pushing a start date forward releases the costs again';
end $$;

-- 14. Selling surplus stock -----------------------------------------------------
-- The lot above has 41 sacks left. Selling some must reduce it without
-- charging any plot, and must not be able to pose as an application.

select assert_accepts($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222', null, date '2024-03-10', 30, 'sold') $$,
  'selling 30 of the 41 sacks left is allowed with no cycle');

select assert_rejects($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222', null, date '2024-03-11', 20, 'sold') $$,
  'selling 20 more from a lot holding 11 is refused');

select assert_rejects($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222',
          '11111111-1111-1111-1111-111111111111', date '2024-03-12', 1, 'sold') $$,
  'stock marked sold cannot also name a cycle');

select assert_rejects($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222', null, date '2024-03-12', 1, 'applied') $$,
  'stock applied to a crop must name the cycle it went onto');

select assert_rejects($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222', null, date '2024-03-12', 1, 'eaten') $$,
  'an unknown outflow reason is refused');

-- A sale off a closed cycle's leftover stock is still a sale. Nothing about
-- selling involves a cycle, so the closed-cycle guard must not fire.
select assert_accepts($$
  insert into input_draws (purchase_id, cycle_id, date, quantity, reason)
  values ('22222222-2222-2222-2222-222222222222', null, date '2024-03-13', 11, 'sold') $$,
  'selling the last 11 sacks empties the lot');

-- 20. The Admin category (0049) ----------------------------------------------
-- A salary for running the farm is Admin, not Labor, and the labour_mode
-- constraint has to keep holding for it: daily, pakyaw and kasama are ways of
-- paying for a day in the field, and a monthly salary is none of them.
select assert_accepts($$
  with e as (
    insert into expenses (date, category, activity, attribution, amount_centavos, paid_to)
    values (current_date, 'Admin', 'admin_salary', 'split', 39000000, 'Manager')
    returning id)
  insert into expense_allocations (expense_id, plot_id, cycle_id, amount_centavos)
  select e.id, i.plot1, '11111111-1111-1111-1111-111111111111'::uuid, 20000000 from e, ids i
  union all select e.id, i.plot2, null::uuid, 19000000 from e, ids i $$,
  'a year of salary filed as Admin splits across plots');

select assert_rejects($$
  insert into expenses (date, category, activity, attribution, farm_wide_reason,
                        labour_mode, amount_centavos)
  values (current_date, 'Admin', 'admin_salary', 'farm_wide', 'general', 'daily', 50000) $$,
  'a salary cannot carry a field-labour mode');

-- 21. A cost can become equipment, and stop being it (0052) -------------------
--
-- A chainsaw and a knapsack sprayer were logged as ordinary costs before the
-- list had a word for an implement. Correcting them used to be refused
-- outright: the manager was told to delete the entry and log it again, which
-- takes the entry's history with it.

do $$
declare cost uuid := 'cccccccc-0000-4000-8000-00000000c001';
  asset uuid; n int;
begin
  perform set_config('request.jwt.claims', '{"email":"owner@example.com"}', true);

  insert into expenses (id, date, category, activity, activity_other_note,
                        attribution, amount_centavos, note)
  values (cost, current_date, 'Miscellaneous', 'other', 'Chainsaw',
          'direct', 240000, 'Chainsaw');
  insert into expense_allocations (expense_id, plot_id, cycle_id, amount_centavos)
  select cost, plot3, null, 240000 from ids;
  set constraints all immediate;

  -- The move is three writes — an asset appears, the entry changes, the plot
  -- lines go — and the entry is momentarily a capital row that still names a
  -- plot. That is what the deferred trigger is for, so defer it as the app
  -- does and check once the whole move is done.
  set constraints all deferred;
  perform update_expense(jsonb_build_object(
    'id', cost::text, 'date', current_date::text, 'category', 'Machines',
    'activity', 'tools_equipment', 'attribution', 'capital',
    'amount_centavos', 240000, 'note', 'Chainsaw',
    'new_capital_asset', jsonb_build_object('name', 'Chainsaw', 'useful_life_months', 60),
    'allocations', '[]'::jsonb));
  set constraints all immediate;

  select capital_asset_id into asset from expenses where id = cost;
  if asset is null then
    raise exception 'TEST FAILED: the chainsaw did not reach the register';
  end if;
  if not exists (
    select 1 from capital_assets
     where id = asset and name = 'Chainsaw' and cost_centavos = 240000
  ) then
    raise exception 'TEST FAILED: the asset does not match the purchase';
  end if;
  raise notice 'ok  an ordinary cost can be corrected into equipment';

  select count(*) into n from expense_allocations where expense_id = cost;
  if n <> 0 then
    raise exception 'TEST FAILED: % plot allocations survived the move', n;
  end if;
  raise notice 'ok  the cost leaves the plot it was charged to';
end $$;

-- And back out again, for the one that was never equipment at all. The asset
-- goes with it: an empty register entry is a thing the farm does not have.
do $$
declare cost uuid := 'cccccccc-0000-4000-8000-00000000c001';
  asset uuid; n int;
begin
  select capital_asset_id into asset from expenses where id = cost;

  set constraints all deferred;
  perform update_expense(jsonb_build_object(
    'id', cost::text, 'date', current_date::text, 'category', 'Machines',
    'activity', 'tools_equipment', 'attribution', 'farm_wide',
    'farm_wide_reason', 'general', 'amount_centavos', 240000,
    'allocations', '[]'::jsonb));
  set constraints all immediate;

  if (select capital_asset_id from expenses where id = cost) is not null then
    raise exception 'TEST FAILED: the cost still points at an asset';
  end if;
  select count(*) into n from capital_assets where id = asset;
  if n <> 0 then
    raise exception 'TEST FAILED: the asset was left in the register';
  end if;
  raise notice 'ok  equipment can be corrected back into an ordinary cost';
end $$;

-- Nothing nameless goes in the register: it is read as a list of what the farm
-- owns, and "(no name)" is not a thing anybody can find in the shed.
select assert_rejects($$
  select update_expense(jsonb_build_object(
    'id', 'cccccccc-0000-4000-8000-00000000c001', 'date', current_date::text,
    'category', 'Machines', 'activity', 'tools_equipment',
    'attribution', 'capital', 'amount_centavos', 240000,
    'allocations', '[]'::jsonb)) $$,
  'equipment with no name is refused');

rollback;
