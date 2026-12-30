-- 0051_lab_ranges.sql — what a result should have been.
--
-- 0042 put the laboratory's numbers on the plot page and deliberately stopped
-- there: a figure with no target beside it is a number, not a finding. "Iron
-- 147.65 mg/kg" tells the farm nothing until it also says what iron ought to
-- be. So this is the other half — the band each determination falls into, and
-- the range that band covers.
--
-- A table rather than constants in code, because the farm will keep moving
-- these. Published D-leaf targets vary with plant maturity and sampling
-- method, the consultant will have opinions, and Del Monte's own internal
-- standards are not the ones in anybody's PDF. A band that changes is a row.
--
-- `source` is not decoration. A target the farm cannot trace is a target
-- nobody can argue with, which is the worst kind: every row says where its
-- numbers came from, so a figure can be challenged by challenging its source.

do $$
begin
  if not exists (select 1 from pg_type where typname = 'lab_band') then
    create type lab_band as enum ('very_low', 'suboptimal', 'optimal', 'high');
  end if;
end $$;

create table if not exists lab_ranges (
  determination text not null references lab_determinations(code) on delete cascade,
  band          lab_band not null,
  -- Must equal the determination's own unit. See the trigger below: this is
  -- the whole reason a soil potassium target in ppm cannot be quietly laid
  -- against a certificate that reports cmol/kg.
  unit          text not null,
  -- Inclusive. Null means the band is open at that end — there is no floor
  -- below "very low" and no ceiling above "high".
  lower_value   numeric(12,4),
  -- Exclusive, so bands meet without overlapping or leaving a gap: a value of
  -- exactly 200 is "high" when optimal runs 100 to 200.
  upper_value   numeric(12,4),
  source        text not null check (length(btrim(source)) > 0),
  note          text,
  primary key (determination, band),
  constraint lab_range_has_an_end check (lower_value is not null or upper_value is not null),
  constraint lab_range_runs_upward
    check (lower_value is null or upper_value is null or lower_value < upper_value)
);

-- ---------------------------------------------------------------------------
-- A target in the wrong unit is not a target
-- ---------------------------------------------------------------------------
-- The protocol asks about soil potassium in ppm; the BSWM certificate reports
-- exchangeable potassium in cmol/kg. Those are different quantities, and a
-- band stored in one and compared against the other would colour a result
-- green on arithmetic nobody did. The database refuses it outright rather
-- than leaving the screen to notice.

create or replace function check_lab_range_unit()
returns trigger language plpgsql as $$
declare
  det_unit text;
begin
  select unit into det_unit from lab_determinations where code = new.determination;
  if det_unit is distinct from new.unit then
    raise exception
      'a % range for % cannot be compared with a result reported in %',
      new.unit, new.determination,
      case when det_unit = '' then 'no unit' else det_unit end;
  end if;
  return new;
end $$;

drop trigger if exists lab_ranges_unit_matches on lab_ranges;
create trigger lab_ranges_unit_matches
  before insert or update on lab_ranges
  for each row execute function check_lab_range_unit();

-- ---------------------------------------------------------------------------
-- Bands cannot overlap
-- ---------------------------------------------------------------------------
-- Two bands covering the same number means the colour on the screen depends
-- on row order, which is no answer at all.

create or replace function check_lab_range_overlap()
returns trigger language plpgsql as $$
declare
  clash text;
begin
  select r.band::text into clash
  from lab_ranges r
  where r.determination = new.determination
    and r.band <> new.band
    and coalesce(new.lower_value, '-Infinity'::numeric) < coalesce(r.upper_value, 'Infinity'::numeric)
    and coalesce(r.lower_value, '-Infinity'::numeric) < coalesce(new.upper_value, 'Infinity'::numeric)
  limit 1;
  if clash is not null then
    raise exception 'the % band for % overlaps the % band',
      new.band, new.determination, clash;
  end if;
  return new;
end $$;

drop trigger if exists lab_ranges_do_not_overlap on lab_ranges;
create trigger lab_ranges_do_not_overlap
  before insert or update on lab_ranges
  for each row execute function check_lab_range_overlap();

