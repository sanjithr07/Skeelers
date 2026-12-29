-- ============================================================================
-- Migration: 000015 - Covering Index on student_monthly_fees(recorded_by)
-- Clears unindexed_foreign_keys performance advisor for recorded_by FK.
-- ============================================================================

create index if not exists student_monthly_fees_recorded_by_idx
  on public.student_monthly_fees (recorded_by);
