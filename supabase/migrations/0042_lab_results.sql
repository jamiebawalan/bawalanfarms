-- 0042_lab_results.sql — what the laboratory actually said about each plot.
--
-- The protocol has leaned on lab numbers from the start: lime and rock
-- phosphate at MAP -4 come off the soil-test matrix, the MAP 2 choice between
-- DAP and ammonium sulfate is decided by soil P, the MOP rate by soil K, and
-- the extra urea or potash at MAP 8 by whether the MAP 7 tissue test "came
-- back low". Until now none of those numbers were anywhere in the app. The
-- activity that takes the sample was seeded; the result came back as a PDF on
-- somebody's phone, and the decision it was supposed to drive was made from
-- memory or not at all.
--
-- Three tables rather than a column on plots:
--
--   lab_reports        one certificate from the laboratory
--   lab_determinations what can be measured, and in what unit
--   lab_results        one number: this report, this plot, this determination
--
-- The report is its own row because a report is the unit the farm receives,
-- files and would have to go back to. It carries one sampling date for every
-- plot on it and one report number, and when a figure looks wrong that number
-- is what gets quoted to the lab.
--
-- The result is long rather than wide — a column per nutrient would need a
-- migration every time a lab reports something new, and these two reports
-- already disagree about which determinations they carry. Long also makes
-- "plot 14 over time" a single ordinary query.

-- ---------------------------------------------------------------------------
-- Soil or tissue
-- ---------------------------------------------------------------------------
-- Not cosmetic. They are different samples, different units and different
-- thresholds: 1.45% nitrogen in a leaf and 10 mg/kg phosphorus in the ground
-- answer different questions, and a screen that mixed them would be read
-- wrongly. Every determination belongs to exactly one of them.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'lab_report_kind') then
    create type lab_report_kind as enum ('soil', 'tissue');
  end if;
end $$;

create table if not exists lab_reports (
  id            uuid primary key default gen_random_uuid(),
  -- The laboratory's own number, e.g. '2026-S-SC-0827'. Unique because it is
  -- what identifies the certificate to the lab, and re-entering the same PDF
  -- twice is the obvious mistake to make.
  report_no     text not null unique check (length(btrim(report_no)) > 0),
  kind          lab_report_kind not null,
  laboratory    text not null default 'BSWM',
  -- When the sample was taken in the field. This is the date the numbers are
  -- about; issued_on is only when the paper arrived.
  sampled_on    date not null,
  issued_on     date,
  -- The lab's own wording for its analysis dates, kept verbatim rather than
  -- parsed into two columns. See the note on the soil report below: one of
  -- these ranges does not make sense, and a date column would have had to
  -- either refuse the report or quietly invent a date.
  analysis_note text,
  note          text,
  created_at    timestamptz not null default now(),
  created_by    text references app_users(email),
  constraint lab_report_sampled_in_range
    check (sampled_on >= date '2015-01-01' and sampled_on <= current_date + 30)
);

-- ---------------------------------------------------------------------------
-- What can be measured
-- ---------------------------------------------------------------------------
-- A catalogue, like activities and input types, so a lab reporting zinc next
-- year is one row and not a migration. The unit lives here because it is a
-- property of the determination and never of the sample: exchangeable
-- potassium is cmol/kg whoever ran it, and a number stored without its unit is
-- the one way this table could become actively misleading.

create table if not exists lab_determinations (
  code       text primary key,
  label      text not null,
  unit       text not null,
  kind       lab_report_kind not null,
  -- The method the BSWM reports name. Informational: the farm does not act on
  -- it, but a figure that has to be defended is defended with it.
  method     text,
  sort_order integer not null,
  active     boolean not null default true
);

insert into lab_determinations (code, label, unit, kind, method, sort_order) values
  ('soil_ph',      'pH (H2O, 1:1)',           '',         'soil',
   'Potentiometric (Thomas SSSA, 1996)', 10),
  ('soil_avail_p', 'Available phosphorus',    'mg/kg',    'soil',
   'Olsen, UV-Vis (GLOSOLAN-SOP-10, 2021)', 20),
  ('soil_exch_k',  'Exchangeable potassium',  'cmol/kg',  'soil',
   'Ammonium acetate, pH 7, AES (Helmke and Sparks, SSSA, 1996)', 30),
  ('soil_exch_ca', 'Exchangeable calcium',    'cmol/kg',  'soil',
   'Ammonium acetate, pH 7, AES (Helmke and Sparks, SSSA, 1996)', 40),
  ('soil_exch_mg', 'Exchangeable magnesium',  'cmol/kg',  'soil',
   'Ammonium acetate, pH 7, AES (Helmke and Sparks, SSSA, 1996)', 50),
  ('tissue_n',     'Total nitrogen',          '%',        'tissue',
   'Kjeldahl (FAO Chapter 4)', 110),
  ('tissue_k',     'Total potassium',         '%',        'tissue',
   'Flame Emission Spectrometry (FAO Chapter 4)', 120),
  ('tissue_mg',    'Total magnesium',         '%',        'tissue',
   'Flame Atomic Absorption Spectrometry (FAO Chapter 4)', 130),
  ('tissue_fe',    'Iron',                    'mg/kg',    'tissue',
   'Flame Atomic Absorption Spectrometry (FAO Chapter 4)', 140)
