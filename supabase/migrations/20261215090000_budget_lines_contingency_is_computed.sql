-- The contingency reserve (category J) is 10% of categories A to I,
-- computed by the app per scenario and per basis
-- (calculateContingencyReserve() in src/lib/domain/contingency-reserve.ts).
-- A stored J line is a copy of that derived figure, and it is false as
-- soon as any line beneath it moves: the typed reserve drifted, was
-- corrected by hand twice, and was missing from a scenario altogether.
-- So a J line can't be stored at all -- every path, direct writes and
-- the import path included.
--
-- The enum keeps 'J': it is still the category the computed reserve is
-- reported under.
--
-- Fails to apply while any J line exists. That's intended: such a line
-- is deleted from the screen first (delete_budget_line(), with a reason
-- in change_log), never by this migration.
alter table budget_lines
  add constraint budget_lines_contingency_is_computed check (category <> 'J');
