
-- ---------------------------------------------------------------------------
-- Ethrel, in two forms
-- ---------------------------------------------------------------------------
-- The farm moved from the liquid to the powder. They are two products: the
-- strengths differ by label and the mix is worked out by hand, so nothing
-- converts one into the other. The liquid has to survive the change, because
-- there is stock of it and every past forcing hangs off it.

do $$
declare n integer;
begin
  select count(*) into n from input_types where code = 'ethrel_powder';
  if n <> 1 then
    raise exception 'TEST FAILED: the powder is not in the catalogue';
  end if;
  raise notice 'ok  the powder can be bought and used';

  select count(*) into n from input_types
  where code = 'ethrel_powder' and unit = 'kg' and kg_per_unit = 1
    and category = 'forcing' and active;
  if n <> 1 then
    raise exception 'TEST FAILED: the powder is not an active forcing input counted in kilos';
  end if;
  raise notice 'ok  the powder is counted in kilos, not litres';

  select count(*) into n from input_types
  where code = 'ethrel' and unit = 'litre' and active;
  if n <> 1 then
    raise exception 'TEST FAILED: the liquid did not survive the change';
  end if;
  raise notice 'ok  the liquid stays, with its stock and its history';
end $$;
