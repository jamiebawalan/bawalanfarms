-- 0047_ethrel_powder.sql — Ethrel in powder, alongside Ethrel in litres.
--
-- The farm is switching from the liquid to the powder. The liquid stays, and
-- not only for its history: there is stock of it in the shed, and a type that
-- vanished would take the stock and every past application with it.
--
-- They are two products, not one product in two units. A litre of Ethrel and
-- a kilo of the powder are not the same quantity of anything, the strengths
-- differ by label, and the farm works out the mix by hand at the tank. The
-- protocol's dose is written in litres of the liquid, so nothing here puts a
-- dose or a conversion against the powder: an app that guessed a rate for
-- ethephon would be guessing with the flowering of a whole block.
--
-- So: a product that can be bought and used, counted in kilos, and nothing
-- else. When the farm settles on a rate it can be written down then, by
-- somebody who has read the label.

insert into input_types (code, label, unit, kg_per_unit, category, active)
values ('ethrel_powder', 'Ethrel powder (ethephon)', 'kg', 1, 'forcing', true)
on conflict (code) do update
  set label       = excluded.label,
      unit        = excluded.unit,
      kg_per_unit = excluded.kg_per_unit,
      category    = excluded.category,
      active      = excluded.active;
