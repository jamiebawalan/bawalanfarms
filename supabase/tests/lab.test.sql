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
