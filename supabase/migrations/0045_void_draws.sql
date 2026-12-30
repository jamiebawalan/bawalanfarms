-- 0045_void_draws.sql — taking back stock that never left the shed.
--
-- A lot entered twice can be voided since 0043. What came out of it could not
-- be touched at all: the only undo in the app is the protocol card's, and
-- that reaches only the draws it made itself. Everything else — a round
-- written down twice, a plot tapped by mistake, an amount off by a decimal —
-- was permanent, and the only cure was an owner in the database console.
--
-- That asymmetry is what made yesterday's clean-up expensive. The shed is
-- written up in a field, on a phone, at the end of a long day; of course the
-- odd line is wrong. The ledger's job is to let the man who wrote it say so.
--
-- Voided, not deleted, as everywhere else here (0022, 0043): the row stays
-- and says what happened to it, so the cost that was on a plot last week can
-- still be explained this week.

alter table input_draws
  add column if not exists voided_at   timestamptz,
  add column if not exists voided_by   text references app_users(email),
  add column if not exists void_reason text;

alter table input_draws drop constraint if exists draw_void_needs_reason;
alter table input_draws add constraint draw_void_needs_reason check (
  voided_at is null or (void_reason is not null and length(btrim(void_reason)) > 2)
);

comment on column input_draws.voided_at is
  'Set when this never came out of the shed — written down twice, or against '
  'the wrong plot. The row stays; the stock goes back and the plot stops '
  'being charged for it.';

-- ---------------------------------------------------------------------------
-- A voided draw puts its stock back
-- ---------------------------------------------------------------------------
-- The balance rule counts what a lot has given out. A voided draw has given
-- out nothing, so leaving it in the sum would keep the lot full in the eyes
-- of the one rule that stops it going negative — and would refuse the next
-- real draw of the stock that is standing in the shed.

create or replace function check_input_draw_balance()
returns trigger language plpgsql as $$
declare
  purchased numeric(14,3);
  drawn     numeric(14,3);
  p_id      uuid := coalesce(new.purchase_id, old.purchase_id);
begin
  select quantity into purchased from input_purchases where id = p_id;
  select coalesce(sum(quantity), 0) into drawn
  from input_draws where purchase_id = p_id and voided_at is null;

  if drawn > purchased then
    raise exception 'lot % holds % but draws total % — % over',
      p_id, purchased, drawn, drawn - purchased;
  end if;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- A lot whose draws are all voided can be voided too
-- ---------------------------------------------------------------------------
-- 0043 refuses to void a lot anything was drawn from, which is right: stock
-- would fall by the whole purchase while the plots it fed kept their costs.
-- But a draw that has itself been taken back charges no plot and holds no
-- stock, so it must not go on standing in the way of the lot's correction.

create or replace function check_void_has_no_draws()
returns trigger language plpgsql as $$
begin
  if new.voided_at is not null and old.voided_at is null
     and exists (
       select 1 from input_draws d
       where d.purchase_id = new.id and d.voided_at is null
     ) then
    raise exception
      'lot % has stock drawn from it, so it cannot be voided', new.id;
  end if;
  return new;
end;
$$;
