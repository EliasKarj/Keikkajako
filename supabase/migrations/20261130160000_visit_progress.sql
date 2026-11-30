-- Normal workflow: the cleaner starts and completes visits from the phone view.

alter table visits drop constraint visits_status_check;
alter table visits add constraint visits_status_check
  check (status in ('scheduled', 'in_progress', 'done', 'unassigned', 'needs_reschedule'));
alter table visits add column started_at timestamptz, add column completed_at timestamptz;

/*
  set_visit_progress: the only way a visit moves scheduled -> in_progress -> done.
  - Only the cleaner the visit belongs to (checked by the API from the session, passed here).
  - One visit in progress per cleaner at a time.
  - Any other transition (done twice, starting a reassigned visit) fails, so a stale phone view
    cannot overwrite the supervisor's changes.
*/
create function set_visit_progress(p_visit_id text, p_cleaner_id text, p_action text) returns visits
language plpgsql security definer set search_path = public as $$
declare
  v visits;
begin
  perform pg_advisory_xact_lock(hashtext('keikkajako'));

  if p_action = 'start' then
    if exists (select 1 from visits where cleaner_id = p_cleaner_id and status = 'in_progress') then
      raise exception 'already_in_progress' using errcode = 'P0001';
    end if;
    update visits set status = 'in_progress', started_at = now(), updated_at = now()
      where id = p_visit_id and cleaner_id = p_cleaner_id and status = 'scheduled'
      returning * into v;
  elsif p_action = 'complete' then
    update visits set status = 'done', completed_at = now(), updated_at = now()
      where id = p_visit_id and cleaner_id = p_cleaner_id and status = 'in_progress'
      returning * into v;
  else
    raise exception 'bad_action' using errcode = 'P0001';
  end if;

  if v.id is null then
    raise exception 'invalid_transition' using errcode = 'P0001';
  end if;

  insert into audit_log (actor, action, payload)
    values (p_cleaner_id, 'visit_' || p_action, jsonb_build_object('visitId', p_visit_id));
  return v;
end $$;

revoke execute on function set_visit_progress(text, text, text) from public, anon, authenticated;