-- ---------------------------------------------------------------------------
-- The leaf-tissue targets the farm has supplied
-- ---------------------------------------------------------------------------
-- Nitrogen 1.5-2.5%, potassium 3-6.5%, magnesium 0.3-0.6%, iron 100-200 ppm
-- (mg/kg, the same quantity under another name). These come from the D-leaf
-- analysis Jamie had done of the November 2026 results, which is explicit that
-- its working targets are selected from published pineapple D-leaf guidelines,
-- vary with plant maturity and sampling method, and are not confirmed Del
-- Monte internal standards. `source` says so on every row, because a target
-- nobody can trace is a target nobody can argue with.
--
-- Where "very low" starts is NOT in that analysis. It gives one recommended
-- range per nutrient and nothing below it, so the floor below is a rule of
-- thumb and is labelled as one: 70 percent of the range's minimum. It lives in
-- one place, the factor below, so moving it is one number and a re-run.

do $$
declare
  -- Below this fraction of the recommended minimum, a result reads "very low"
  -- rather than "suboptimal". A rule of thumb, not agronomy: change it here.
  very_low_factor constant numeric := 0.70;
  guidelines constant text :=
    'D-leaf analysis of the Nov 2026 tissue results: working targets from '
    'published pineapple D-leaf guidelines, which vary with plant maturity and '
    'sampling method. Not a confirmed Del Monte internal standard.';
  thumb constant text :=
    'Floor below the recommended range, set at 70 percent of its minimum. A '
    'rule of thumb chosen while building this screen, not from the analysis.';
  t record;
begin
  for t in
    select * from (values
      ('tissue_n',  '%',     1.5::numeric, 2.5::numeric),
      ('tissue_k',  '%',     3.0,          6.5),
      ('tissue_mg', '%',     0.3,          0.6),
      ('tissue_fe', 'mg/kg', 100,          200)
    ) as v(determination, unit, low, high)
  loop
    insert into lab_ranges (determination, band, unit, lower_value, upper_value, source)
    values
      (t.determination, 'very_low',   t.unit, null, t.low * very_low_factor, thumb),
      (t.determination, 'suboptimal', t.unit, t.low * very_low_factor, t.low, thumb),
      (t.determination, 'optimal',    t.unit, t.low, t.high, guidelines),
      (t.determination, 'high',       t.unit, t.high, null, guidelines)
    on conflict (determination, band) do nothing;
  end loop;
end $$;

-- Soil has no targets at all, deliberately.
--
-- The protocol does carry soil numbers, but they are fertiliser decision
-- rules ("DAP only if soil P is below 12 ppm"), not nutritional targets, and
-- the one for potassium is in ppm against a certificate reported in cmol/kg.
-- Turning a rule about which sack to open into an optimal-or-not verdict about
-- the ground would be inventing agronomy, so a soil result shows its number
-- and says it has no target on file. That is true, and it is the thing a
-- person needs to know before acting on the screen.

-- Guard the seed: four determinations, four bands each, and the bands must
-- cover the number line without a gap.
do $$
declare n integer;
begin
  select count(*) into n from lab_ranges;
  if n <> 16 then
    raise exception 'expected 16 range rows, got %', n;
  end if;
  select count(*) into n from lab_ranges where band = 'optimal' and
    (lower_value is null or upper_value is null);
  if n <> 0 then
    raise exception 'every optimal band must be bounded at both ends';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
do $$
begin
  alter table lab_ranges enable row level security;
  alter table lab_ranges force row level security;
  revoke all on table lab_ranges from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table lab_ranges from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update, delete on table lab_ranges to authenticated;
  end if;
  drop policy if exists lab_ranges_read on lab_ranges;
  create policy lab_ranges_read on lab_ranges for select using (is_allowed());
  -- Changing a target changes what every past result means, so it stays with
  -- the owners, like the results themselves.
  drop policy if exists lab_ranges_write on lab_ranges;
  create policy lab_ranges_write on lab_ranges
    for all using (is_owner()) with check (is_owner());
end $$;

comment on table lab_ranges is
  'What a determination should read, band by band. Every row names its source, '
  'because a target nobody can trace is a target nobody can argue with.';
comment on column lab_ranges.upper_value is
  'Exclusive, so bands meet without overlapping: 200 is high when optimal '
  'runs 100 to 200.';
