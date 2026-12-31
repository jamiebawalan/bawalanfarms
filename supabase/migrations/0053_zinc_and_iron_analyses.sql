-- 0053_zinc_and_iron_analyses.sql — two of the three figures 0048 left open.
--
-- 0048 deliberately refused to guess at zinc sulfate and iron sulfate, because
-- both are sold as a heptahydrate and a monohydrate under the same name and
-- the two differ by more than half. Jamie photographed the sacks on 31 Dec
-- 2026, so both are now read off the bag rather than assumed.
--
-- Rock phosphate is still open: no photo yet, and total against available
-- P2O5 is an order of magnitude, not a rounding.

-- ---------------------------------------------------------------------------
-- Zinc sulfate — straight off the label
-- ---------------------------------------------------------------------------
-- "ZINC SULPHATE HEPTAHYDRATE / ZINC (Zn): 22%, SULFUR (S): 11%", 25 kg,
-- made in China, PH fertiliser registration 1-1IF-3975.
--
-- So it is the heptahydrate, the lower-zinc form, and the guess 0048 refused
-- to make would have been wrong by 60% had it assumed the monohydrate.
--
-- Both figures also agree with the compound: ZnSO4.7H2O is 22.74% zinc and
-- 11.15% sulfur. The sulfur digits are partly under glare in the photograph,
-- but the label reading and the chemistry agree on 11, which is better
-- evidence than either alone.
insert into input_nutrients (input_type, nutrient, percent, source) values
  ('zinc_sulfate', 'zn', 22, 'Label, zinc sulphate heptahydrate 25 kg, photographed 31 Dec 2026'),
  ('zinc_sulfate', 's',  11, 'Label, zinc sulphate heptahydrate 25 kg, photographed 31 Dec 2026')
on conflict (input_type, nutrient) do update set
  percent = excluded.percent, source = excluded.source;

-- ---------------------------------------------------------------------------
-- Iron sulfate — calculated, because the bag does not say
-- ---------------------------------------------------------------------------
-- "FERROUS SULPHATE (HEPTA 88) / Ferrous Sulphate Heptahydrate: >=94%",
-- Pacific Iron Products Sdn Bhd, CAS 7782-63-0, 25 kg. It gives a purity and
-- no nutrient percentage at all, so these two are worked out rather than read:
--
--   FeSO4.7H2O is 278.006 g/mol, of which iron is 55.845 and sulfur 32.06
--   iron   20.088% of the pure salt, x 0.94 = 18.88%
--   sulfur 11.532% of the pure salt, x 0.94 = 10.84%
--
-- The purity is a stated minimum, so these are minima too. Understating what
-- went on a plot is the safe direction, and it is the same choice 0048 made
-- in taking Solubor's guaranteed 20.5% over its typical 20.9%.
--
-- `source` says "calculated" in so many words. A year from now the difference
-- between a figure read off a bag and one derived from a purity is exactly
-- what decides whether it can be trusted or has to be checked again.
insert into input_nutrients (input_type, nutrient, percent, source) values
  ('iron_sulfate', 'fe', 18.88, 'Calculated from label purity >=94% FeSO4.7H2O, 31 Dec 2026'),
  ('iron_sulfate', 's',  10.84, 'Calculated from label purity >=94% FeSO4.7H2O, 31 Dec 2026')
on conflict (input_type, nutrient) do update set
  percent = excluded.percent, source = excluded.source;

-- ---------------------------------------------------------------------------
-- Boron is NOT changed here, and that is the point
-- ---------------------------------------------------------------------------
-- The third photograph is a 25 kg sack of Etimaden ETIFERT-B15, sodium
-- tetraborate pentahydrate, Na2B4O7.5H2O, "Boron (as B): 15.0%".
--
-- The app carries boron under `solubor` at 20.5%, which is U.S. Borax
-- Solubor: disodium octaborate tetrahydrate. These are different compounds,
-- not two grades of one — 15.0% matches the pentahydrate's own stoichiometry
-- of 14.85%, so the bag is exactly what it says it is.
--
-- If this sack is what the farm has been recording as Solubor, then every
-- boron figure the app has shown is overstated by 36.7%, and the fix is both
-- a new percentage and a rename of the catalogue row. If the farm carries
-- both, it needs two rows, and past uses have to be split between them by
-- hand because the draws do not say which sack they came off.
--
-- Those are different corrections and only Jamie can say which is needed, so
-- nothing boron is touched until he answers. Changing it on a guess would
-- restate the history of every foliar round at MAP 9.
