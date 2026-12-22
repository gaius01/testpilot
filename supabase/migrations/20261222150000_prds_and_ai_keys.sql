-- PRDs (requirements documents) per project, the test case -> PRD link, PRD changes in the
-- activity log (also fixing account deletion, which the log used to block), and the per-user DeepSeek key used by the "deepseek" Edge Function.

-- ---------------------------------------------------------------- PRDs
create table public.prds (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id         text not null,
  project_id text not null,
  title      text not null check (length(trim(title)) between 1 and 200),
  ticket_url text not null default '' check (ticket_url = '' or ticket_url ~* '^https?://'),
  content    text not null check (length(trim(content)) > 0 and length(content) <= 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, project_id) references public.projects (user_id, id) on delete cascade
);
create unique index prds_title_unique on public.prds (user_id, project_id, lower(trim(title)));
create index prds_project_idx on public.prds (user_id, project_id);

alter table public.prds enable row level security;
create policy "Own PRDs" on public.prds for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Test cases written or generated for a PRD. Deleting the PRD keeps the cases, unlinked.
alter table public.test_cases add column prd_id text;
alter table public.test_cases
  add constraint test_cases_prd_fk foreign key (user_id, prd_id)
  references public.prds (user_id, id) on delete set null (prd_id);
create index test_cases_prd_idx on public.test_cases (user_id, prd_id);

-- ---------------------------------------------------------------- activity log
alter table public.activity_log drop constraint activity_log_entity_check;
alter table public.activity_log
  add constraint activity_log_entity_check check (entity in ('project', 'testCase', 'execution', 'defect', 'prd'));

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
  -- Deleting the whole account removes its rows (and log) by cascade: nothing to record.
  if not exists (select 1 from auth.users u where u.id = (r ->> 'user_id')::uuid) then
    return null;
  end if;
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
    when 'prds' then r ->> 'title'
    else coalesce(
      (select t.case_id from public.test_cases t where t.user_id = (r ->> 'user_id')::uuid and t.id = r ->> 'test_case_id'),
      r ->> 'test_case_id')
  end;

  insert into public.activity_log (user_id, actor, project_id, entity, record_id, label, action, changes)
  values (
    (r ->> 'user_id')::uuid,
    coalesce(auth.jwt() ->> 'email', ''),
    case when tg_table_name = 'projects' then r ->> 'id' else r ->> 'project_id' end,
    case tg_table_name when 'projects' then 'project' when 'test_cases' then 'testCase' when 'executions' then 'execution' when 'prds' then 'prd' else 'defect' end,
    r ->> 'id',
    coalesce(lbl, ''),
    case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    diff
  );
  return null;
end $$;

create trigger log_activity after insert or update or delete on public.prds
  for each row execute function public.log_activity();

-- ---------------------------------------------------------------- AI keys
-- Read and written only by the "deepseek" Edge Function (service role). Signed-in users
-- can't read their key back: the app only ever sees the last four characters.
create table public.ai_keys (
  user_id    uuid not null references auth.users (id) on delete cascade,
  provider   text not null check (provider in ('deepseek')),
  api_key    text not null,
  key_hint   text not null default '',
  updated_at timestamptz not null default now(),
  primary key (user_id, provider)
);
alter table public.ai_keys enable row level security;
-- No policies: nothing but the service role gets through.
revoke all on public.ai_keys from anon, authenticated;
