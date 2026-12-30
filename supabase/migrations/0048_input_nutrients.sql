-- 0047_input_nutrients.sql — what is actually in the sack.
--
-- The app records that 60.830 kg of urea went onto plot 7 on 21 December. The
-- question nobody could answer from that is the one the agronomy turns on:
-- how much nitrogen has this plot had this cycle? The arithmetic is trivial
-- and nobody does it, because it means knowing that urea is 46% N, that
-- ammonium sulfate brings 24% sulfur along with its nitrogen, and that Epsom
-- salt is magnesium at all.
--
-- So the analysis is written down once, per product, and the plot page adds
-- it up from the draws that are already there. Nothing new to enter in the
-- field: fertilising, foliar spraying and forcing all get counted from the
-- stock they drew.
--
-- Two tables rather than columns on input_types, for the same reason the lab
-- results are long (0042): a column per nutrient needs a migration every time
-- somebody buys a product with a trace element in it, and most products would
-- carry eleven nulls.

-- ---------------------------------------------------------------------------
-- The nutrients, and the oxide problem
-- ---------------------------------------------------------------------------
-- A fertiliser sack is labelled in oxides: the 46 in 46-0-0 is nitrogen, but
-- the second and third numbers are phosphorus pentoxide and potassium oxide,
-- not phosphorus and potassium. A BSWM certificate reports the plain elements.
-- Putting "11.5 kg P2O5 applied" next to "10 mg/kg P in the soil" and calling
-- both phosphorus would overstate what went on by a factor of 2.29.
--
-- Both are kept. The totals are shown the way the sack is labelled, because
-- that is what the protocol prescribes and what Anthony is holding; the
-- element conversion sits beside them for reading against a soil test.
create table if not exists nutrients (
  code           text primary key,
  -- 'Nitrogen (N)' — the full name with its symbol, as a table row reads.
  label          text not null,
  -- The symbol alone, for a running line: 'N', 'P2O5', 'K2O'.
  symbol         text not null,
  -- Set only on an oxide. 'P' with 0.4364 means: a kilo of P2O5 is 0.4364 kg
  -- of the phosphorus a laboratory would report.
  element        text,
  element_factor numeric(6,4),
  sort_order     int not null,
  constraint nutrient_element_pair check (
    (element is null and element_factor is null) or
    (element is not null and element_factor is not null and element_factor > 0)
  )
);

-- The factors are the stoichiometric ones: 2 x 30.974 / 141.945 for P2O5, and
-- 2 x 39.098 / 94.196 for K2O. They are constants of chemistry, not estimates,
-- so they live here rather than in a setting somebody could change.
insert into nutrients (code, label, symbol, element, element_factor, sort_order) values
  ('n',    'Nitrogen (N)',        'N',    null, null,   10),
  ('p2o5', 'Phosphorus (P2O5)',   'P2O5', 'P',  0.4364, 20),
  ('k2o',  'Potassium (K2O)',     'K2O',  'K',  0.8301, 30),
  ('ca',   'Calcium (Ca)',        'Ca',   null, null,   40),
  ('mg',   'Magnesium (Mg)',      'Mg',   null, null,   50),
  ('s',    'Sulfur (S)',          'S',    null, null,   60),
  ('b',    'Boron (B)',           'B',    null, null,   70),
  ('zn',   'Zinc (Zn)',           'Zn',   null, null,   80),
  ('fe',   'Iron (Fe)',           'Fe',   null, null,   90),
  ('cu',   'Copper (Cu)',         'Cu',   null, null,  100),
  ('mn',   'Manganese (Mn)',      'Mn',   null, null,  110)
on conflict (code) do update set
  label = excluded.label, symbol = excluded.symbol,
  element = excluded.element, element_factor = excluded.element_factor,
  sort_order = excluded.sort_order;

-- ---------------------------------------------------------------------------
-- What each product carries
-- ---------------------------------------------------------------------------
-- percent is percent by weight of the product as bought, so 46 means a 50 kg
-- sack of urea holds 23 kg of nitrogen.
--
-- source is not decoration. Half these numbers are fixed by the product's own
-- name and half come off a label that varies by supplier, and in a year's time
-- the difference is what decides whether a figure can be trusted or has to be
-- checked against the sack again.
create table if not exists input_nutrients (
  input_type text not null references input_types(code) on delete cascade,
  nutrient   text not null references nutrients(code),
  percent    numeric(6,3) not null check (percent > 0 and percent <= 100),
  source     text not null check (length(btrim(source)) > 0),
  primary key (input_type, nutrient)
);

