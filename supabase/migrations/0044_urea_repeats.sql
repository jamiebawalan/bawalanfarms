-- 0044_urea_repeats.sql — the three urea lots that were entered twice.
--
-- Separate from 0043, which adds the voiding itself, because of what happened
-- the first time they were one file: the data step raised, the whole script
-- rolled back with it, and the deploy that was already live went looking for
-- a `voided_at` column that no longer existed. A correction to a few rows
-- must not be able to take the schema down with it.
--
-- So nothing in here raises. What it cannot do, it says, and leaves standing.
--
-- The shed held six lots of urea: three dated 5 November, one 5 December and
-- two 29 December, every one 250 kg at ₱11,000. Jamie says 5 November was one
-- purchase and 29 December was one, so three of the six are the same sack
-- written down again — 750 kg the farm has never had.
--
-- WHICH ONE OF A GROUP SURVIVES. The lot with the most drawn from it, because
-- draws are real work and must keep the lot they point at. Then the one that
-- recorded a supplier, which is the more complete record. Then the oldest.
--
-- WHAT IT WILL NOT DO. Void a lot anything has been drawn from. 0043 refuses
-- that outright, and rightly: stock would fall by the whole purchase while the
-- plots it fed kept their costs. Since the Use inputs screen started drawing
-- oldest-first, a second 5 November lot has very likely been drawn from, and
-- that lot stays here and is named in a notice. Moving its draws onto the
-- surviving lot is the only way to take it off, and that is a decision for
-- the owners, not for a migration.

do $$
declare
  kept        uuid;
  repeat_lot  record;
  voided      int := 0;
  held_back   text[] := '{}';
begin
  if not exists (
    select 1 from information_schema.columns
    where table_name = 'input_purchases' and column_name = 'voided_at'
  ) then
    raise notice 'voiding is not in this database yet — run 0043 first';
    return;
  end if;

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
      and p.date in (date '2026-11-05', date '2026-12-29')
      and p.quantity = 250
      and p.voided_at is null
    order by p.date, copy
  loop
    if repeat_lot.copy = 1 then
      kept := repeat_lot.id;
      continue;
    end if;

    if repeat_lot.drawn > 0 then
      held_back := held_back || format(
        '%s (%s, %s kg already drawn)',
        repeat_lot.id, repeat_lot.date, repeat_lot.drawn);
      continue;
    end if;

    update input_purchases
    set voided_at   = now(),
        void_reason = 'Entered twice. One purchase of 250 kg, recorded more than once.'
    where id = repeat_lot.id;
    voided := voided + 1;
  end loop;

  raise notice 'voided % repeated urea lot(s)', voided;

  if array_length(held_back, 1) is not null then
    raise notice
      'left standing because stock has been drawn from them: %',
      array_to_string(held_back, '; ');
  end if;
end $$;
