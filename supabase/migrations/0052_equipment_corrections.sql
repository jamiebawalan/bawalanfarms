-- 0052_equipment_corrections.sql — a cost can become equipment, and stop being it.
--
-- A chainsaw and a knapsack sprayer were logged as ordinary costs, which is
-- what the entry screen's nearest path did before 0034 gave implements an
-- activity. Correcting them was refused: update_expense would not let a cost
-- cross into the capital register or out of it, and told the manager to delete
-- the entry and log it again. Deleting a cost to fix a field is exactly the
-- habit the correction screen exists to end — the entry's history, its photo
-- and its revisions go with it.
--
-- The refusal was not arbitrary. Crossing means creating an asset or orphaning
-- one, and a half-done crossing leaves either a purchase with no asset behind
-- it or an asset with no purchase. So it is done here, in the one transaction
-- that already rewrites the entry:
--
--   into the register — the asset is created from the corrected date, amount
--   and name, and the plot allocations go, which is the substance of it: a
--   sprayer stops being a cost of whichever cycle happened to buy it.
--
--   out of the register — the asset goes, but only when this purchase was the
--   only thing behind it. Deleting from capital_assets is owners' work (0005),
--   so a manager who cannot do it is told, rather than quietly leaving a thing
--   in the register that the farm no longer has a cost for.
--
-- Everything else about the function is unchanged.

create or replace function update_expense(payload jsonb)
returns uuid
language plpgsql as $$
declare
  target      uuid := (payload ->> 'id')::uuid;
  revision    uuid := nullif(payload ->> 'revision_id', '')::uuid;
  existing    expenses%rowtype;
  frozen      uuid;
  alloc       jsonb;
  new_attr    expense_attribution := (payload ->> 'attribution')::expense_attribution;
  asset       jsonb := payload -> 'new_capital_asset';
  -- Null unless this correction is moving the cost into the register.
  created_asset uuid;
  -- Set when it is moving out of it, and the asset has to go with it.
  retiring_asset uuid;
  others      integer;
  removed     integer;
begin
  select * into existing from expenses where id = target;
  if not found then
    raise exception 'no such cost %', target;
  end if;

  if existing.voided_at is not null then
    raise exception 'that cost was deleted, so it cannot be corrected';
  end if;

  -- Replaying a queued correction must not write a second revision row. The
  -- client generates the revision id for the same reason it generates the
  -- expense id: the second attempt is a no-op.
  if revision is not null and exists (select 1 from expense_revisions where id = revision) then
    return target;
  end if;

  -- The freeze holds both ways. Taking a cost off a closed cycle moves a P&L
  -- the owners have already read and signed off, so it is refused with the
  -- cycle named; reopening it is a deliberate act on the cycle page.
  select a.cycle_id into frozen
    from expense_allocations a
    join crop_cycles c on c.id = a.cycle_id
   where a.expense_id = target and c.status = 'closed'
   limit 1;
  if frozen is not null and not importing() then
    raise exception 'cycle % is closed; its P&L is frozen', frozen;
  end if;

  insert into expense_revisions (id, expense_id, kind, before, reason, revised_by)
  values (
    coalesce(revision, gen_random_uuid()),
    target, 'edit', expense_snapshot(target),
    nullif(payload ->> 'revision_note', ''), current_email()
  );

  -- Into the register: the asset the farm keeps did not exist until now.
  if existing.attribution <> 'capital' and new_attr = 'capital' then
    if asset is null or length(btrim(coalesce(asset ->> 'name', ''))) = 0 then
      raise exception 'equipment needs a name for the capital register';
    end if;
    insert into capital_assets (name, purchase_date, cost_centavos, useful_life_months, note)
    values (
      btrim(asset ->> 'name'),
      (payload ->> 'date')::date,
      (payload ->> 'amount_centavos')::bigint,
      coalesce((asset ->> 'useful_life_months')::int, 60),
      'Recorded while correcting a cost first logged as an ordinary expense.'
    )
    returning id into created_asset;
  end if;

  -- Out of it: the asset is this purchase and nothing else, so it goes too.
  if existing.attribution = 'capital' and new_attr <> 'capital' then
    retiring_asset := existing.capital_asset_id;
    if retiring_asset is not null then
      select count(*) into others
        from expenses
       where capital_asset_id = retiring_asset and id <> target;
      if others > 0 then
        raise exception
          'other purchases are filed against that equipment, so it cannot be taken out of the register here';
      end if;
    end if;
  end if;

  -- A capital purchase and its asset are one thing to the person who bought
  -- it, so a corrected amount or date has to reach both. Not when it is on its
  -- way out of the register: that asset is about to go.
  if existing.capital_asset_id is not null and new_attr = 'capital' then
    update capital_assets
       set name               = coalesce(nullif(asset ->> 'name', ''), name),
           purchase_date      = (payload ->> 'date')::date,
           cost_centavos      = (payload ->> 'amount_centavos')::bigint,
           useful_life_months = coalesce((asset ->> 'useful_life_months')::int, useful_life_months)
     where id = existing.capital_asset_id;
  end if;

  update expenses set
    date                = (payload ->> 'date')::date,
    category            = (payload ->> 'category')::expense_category,
    activity            = payload ->> 'activity',
    activity_other_note = nullif(payload ->> 'activity_other_note', ''),
    attribution         = new_attr,
    farm_wide_reason    = nullif(payload ->> 'farm_wide_reason', '')::farm_wide_reason,
    capital_asset_id    = case
                            when new_attr <> 'capital' then null
                            else coalesce(created_asset, capital_asset_id)
                          end,
    labour_mode         = nullif(payload ->> 'labour_mode', '')::labour_mode,
    unit_price_centavos = nullif(payload ->> 'unit_price_centavos', '')::bigint,
    quantity            = nullif(payload ->> 'quantity', '')::numeric,
    amount_centavos     = (payload ->> 'amount_centavos')::bigint,
    paid_to             = nullif(payload ->> 'paid_to', ''),
    photo_path          = coalesce(nullif(payload ->> 'photo_path', ''), photo_path),
    note                = nullif(payload ->> 'note', ''),
    revised_at          = now()
  where id = target;

  -- After the expense has let go of it, or the foreign key would be clearing
  -- the column on a row that still says it is a capital purchase.
  if retiring_asset is not null then
    delete from capital_assets where id = retiring_asset;
    get diagnostics removed = row_count;
    if removed = 0 then
      raise exception
        'only an owner can take a purchase out of the equipment register — ask one of them';
    end if;
  end if;

  -- Replaced outright rather than patched: the split is recomputed from the
  -- corrected amount, and the half-updated lines in between are what the
  -- deferred constraint trigger exists to allow inside a transaction.
  delete from expense_allocations where expense_id = target;

  for alloc in select * from jsonb_array_elements(coalesce(payload -> 'allocations', '[]'::jsonb))
  loop
    insert into expense_allocations (expense_id, plot_id, cycle_id, sub_plot_id, amount_centavos)
    values (
      target,
      (alloc ->> 'plot_id')::uuid,
      coalesce(
        (alloc ->> 'cycle_id')::uuid,
        cycle_for_plot_on((alloc ->> 'plot_id')::uuid, (payload ->> 'date')::date)
      ),
      nullif(alloc ->> 'sub_plot_id', '')::uuid,
      (alloc ->> 'amount_centavos')::bigint
    );
  end loop;

  return target;
end;
$$;
