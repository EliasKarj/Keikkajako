-- A sick call that arrives from outside (webhook, SMS gateway) only writes to absences, not to
-- visits. Publish absences too, so the supervisor's open board shows it without a reload.
-- RLS still applies: only supervisors can read absences, so only they receive these events.
alter publication supabase_realtime add table absences;
