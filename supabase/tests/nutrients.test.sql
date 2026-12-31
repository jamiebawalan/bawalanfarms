-- nutrients.test.sql — proves the analyses seeded by 0048 are the ones the
-- plot page will add up, and that the table refuses a figure that cannot be a
-- percentage. Run with: ./scripts/db-test.sh

\set ON_ERROR_STOP on
set client_min_messages to notice;

create or replace function assert_equal(got anyelement, want anyelement, label text)
returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception 'TEST FAILED: % — got %, wanted %', label, got, want;
  end if;
  raise notice 'ok  %', label;
end;
$$;

create or replace function assert_nutrient_rejects(stmt text, label text)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
    raise exception 'TEST FAILED: % was accepted but should have been rejected', label;
  exception
    when others then
      if sqlerrm like 'TEST FAILED%' then raise; end if;
      raise notice 'ok  %', label;
  end;
end;
$$;

-- ---------------------------------------------------------------------------
-- The grades on the sacks
-- ---------------------------------------------------------------------------

select assert_equal(
  (select percent from input_nutrients where input_type = 'urea' and nutrient = 'n'),
  46::numeric(6,3),
  'urea is 46% nitrogen, as 46-0-0 says');

select assert_equal(
  (select percent from input_nutrients where input_type = 'dap' and nutrient = 'p2o5'),
  46::numeric(6,3),
  'DAP carries its phosphorus as P2O5, not as P');

-- The sulfur in ammonium sulfate is the whole reason this table is not just
-- the grade parsed out of the label: 21-0-0 says nothing about it, and it is
-- the farm's main source of the stuff.
select assert_equal(
  (select percent from input_nutrients where input_type = 'fert_21_0_0' and nutrient = 's'),
  24::numeric(6,3),
  'ammonium sulfate brings sulfur its grade never mentions');

select assert_equal(
  (select count(*)::int from input_nutrients where input_type = 'epsom'),
  2,
  'Epsom salt carries both magnesium and sulfur');

-- ---------------------------------------------------------------------------
-- Deliberately unanalysed
-- ---------------------------------------------------------------------------
-- Absent, not zero. The plot page says so on the screen; if somebody ever
-- seeds a guess for one of these, this is where it gets caught.

-- Zinc and iron were read off the sacks on 31 Dec 2026 (0053). Rock phosphate
-- still has no photograph, and total against available P2O5 is an order of
-- magnitude, so it stays absent.
select assert_equal(
  (select count(*)::int from input_nutrients where input_type = 'rock_phos'),
  0,
  'rock phosphate still waits for its label');

-- The heptahydrate, not the monohydrate. Had 0048 guessed, it would have been
-- out by 60%.
select assert_equal(
  (select percent from input_nutrients where input_type = 'zinc_sulfate' and nutrient = 'zn'),
  22::numeric(6,3),
  'zinc sulfate is the heptahydrate, 22% zinc');

select assert_equal(
  (select percent from input_nutrients where input_type = 'iron_sulfate' and nutrient = 'fe'),
  18.88::numeric(6,3),
  'iron is calculated from the bag purity, not read off it');

-- A figure derived from a purity must say so, or nobody can tell a year later
-- whether it was read or worked out.
select assert_equal(
  (select count(*)::int from input_nutrients
    where input_type = 'iron_sulfate' and source not like 'Calculated%'),
  0,
  'the calculated figures say they are calculated');

-- Boron stays as 0048 seeded it until Jamie says whether the Etifert-B15 sack
-- is what the app records as Solubor. The two are different compounds, and
-- 15.0% against 20.5% would restate every foliar round at MAP 9.
select assert_equal(
  (select percent from input_nutrients where input_type = 'solubor' and nutrient = 'b'),
  20.5::numeric(6,3),
  'boron is left alone pending the question about which borate it is');

select assert_equal(
  (select count(*)::int from input_nutrients n
     join input_types t on t.code = n.input_type
    where t.category <> 'care'),
  0,
  'nothing on the protection or forcing shelves is given an analysis');

-- ---------------------------------------------------------------------------
-- The oxides
-- ---------------------------------------------------------------------------

select assert_equal(
  (select element_factor from nutrients where code = 'k2o'),
  0.8301::numeric(6,4),
  'K2O converts to the potassium a laboratory reports');

select assert_equal(
  (select count(*)::int from nutrients where element is not null),
  2,
  'only phosphorus and potassium are reported as oxides');

select assert_equal(
  (select element from nutrients where code = 'n'),
  null::text,
  'nitrogen is already an element and is never converted');

-- ---------------------------------------------------------------------------
-- What the table refuses
-- ---------------------------------------------------------------------------

select assert_nutrient_rejects($$
  insert into input_nutrients (input_type, nutrient, percent, source)
  values ('urea', 'n', 146, 'nonsense')
$$, 'a product cannot be 146% of one nutrient');

select assert_nutrient_rejects($$
  insert into input_nutrients (input_type, nutrient, percent, source)
  values ('urea', 'k2o', 10, '')
$$, 'a figure has to say where it came from');

select assert_nutrient_rejects($$
  insert into input_nutrients (input_type, nutrient, percent, source)
  values ('not_a_product', 'n', 10, 'nonsense')
$$, 'an analysis cannot name a product the shed does not carry');

select assert_nutrient_rejects($$
  insert into nutrients (code, label, symbol, element, sort_order)
  values ('x', 'X', 'X', 'P', 999)
$$, 'an element without its conversion factor is refused');

-- A product's analysis has to be a real percentage of it: nothing here should
-- ever add up past 100.
select assert_equal(
  (select count(*)::int from (
     select input_type from input_nutrients group by input_type
      having sum(percent) > 100) over_full),
  0,
  'no product is more than 100% nutrient');

drop function assert_nutrient_rejects(text, text);