comment on table input_nutrients is
  'Percent by weight of each nutrient in a product as bought. Absent means '
  'unknown, not zero: the plot page says so rather than counting it as nil.';

-- Fixed by the grade printed on the sack. 46-0-0 cannot be 44% nitrogen and
-- still be called 46-0-0, so these need no label check.
insert into input_nutrients (input_type, nutrient, percent, source) values
  ('urea',         'n',    46,   'Grade 46-0-0'),
  ('dap',          'n',    18,   'Grade 18-46-0'),
  ('dap',          'p2o5', 46,   'Grade 18-46-0'),
  ('fert_21_0_0',  'n',    21,   'Grade 21-0-0'),
  ('fert_0_0_60',  'k2o',  60,   'Grade 0-0-60'),
  -- Retired from the buy screen in 0038, but eighteen months of draws point at
  -- it and its history still has to add up.
  ('fert_16_20_0', 'n',    16,   'Grade 16-20-0'),
  ('fert_16_20_0', 'p2o5', 20,   'Grade 16-20-0')
on conflict (input_type, nutrient) do update set
  percent = excluded.percent, source = excluded.source;

-- Fixed by the compound, where the product is a named chemical. Ammonium
-- sulfate is (NH4)2SO4 whoever sells it, and its sulfur matters here: it is
-- the farm's main sulfur source and nothing on the sack's grade mentions it.
insert into input_nutrients (input_type, nutrient, percent, source) values
  ('fert_21_0_0',  's',  24,   'Ammonium sulfate, (NH4)2SO4'),
  ('epsom',        'mg',  9.8, 'Epsom salt, MgSO4.7H2O'),
  ('epsom',        's',  13,   'Epsom salt, MgSO4.7H2O'),
  ('dolomite',     'ca', 21.5, 'Dolomite, CaMg(CO3)2'),
  ('dolomite',     'mg', 11.5, 'Dolomite, CaMg(CO3)2'),
  ('lime',         'ca', 38,   'Agricultural lime, CaCO3')
on conflict (input_type, nutrient) do update set
  percent = excluded.percent, source = excluded.source;

-- Off the manufacturer's label. Solubor is disodium octaborate tetrahydrate
-- and U.S. Borax guarantees a minimum of 20.5% B; the typical assay is 20.9%.
-- The guarantee is used, because overstating what went on a plot is the
-- direction that does harm.
insert into input_nutrients (input_type, nutrient, percent, source) values
  ('solubor', 'b', 20.5, 'U.S. Borax Solubor label, guaranteed minimum')
on conflict (input_type, nutrient) do update set
  percent = excluded.percent, source = excluded.source;

-- ---------------------------------------------------------------------------
-- Deliberately left unanalysed
-- ---------------------------------------------------------------------------
-- These are not oversights, and the plot page flags each of them rather than
-- quietly treating it as carrying nothing:
--
--   zinc_sulfate  About 22% Zn as the heptahydrate, about 35% as the
--                 monohydrate. Both are sold as "zinc sulfate" and the bag
--                 may say only that. A 60% error on a micronutrient is worse
--                 than no figure, so it waits for the guaranteed analysis.
--   iron_sulfate  The same split, and the same answer.
--   rock_phos     Rock phosphate is quoted as total P2O5 (28-33%) and as
--                 available P2O5 (2-4%), an order of magnitude apart. Which
--                 one a bag is labelled with has to be read off the bag.
--
-- Nothing in the 'protection' or 'forcing' shelves is given an analysis.
-- Herbicide, insecticide and fungicide are not feeding the crop and the plot
-- page leaves them out of this section entirely; ethephon is a growth
-- regulator, so it is listed as a round that happened and said to carry no
-- nutrients. P-Micro Fert is a phosphonate fungicide — its phosphorus is not
-- plant-available phosphate and counting it as fertiliser would be wrong.
--
-- Adding one of them later is two lines and no schema change. When the bag of
-- zinc sulfate turns out to be the monohydrate, for instance:
--
--   insert into input_nutrients (input_type, nutrient, percent, source) values
--     ('zinc_sulfate', 'zn', 35.5, 'Label, monohydrate, photographed Jan 2026'),
--     ('zinc_sulfate', 's',  17.5, 'Label, monohydrate, photographed Jan 2026')
--   on conflict (input_type, nutrient) do update set
--     percent = excluded.percent, source = excluded.source;
--
-- The plot page picks it up on the next load, and every past use of that
-- product is counted from then on: nothing is baked into a draw at the time
-- it is recorded, so a late analysis corrects the whole history at once.
