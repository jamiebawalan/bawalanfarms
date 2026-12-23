-- ---------------------------------------------------------------------------
-- Plot 6 re-measured: 6,550 sqm
-- ---------------------------------------------------------------------------
-- Jamie gives plot 6 as 6,550 sqm. It has stood at 7,370.0 since the boundary
-- was traced in New Farm Mapping 2.0 (0020), which is 820 sqm more.
--
-- This is recorded as a new effective-dated row rather than an edit of the
-- 2015-01-01 one. Areas are effective-dated precisely so that a later
-- measurement does not reach back and re-share overhead across months that
-- have already been reported on: every expense up to today keeps splitting on
-- 7,370.0, and everything from today on uses 6,550. That is the same reasoning
-- DECISIONS.md gives for setting plot 27's area now rather than backdating it.
--
-- To make it a correction of the old figure instead -- the number was always
-- wrong, and the land did not change -- update the 2015-01-01 row in place, as
-- 0016 did, and drop this one. Every past area-weighted report moves if you do.
--
-- What this does NOT change: plot 6's traced boundary still measures 7,370.0,
-- so the map draws a shape that no longer matches the plot's area. Since 0020
-- the rule is that the map wins, so the polygon should be redrawn in Google
-- Earth and re-imported, and until it is, a re-import of the boundaries would
-- not overwrite this row -- 0020 is a one-off migration, not a trigger -- but
-- the two numbers stay apart. The disagreement is deliberate and visible
-- rather than quietly resolved either way.
--
-- Safe to run twice: the row is keyed by plot and effective date.

insert into plot_areas (plot_id, effective_from, area_sqm, note)
select p.id, date '2026-12-23', 6550, 'Re-measured. Boundary still traces 7,370.0 and needs redrawing.'
  from plots p
 where p.code = '6'
on conflict (plot_id, effective_from) do update
  set area_sqm = excluded.area_sqm,
      note = excluded.note;

do $$
declare
  before_sqm numeric;
  after_sqm  numeric;
begin
  select plot_area_on(p.id, date '2026-12-22') into before_sqm
    from plots p where p.code = '6';
  select plot_area_on(p.id, date '2026-12-23') into after_sqm
    from plots p where p.code = '6';
  if before_sqm <> 7370.0 then
    raise exception 'plot 6 was % sqm the day before, expected 7370.0', before_sqm;
  end if;
  if after_sqm <> 6550 then
    raise exception 'plot 6 is % sqm from today, expected 6550', after_sqm;
  end if;
end $$;

select a.effective_from, a.area_sqm, a.note
  from plot_areas a join plots p on p.id = a.plot_id
 where p.code = '6'
 order by a.effective_from;
