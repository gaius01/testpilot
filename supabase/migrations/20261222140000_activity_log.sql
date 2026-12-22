-- Read-only activity log.
-- Every insert, update and delete on projects, test cases, executions and defects is
-- written to activity_log by a database trigger, with the server time and the signed-in
-- user's email. Users can read their own entries but nobody can change or delete them
-- (only deleting the whole account removes them). The release history on a project is
-- append-only too, and the environment can only change through a recorded move.

create table public.activity_log (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  at         timestamptz not null default now(),
  actor      text not null default '',
  project_id text not null default '',
  entity     text not null check (entity in ('project', 'testCase', 'execution', 'defect')),
  record_id  text not null,
  label      text not null default '',
  action     text not null check (action in ('created', 'updated', 'deleted')),
  -- updated: { column: [old, new] } for changed columns; created/deleted: the whole row.
  changes    jsonb not null default '{}'::jsonb
);
create index activity_log_project_idx on public.activity_log (user_id, project_id, at desc);
create index activity_log_record_idx on public.activity_log (user_id, record_id);

alter table public.activity_log enable row level security;
create policy "Own activity: read" on public.activity_log for select to authenticated
  using (user_id = (select auth.uid()));
-- No insert/update/delete policies: only the trigger below (running as owner) writes.
revoke insert, update, delete, truncate on public.activity_log from anon, authenticated;

-- ---------------------------------------------------------------- writer
create or replace function public.log_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  o jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  n jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  diff jsonb := '{}'::jsonb;
  k text;
  lbl text;
begin
  if tg_op = 'UPDATE' then
    for k in select jsonb_object_keys(n) loop
      if k not in ('updated_at', 'user_id') and (o -> k) is distinct from (n -> k) then
        diff := diff || jsonb_build_object(k, jsonb_build_array(o -> k, n -> k));
      end if;
    end loop;
    if diff = '{}'::jsonb then return null; end if;
  else
    diff := r - 'user_id';
  end if;

  lbl := case tg_table_name
    when 'projects' then r ->> 'name'
    when 'test_cases' then r ->> 'case_id'
    when 'defects' then r ->> 'bug_id'
    else coalesce(
      (select t.case_id from public.test_cases t where t.user_id = (r ->> 'user_id')::uuid and t.id = r ->> 'test_case_id'),
      r ->> 'test_case_id')
  end;

  insert into public.activity_log (user_id, actor, project_id, entity, record_id, label, action, changes)
  values (
    (r ->> 'user_id')::uuid,
    coalesce(auth.jwt() ->> 'email', ''),
    case when tg_table_name = 'projects' then r ->> 'id' else r ->> 'project_id' end,
    case tg_table_name when 'projects' then 'project' when 'test_cases' then 'testCase' when 'executions' then 'execution' else 'defect' end,
    r ->> 'id',
    coalesce(lbl, ''),
    case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    diff
  );
  return null;
end $$;

create trigger log_activity after insert or update or delete on public.projects
  for each row execute function public.log_activity();
create trigger log_activity after insert or update or delete on public.test_cases
  for each row execute function public.log_activity();
create trigger log_activity after insert or update or delete on public.executions
  for each row execute function public.log_activity();
create trigger log_activity after insert or update or delete on public.defects
  for each row execute function public.log_activity();

-- ---------------------------------------------------------------- read-only guard
create or replace function public.activity_log_read_only() returns trigger
language plpgsql as $$
begin
  -- Deleting the account cascades here after the user row is gone: allow only that.
  if tg_op = 'DELETE' and not exists (select 1 from auth.users u where u.id = old.user_id) then
    return old;
  end if;
  raise exception 'The activity log is read-only' using errcode = '42501';
end $$;

create trigger activity_log_read_only before update or delete on public.activity_log
  for each row execute function public.activity_log_read_only();
create trigger activity_log_no_truncate before truncate on public.activity_log
  for each statement execute function public.activity_log_read_only();

-- ---------------------------------------------------------------- release history guard
create or replace function public.projects_history_append_only() returns trigger
language plpgsql as $$
declare
  len int := jsonb_array_length(old.stage_history);
begin
  if jsonb_array_length(new.stage_history) < len
     or (select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
           from jsonb_array_elements(new.stage_history) with ordinality as t(e, i)
          where i <= len) <> old.stage_history then
    raise exception 'Release history is read-only: past moves cannot be changed' using errcode = '42501';
  end if;
  if new.current_env_id <> old.current_env_id
     and (jsonb_array_length(new.stage_history) <> len + 1
          or new.stage_history -> len ->> 'to' <> new.current_env_id) then
    raise exception 'A project only changes environment through a recorded move' using errcode = '42501';
  end if;
  return new;
end $$;

create trigger projects_history_append_only before update on public.projects
  for each row execute function public.projects_history_append_only();
