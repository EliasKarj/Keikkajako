-- Answers to proposals: the substitute's consent and the customer's reply to a new time.

alter table visits
  add column pending_consent boolean not null default false,
  add column declined_by text[] not null default '{}';

-- apply_plan: same as before, plus pending_consent for substitutes who must be asked first.
create or replace function apply_plan(p jsonb) returns void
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
      pending_consent = coalesce((u->>'pending_consent')::boolean, false),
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

-- A visit waiting for the substitute's answer cannot be started yet.
create or replace function set_visit_progress(p_visit_id text, p_cleaner_id text, p_action text) returns visits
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
      where id = p_visit_id and cleaner_id = p_cleaner_id and status = 'scheduled' and not pending_consent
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

/*
  respond_visit: records an answer (accepted / declined) as ONE transaction.
  The server computes the new state of the visit with the planner; this function only writes it,
  and only if the visit is still exactly as it was when the answer was given (otherwise
  'plan_stale', nothing written). Messages and the audit row go in the same transaction.
*/
create function respond_visit(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  e jsonb := p->'expect';
  s jsonb := p->'set';
  n integer;
begin
  perform pg_advisory_xact_lock(hashtext('keikkajako'));

  update visits set
    cleaner_id = s->>'cleaner_id',
    date = (s->>'date')::date,
    start_time = (s->>'start_time')::time,
    status = s->>'status',
    pending_consent = (s->>'pending_consent')::boolean,
    needs_door_confirmation = (s->>'needs_door_confirmation')::boolean,
    declined_by = declined_by || coalesce(array(select jsonb_array_elements_text(s->'add_declined')), '{}'),
    updated_at = now()
  where id = p->>'visit_id'
    and cleaner_id is not distinct from e->>'cleaner_id'
    and date = (e->>'date')::date
    and start_time = (e->>'start_time')::time
    and status = e->>'status'
    and pending_consent = (e->>'pending_consent')::boolean;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'plan_stale' using errcode = 'P0001';
  end if;

  insert into outbox (visit_id, channel, recipient, body)
    select m.visit_id, m.channel, m.recipient, m.body
    from jsonb_to_recordset(p->'messages') as m(visit_id text, channel text, recipient text, body text);

  insert into audit_log (actor, action, payload)
    values (p->>'actor', p->>'action', jsonb_build_object('visitId', p->>'visit_id', 'set', s));
end $$;

revoke execute on function apply_plan(jsonb) from public, anon, authenticated;
revoke execute on function set_visit_progress(text, text, text) from public, anon, authenticated;
revoke execute on function respond_visit(jsonb) from public, anon, authenticated;
