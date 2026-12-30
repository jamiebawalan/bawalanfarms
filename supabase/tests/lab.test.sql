-- lab.test.sql — proves the laboratory results landed against the right plots
-- and that the schema refuses a result filed under the wrong kind of report.
-- Run with: ./scripts/db-test.sh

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

create or replace function assert_lab_rejects(stmt text, label text)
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
-- The three reports of November 2026
-- ---------------------------------------------------------------------------

select assert_equal(
  (select count(*)::int from lab_reports), 3,
  'the three certificates are on file');

select assert_equal(
  (select count(*)::int from lab_results), 30,
  'thirty results across the three reports');

select assert_equal(
  (select count(distinct plot_id)::int from lab_results), 7,
  'seven plots were tested');

-- The reports list their plots in different column orders, so the one thing
-- worth proving is that a value sits against the plot the certificate names.
-- Plot 14 is first on 0828 and third on 0829; plot 7 is second and fifth.
select assert_equal(
  (select l.value from lab_results l
     join plots p on p.id = l.plot_id
     join lab_reports r on r.id = l.report_id
    where p.code = '14' and r.report_no = '2026-W-PTC-0828'
      and l.determination = 'tissue_k'),
  1.8200::numeric(12,4),
  'plot 14 carries its own potassium, not the column beside it');

select assert_equal(
  (select l.value from lab_results l
     join plots p on p.id = l.plot_id
     join lab_reports r on r.id = l.report_id
    where p.code = '7' and r.report_no = '2026-W-PTC-0829'
      and l.determination = 'tissue_fe'),
  450.8800::numeric(12,4),
  'plot 7 carries its own iron from the report that lists it last');

select assert_equal(
  (select l.value from lab_results l
     join plots p on p.id = l.plot_id
    where p.code = '17' and l.determination = 'soil_ph'),
  7.2800::numeric(12,4),
  'plot 17 soil pH is the figure on the certificate');

-- Plot 17 and 18 are the only soil samples; the five tissue plots have none.
select assert_equal(
  (select count(*)::int from lab_results l
     join lab_reports r on r.id = l.report_id
    where r.kind = 'soil'), 10,
  'the soil report covers two plots and five determinations each');

-- The soil report's analysis dates run backwards on the paper. They are kept
-- word for word rather than parsed, so the certificate can be reconciled.
select assert_equal(
  (select analysis_note from lab_reports where report_no = '2026-S-SC-0827'),
  'Date of Analysis: Dec 14 - Nov 25, 2026',
  'the laboratory''s own analysis dates are kept verbatim');

-- ---------------------------------------------------------------------------
-- What the schema refuses
-- ---------------------------------------------------------------------------

select assert_lab_rejects($$
  insert into lab_results (report_id, plot_id, determination, value)
  select r.id, p.id, 'tissue_n', 1.2
  from lab_reports r, plots p
  where r.report_no = '2026-S-SC-0827' and p.code = '17'
$$, 'a tissue determination cannot go on a soil report');

select assert_lab_rejects($$
  insert into lab_reports (report_no, kind, sampled_on)
  values ('2026-S-SC-0827', 'soil', date '2026-11-09')
$$, 'the same certificate cannot be entered twice');

select assert_lab_rejects($$
  insert into lab_results (report_id, plot_id, determination, value)
  select r.id, p.id, 'zinc', 1.2
  from lab_reports r, plots p
  where r.report_no = '2026-W-PTC-0828' and p.code = '14'
$$, 'a determination the catalogue does not list is refused');

select assert_lab_rejects($$
  insert into lab_reports (report_no, kind, sampled_on)
  values ('2027-S-SC-0001', 'soil', current_date + 400)
$$, 'a sampling date years in the future is refused');

drop function assert_lab_rejects(text, text);

-- ---------------------------------------------------------------------------
-- Targets (0051)
-- ---------------------------------------------------------------------------
-- Only iron has one. The analysis the farm supplied gives a range for iron and
-- ratings for everything else, and a rating is not a range.

create or replace function assert_lab_rejects(stmt text, label text)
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

select assert_equal(
  (select count(distinct determination)::int from lab_ranges), 4,
  'the four leaf-tissue nutrients have targets');

select assert_equal(
  (select count(*)::int from lab_ranges r
     join lab_determinations d on d.code = r.determination
    where d.kind = 'soil'),
  0, 'soil has no targets, because the farm has supplied none');

