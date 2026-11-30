-- Code review fixes: atomic writes, stale-plan detection, one absence per cleaner per day.

-- Reschedules move a visit to another day: keep the original day so the change can be explained.
alter table visits add column original_date date;

-- One absence per cleaner per day (repeated clicks or webhook retries must not duplicate it).
delete from absences a using absences b
  where a.cleaner_id = b.cleaner_id and a.date = b.date and a.created_at > b.created_at;
alter table absences add constraint absences_once unique (cleaner_id, date);

-- A cleaner only needs their own name, not colleagues' home coordinates.
drop policy "cleaner reads colleagues" on cleaners;
create policy "cleaner reads self" on cleaners for select using (app_role() = 'cleaner' and id = app_cleaner_id());

/*
  apply_plan: writes an accepted plan in ONE transaction.
  - An advisory lock serialises concurrent accepts and resets.
  - Every visit must still belong to the absent cleaner and be unchanged; otherwise the plan was
    computed from stale data and the whole call fails with 'plan_stale' (nothing is written).
    This also stops a double accept from sending every message twice.
*/
create function apply_plan(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  u jsonb;
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('keikkajako'));

  for u in select * from jsonb_array_elements(p->'updates') loop
    update visits set
      cleaner_id = u->>'cleaner_id',
      date = (u->>'date')::date,
      start_time = (u->>'start_time')::time,
      status = u->>'status',
      needs_door_confirmation = coalesce((u->>'needs_door_confirmation')::boolean, false),
      original_cleaner_id = p->>'absent_cleaner_id',
      original_start_time = (u->>'original_start_time')::time,
      original_date = (p->>'date')::date,
      updated_at = now()
    where id = u->>'id'
      and cleaner_id = p->>'absent_cleaner_id'
      and date = (p->>'date')::date
      and start_time = (u->>'original_start_time')::time
      and status = 'scheduled';
    get diagnostics n = row_count;
    if n = 0 then
      raise exception 'plan_stale' using errcode = 'P0001';
    end if;
  end loop;

  insert into absences (cleaner_id, date, source, reason)
    values (p->>'absent_cleaner_id', (p->>'date')::date, coalesce(p->>'source', 'ui'), null)
    on conflict (cleaner_id, date) do nothing;

  insert into outbox (visit_id, channel, recipient, body)
    select m.visit_id, m.channel, m.recipient, m.body
    from jsonb_to_recordset(p->'messages') as m(visit_id text, channel text, recipient text, body text);

  insert into audit_log (actor, action, payload)
    values (p->>'actor', 'plan_applied', jsonb_build_object('cleanerId', p->>'absent_cleaner_id', 'date', p->>'date', 'summary', p->'summary'));
end $$;

/*
  reset_demo: replaces all demo data in ONE transaction.
  With only_if_missing_date set, it does nothing when that day already has visits. Two page loads
  that both notice stale data therefore cannot wipe and insert over each other.
*/
create function reset_demo(p jsonb, only_if_missing_date date default null) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('keikkajako'));

  if only_if_missing_date is not null and exists (select 1 from visits where date = only_if_missing_date) then
    return false;
  end if;

  delete from outbox where true;
  delete from audit_log where true;
  delete from absences where true;
  delete from visit_history where true;
  delete from visits where true;
  delete from customers where true;
  delete from profiles where true;
  delete from cleaners where true;

  insert into cleaners select * from jsonb_populate_recordset(null::cleaners, p->'cleaners');
  insert into customers select * from jsonb_populate_recordset(null::customers, p->'customers');
  insert into visits select * from jsonb_populate_recordset(null::visits, p->'visits');
  insert into visit_history select * from jsonb_populate_recordset(null::visit_history, p->'history');
  insert into profiles select * from jsonb_populate_recordset(null::profiles, p->'profiles');
  insert into audit_log (actor, action, payload) values ('system', 'demo_reset', jsonb_build_object('demoDate', p->>'demo_date'));
  return true;
end $$;

-- Only the server (service role) may call these.
revoke execute on function apply_plan(jsonb) from public, anon, authenticated;
revoke execute on function reset_demo(jsonb, date) from public, anon, authenticated;
