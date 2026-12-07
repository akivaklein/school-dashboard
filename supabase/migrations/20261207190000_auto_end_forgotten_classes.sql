-- Teacher classes left open for more than 2 hours are ended automatically (checked every 10 minutes).
-- Applied to the live database on 2026-12-07 as cron job "auto-end-forgotten-classes".
select cron.schedule('auto-end-forgotten-classes', '*/10 * * * *',
  $job$update teacher_classroom_private.class_sessions set ended_at = now() where ended_at is null and started_at < now() - interval '2 hours'$job$);