on conflict (code) do nothing;

-- ---------------------------------------------------------------------------
-- The numbers
-- ---------------------------------------------------------------------------

create table if not exists lab_results (
  report_id     uuid not null references lab_reports(id) on delete cascade,
  plot_id       uuid not null references plots(id) on delete restrict,
  determination text not null references lab_determinations(code),
  -- The laboratory's code for this particular sample, e.g.
  -- 'S338-002-4A-091126-07201-1'. One per plot per report, and the only
  -- handle the lab has on a single bag.
  lab_code      text,
  value         numeric(12,4) not null,
  primary key (report_id, plot_id, determination)
);

create index if not exists lab_results_by_plot
  on lab_results (plot_id, determination);

-- A report's determinations must match its kind. Without this a tissue
-- nitrogen could be filed under a soil report and would then be drawn on a
-- chart next to a pH.
create or replace function check_lab_result_kind()
returns trigger language plpgsql as $$
declare
  report_kind lab_report_kind;
  det_kind    lab_report_kind;
begin
  select kind into report_kind from lab_reports where id = new.report_id;
  select kind into det_kind from lab_determinations where code = new.determination;
  if report_kind is distinct from det_kind then
    raise exception '% is a % determination and cannot go on a % report',
      new.determination, det_kind, report_kind;
  end if;
  return new;
end $$;

drop trigger if exists lab_results_kind_matches on lab_results;
create trigger lab_results_kind_matches
  before insert or update on lab_results
  for each row execute function check_lab_result_kind();

-- ---------------------------------------------------------------------------
-- The three reports in hand
-- ---------------------------------------------------------------------------
-- All three were sampled on 09 Nov 2026 and issued in December. Each lists its
-- plots in its own column order, so every value below is written against the
-- plot code from the report's "Sample Identification" row, never its position.
--
-- The soil report's analysis dates read "Dec 14 - Nov 25, 2026", which runs
-- backwards and is a typo on the certificate. It is kept word for word in
-- analysis_note; nothing in the app reads it.

insert into lab_reports (report_no, kind, sampled_on, issued_on, analysis_note, note) values
  ('2026-S-SC-0827', 'soil',   date '2026-11-09', date '2026-12-18',
   'Date of Analysis: Dec 14 - Nov 25, 2026',
   'Soil chemical test, sampling site Batas. The analysis dates on the '
   'certificate run backwards and look like a typo at the laboratory.'),
  ('2026-W-PTC-0828', 'tissue', date '2026-11-09', date '2026-12-23',
   'Date of Analysis: Dec 22, 2026', 'Plant tissue test: potassium and magnesium.'),
  ('2026-W-PTC-0829', 'tissue', date '2026-11-09', date '2026-12-22',
   'Date of Analysis: Dec 15 - 22, 2026', 'Plant tissue test: iron and nitrogen.')
on conflict (report_no) do nothing;

-- Soil, report 2026-S-SC-0827: plots 17 and 18.
insert into lab_results (report_id, plot_id, determination, lab_code, value)
select r.id, p.id, v.determination, v.lab_code, v.value
from (values
  ('17', 'S338-002-4A-091126-07201-1', 'soil_ph',       7.28),
  ('17', 'S338-002-4A-091126-07201-1', 'soil_avail_p', 10.22),
  ('17', 'S338-002-4A-091126-07201-1', 'soil_exch_k',   0.88),
  ('17', 'S338-002-4A-091126-07201-1', 'soil_exch_ca', 14.07),
  ('17', 'S338-002-4A-091126-07201-1', 'soil_exch_mg',  5.20),
  ('18', 'S338-002-4A-091126-07202-2', 'soil_ph',       7.46),
  ('18', 'S338-002-4A-091126-07202-2', 'soil_avail_p', 10.01),
  ('18', 'S338-002-4A-091126-07202-2', 'soil_exch_k',   1.04),
  ('18', 'S338-002-4A-091126-07202-2', 'soil_exch_ca', 14.43),
  ('18', 'S338-002-4A-091126-07202-2', 'soil_exch_mg',  5.54)
) as v(plot_code, lab_code, determination, value)
join plots p on p.code = v.plot_code
cross join (select id from lab_reports where report_no = '2026-S-SC-0827') r
on conflict do nothing;