-- The seeded floor is a rule of thumb and says so, so it can be found and
-- changed without reading the migration.
select assert_equal(
  (select count(*)::int from lab_ranges
    where band in ('very_low', 'suboptimal') and source like 'Floor below%'),
  8, 'the very-low floor names itself as a rule of thumb');

-- The five iron results read the way the analysis read them: plots 10, 14 and
-- 24 normal, plots 7 and 23 high.
-- Every stored result lands in exactly one band: no gaps, no overlaps, across
-- the real numbers rather than invented ones.
create or replace function band_of(det text, v numeric) returns text
language sql stable as $$
  select r.band::text
  from lab_ranges r
  join lab_determinations d on d.code = r.determination
  where r.determination = det and r.unit = d.unit
    and (r.lower_value is null or v >= r.lower_value)
    and (r.upper_value is null or v < r.upper_value)
$$;

select assert_equal(
  (select count(*)::int from lab_results l
     join lab_determinations d on d.code = l.determination
    where d.kind = 'tissue' and band_of(l.determination, l.value) is null),
  0, 'every tissue result lands in a band');

-- Iron, read exactly as the analysis read it: plots 10, 14 and 24 in range,
-- plots 7 and 23 above it.
select assert_equal(band_of('tissue_fe', 102.32), 'optimal', 'plot 10 iron is in range');
select assert_equal(band_of('tissue_fe', 147.65), 'optimal', 'plot 14 iron is in range');
select assert_equal(band_of('tissue_fe', 195.61), 'optimal', 'plot 24 iron is in range');
select assert_equal(band_of('tissue_fe', 450.88), 'high', 'plot 7 iron is above the range');
select assert_equal(band_of('tissue_fe', 455.61), 'high', 'plot 23 iron is above the range');

-- Potassium: plot 14 at 1.82 is below 70 percent of the 3.0 floor; plot 24 at
-- 2.63 is between the floor and the range; the other three are in it.
select assert_equal(band_of('tissue_k', 1.82), 'very_low', 'plot 14 potassium is very low');
select assert_equal(band_of('tissue_k', 2.63), 'suboptimal', 'plot 24 potassium is below the range');
select assert_equal(band_of('tissue_k', 3.16), 'optimal', 'plot 7 potassium is in range');

-- Magnesium: every plot is under 0.21, which is 70 percent of the 0.3 floor.
select assert_equal(
  (select count(*)::int from lab_results
    where determination = 'tissue_mg' and band_of('tissue_mg', value) = 'very_low'),
  5, 'all five plots are very low on magnesium');

-- Nitrogen: every plot is below the 1.5 floor. Plot 24's 1.09 is the lowest
-- and still clears 70 percent of it (1.05) by four hundredths, so nothing is
-- "very low" — which is worth knowing, because the ratings table that came
-- with these ranges called four of the five plots adequate.
select assert_equal(
  (select count(*)::int from lab_results
    where determination = 'tissue_n' and band_of('tissue_n', value) = 'optimal'),
  0, 'no plot reaches the nitrogen range');
select assert_equal(band_of('tissue_n', 1.09), 'suboptimal',
  'plot 24 nitrogen is below the range but clears the very-low floor');
select assert_equal(
  (select count(*)::int from lab_results
    where determination = 'tissue_n' and band_of('tissue_n', value) = 'suboptimal'),
  5, 'all five plots are below the nitrogen range');
select assert_equal(band_of('tissue_n', 1.47), 'suboptimal', 'plot 10 nitrogen is below the range');

drop function band_of(text, numeric);

select assert_lab_rejects($$
  insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
  values ('soil_exch_k', 'optimal', 'ppm', 100, 200, 'the protocol')
$$, 'a ppm target cannot be stored against a cmol/kg determination');

select assert_lab_rejects($$
  insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
  values ('tissue_fe', 'very_low', 'mg/kg', 50, 150, 'invented')
$$, 'a band that overlaps another is refused');

select assert_lab_rejects($$
  insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
  values ('tissue_n', 'optimal', '%', 1.8, 1.3, 'backwards')
$$, 'a band that runs downward is refused');

select assert_lab_rejects($$
  insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
  values ('tissue_n', 'optimal', '%', null, null, 'unbounded')
$$, 'a band with no end at all is refused');

select assert_lab_rejects($$
  insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
  values ('tissue_n', 'optimal', '%', 1.3, 1.8, '   ')
$$, 'a target with no source is refused');

drop function assert_lab_rejects(text, text);
