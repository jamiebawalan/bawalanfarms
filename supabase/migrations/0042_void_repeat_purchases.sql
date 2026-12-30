-- 0042_void_repeat_purchases.sql — a lot entered twice is not stock.
--
-- The shed held six lots of urea: three dated 5 November, one 5 December and
-- two 29 December, every one 250 kg at ₱11,000. Jamie says 5 November was one
-- purchase and 29 December was one. So three of those six are the same sack
-- written down again — 750 kg the farm has never had — and until now there
-- was no way to say so. A purchase could be entered from the phone and only
-- an owner with the Supabase console could take it back out.
--
-- Voided, not deleted, for the reason 0022 gives for costs: deleting is
-- owner-only by policy and leaves the owners looking at a ledger that changed
-- shape between two readings. A void is an update, so the farm manager can
-- correct his own repeat, and what he entered survives beside the correction.

alter table input_purchases
  add column if not exists voided_at   timestamptz,
  add column if not exists voided_by   text references app_users(email),
  add column if not exists void_reason text;

alter table input_purchases drop constraint if exists purchase_void_needs_reason;
alter table input_purchases add constraint purchase_void_needs_reason check (
  voided_at is null or (void_reason is not null and length(btrim(void_reason)) > 2)
);

comment on column input_purchases.voided_at is
  'Set when this lot never existed — the same purchase written down twice. '
  'The row stays and drops out of stock, value and the FIFO walk.';

-- ---------------------------------------------------------------------------
-- A lot something was drawn from cannot be voided
-- ---------------------------------------------------------------------------
-- Voiding it would leave draws hanging off a lot the app no longer counts:
-- stock would fall by the whole purchase while the plots it was drawn onto
-- kept their costs, and nothing on any screen would explain the gap. If the
-- wrong lot was drawn from, the draw is the thing to correct.

create or replace function check_void_has_no_draws()
returns trigger language plpgsql as $$
begin
  if new.voided_at is not null and old.voided_at is null
     and exists (select 1 from input_draws d where d.purchase_id = new.id) then
    raise exception
      'lot % has stock drawn from it, so it cannot be voided', new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists input_purchases_void_clean on input_purchases;
create trigger input_purchases_void_clean before update on input_purchases
  for each row execute function check_void_has_no_draws();

-- ---------------------------------------------------------------------------
-- The urea repeats
-- ---------------------------------------------------------------------------
-- Identified by their shape rather than by id, so this says out loud what it
-- is matching and so a database that never grew the repeats is left alone.
--
-- Which of a group survives: the one that stock was drawn from, because the
-- draws are real work and must keep the lot they point at. Then the one that
-- recorded a supplier, which is the more complete record. Then the oldest.
--
-- It refuses rather than guesses if it finds more than the three repeats
-- described above. Six lots of one thing was the problem; a seventh appearing
-- between this being written and being run means somebody should look.

do $$
declare
  doomed uuid[];
begin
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
    where p.input_type = 'urea'
      and p.date in (date '2026-11-05', date '2026-12-29')
      and p.quantity = 250
      and p.voided_at is null
  ) ranked
  where copy > 1;

  if array_length(doomed, 1) is null then
    raise notice 'no repeated urea lots to void';
    return;
  end if;

  if array_length(doomed, 1) > 3 then
    raise exception
      'expected at most 3 repeated urea lots, found % — look before voiding',
      array_length(doomed, 1);
  end if;

  update input_purchases
  set voided_at   = now(),
      void_reason = 'Entered twice. One purchase of 250 kg, recorded more than once.'
  where id = any(doomed);

  raise notice 'voided % repeated urea lot(s)', array_length(doomed, 1);
end $$;
