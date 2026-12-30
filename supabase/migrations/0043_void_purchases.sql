-- 0043_void_purchases.sql — a lot entered twice is not stock.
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