-- Tissue, report 2026-W-PTC-0828: potassium and magnesium, plots 14, 7, 10,
-- 24, 23 in that order on the certificate.
insert into lab_results (report_id, plot_id, determination, lab_code, value)
select r.id, p.id, v.determination, v.lab_code, v.value
from (values
  ('14', 'P339-005-4A-091126-07203-1', 'tissue_k',  1.82),
  ('14', 'P339-005-4A-091126-07203-1', 'tissue_mg', 0.15),
  ('7',  'P339-005-4A-091126-07204-2', 'tissue_k',  3.16),
  ('7',  'P339-005-4A-091126-07204-2', 'tissue_mg', 0.13),
  ('10', 'P339-005-4A-091126-07205-3', 'tissue_k',  3.59),
  ('10', 'P339-005-4A-091126-07205-3', 'tissue_mg', 0.18),
  ('24', 'P339-005-4A-091126-07206-4', 'tissue_k',  2.63),
  ('24', 'P339-005-4A-091126-07206-4', 'tissue_mg', 0.18),
  ('23', 'P339-005-4A-091126-07207-5', 'tissue_k',  3.61),
  ('23', 'P339-005-4A-091126-07207-5', 'tissue_mg', 0.14)
) as v(plot_code, lab_code, determination, value)
join plots p on p.code = v.plot_code
cross join (select id from lab_reports where report_no = '2026-W-PTC-0828') r
on conflict do nothing;

-- Tissue, report 2026-W-PTC-0829: iron and nitrogen, plots 24, 23, 14, 10, 7
-- in that order on the certificate — a different order from 0828, which is
-- why these are matched by plot code.
insert into lab_results (report_id, plot_id, determination, lab_code, value)
select r.id, p.id, v.determination, v.lab_code, v.value
from (values
  ('24', 'P340-005-4A-091126-07208-1', 'tissue_fe', 195.61),
  ('24', 'P340-005-4A-091126-07208-1', 'tissue_n',    1.09),
  ('23', 'P340-005-4A-091126-07209-2', 'tissue_fe', 455.61),
  ('23', 'P340-005-4A-091126-07209-2', 'tissue_n',    1.35),
  ('14', 'P340-005-4A-091126-07210-3', 'tissue_fe', 147.65),
  ('14', 'P340-005-4A-091126-07210-3', 'tissue_n',    1.45),
  ('10', 'P340-005-4A-091126-07211-4', 'tissue_fe', 102.32),
  ('10', 'P340-005-4A-091126-07211-4', 'tissue_n',    1.47),
  ('7',  'P340-005-4A-091126-07212-5', 'tissue_fe', 450.88),
  ('7',  'P340-005-4A-091126-07212-5', 'tissue_n',    1.40)
) as v(plot_code, lab_code, determination, value)
join plots p on p.code = v.plot_code
cross join (select id from lab_reports where report_no = '2026-W-PTC-0829') r
on conflict do nothing;

-- Guard the seed against a mis-keyed plot code: seven plots were tested, and
-- every row above must have found one.
do $$
declare n integer;
begin
  select count(*) into n from lab_results;
  if n <> 30 then
    raise exception 'expected 30 lab results from the three reports, got %', n;
  end if;
  select count(distinct plot_id) into n from lab_results;
  if n <> 7 then
    raise exception 'expected 7 plots across the three reports, got %', n;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
-- Read by anyone who can use the app. Writing is left to the owners for now:
-- these arrive as a PDF a few times a year and are typed in from it, and there
-- is no screen that enters one yet.
do $$
declare t text;
begin
  foreach t in array array['lab_reports', 'lab_determinations', 'lab_results'] loop
    execute format('alter table %I enable row level security', t);
    execute format('alter table %I force row level security', t);
    execute format('revoke all on table %I from public', t);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on table %I from anon', t);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format(
        'grant select, insert, update, delete on table %I to authenticated', t);
    end if;
    execute format('drop policy if exists %I on %I', t || '_read', t);
    execute format(
      'create policy %I on %I for select using (is_allowed())', t || '_read', t);
    execute format('drop policy if exists %I on %I', t || '_write', t);
    execute format(
      'create policy %I on %I for all using (is_owner()) with check (is_owner())',
      t || '_write', t);
  end loop;
end $$;

comment on table lab_reports is
  'One certificate from the laboratory. The report number is what gets quoted '
  'back to the lab when a figure looks wrong.';
comment on table lab_determinations is
  'What a laboratory can measure, and in what unit. A catalogue so a new '
  'nutrient is a row and not a migration.';
comment on table lab_results is
  'One number: this report, this plot, this determination. Long rather than '
  'wide, because the reports disagree about which determinations they carry.';
