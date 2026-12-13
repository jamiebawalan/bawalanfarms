-- 0040_plot_review.sql — a record that a cost's plot was actually looked at.
--
-- Two kinds of cost carry no plot. An entry whose allocation rows are missing
-- altogether, which is invisible everywhere in the app: it is skipped by the
-- work calendar, absent from the plot filter, and counted in no plot's cost
-- per plant. And the blank-plot rows from the spreadsheet import, which were
-- filed as whole-farm with a reason inferred from the category — the import
-- warned about every one of them and the warning went nowhere.
--
-- Reviewing one has two possible answers, and only one of them changes the
-- row. Giving it a plot writes allocations, so it leaves the queue by itself.
-- Saying "no, this really is the whole farm" changes nothing at all, and
-- without somewhere to write that, the queue would hand the same ₱400 of
-- Hilux diesel back every time it was opened. That is the column below.
--
-- It is deliberately not a boolean. Who confirmed it and when is the whole
-- value of the record: "Jamie said in December that this is overhead" is an
-- answer, "true" is not.

alter table expenses
  add column if not exists plot_confirmed_at timestamptz,
  add column if not exists plot_confirmed_by text references app_users(email);

comment on column expenses.plot_confirmed_at is
  'When somebody confirmed this cost belongs to no single plot. Set from the '
  'unassigned-costs queue; null means nobody has looked at it yet.';
comment on column expenses.plot_confirmed_by is
  'Who confirmed it. Null together with plot_confirmed_at.';

-- The queue reads "not voided, not confirmed" and nothing else, so the
-- partial index covers it exactly.
create index if not exists expenses_awaiting_plot_review
  on expenses (date desc)
  where plot_confirmed_at is null and voided_at is null;
