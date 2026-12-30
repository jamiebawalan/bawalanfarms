-- 0050_admin_salary_activity.sql — the activity that names a salary, and the
-- two office activities moved onto the Admin category added in 0049.
--
-- Run 0049 first, in its own transaction. See the note at the top of it.
--
-- Nothing here touches an expense that is already written: default_category
-- only pre-fills the form for the next entry, so every historical row filed
-- under Miscellaneous stays exactly where it is and every report reads the
-- same as it did yesterday.

insert into activities (code, label, activity_group, default_category, sort_order, active) values
  ('admin_salary', 'Salary (running the farm)', 'Overheads', 'Admin', 1805, true)
on conflict (code) do update
  set label            = excluded.label,
      activity_group   = excluded.activity_group,
      default_category = excluded.default_category,
      sort_order       = excluded.sort_order,
      active           = excluded.active;

-- 'Admin, subscriptions, office' was only ever in Miscellaneous because there
-- was nowhere else to put it.
update activities set default_category = 'Admin' where code = 'admin';
