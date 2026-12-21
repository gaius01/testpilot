-- TestPilot schema: one private workspace per signed-in user.
-- Every row carries user_id; row level security limits each user to their own rows.
-- Primary keys are (user_id, id) so imported/sample data with the same ids never collides
-- between users.

-- ---------------------------------------------------------------- projects
create table public.projects (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          text not null,
  name        text not null check (length(trim(name)) between 1 and 200),
  description text not null default '',
  modules     text[] not null default '{}',
  created_at  timestamptz not null default now(),
  primary key (user_id, id)
);
create unique index projects_name_unique on public.projects (user_id, lower(trim(name)));

-- ---------------------------------------------------------------- test cases
create table public.test_cases (
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id              text not null,
  project_id      text not null,
  case_id         text not null check (case_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$'),
  module          text not null check (length(trim(module)) > 0),
  feature         text not null default '',
  scenario        text not null check (length(trim(scenario)) > 0),
  preconditions   text not null default '',
  steps           text not null check (length(trim(steps)) > 0),
  test_data       text not null default '',
  expected_result text not null check (length(trim(expected_result)) > 0),
  priority        text not null check (priority in ('Critical', 'High', 'Medium', 'Low')),
  type            text not null check (type in ('Functional', 'Regression', 'Smoke', 'Integration', 'Negative', 'API', 'UI')),
  status          text not null check (status in ('Draft', 'Ready', 'Deprecated')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, project_id) references public.projects (user_id, id) on delete cascade
);
-- Test Case IDs are unique within a project, ignoring case and surrounding spaces.
create unique index test_cases_case_id_unique on public.test_cases (user_id, project_id, upper(trim(case_id)));
create index test_cases_project_idx on public.test_cases (user_id, project_id);

-- ---------------------------------------------------------------- executions
create table public.executions (
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id            text not null,
  project_id    text not null,
  test_case_id  text not null,
  status        text not null check (status in ('Passed', 'Failed', 'Blocked')),
  actual_result text not null default '',
  notes         text not null default '',
  tester        text not null default '',
  executed_on   date not null,
  recorded_at   timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  evidence      jsonb,
  primary key (user_id, id),
  foreign key (user_id, project_id) references public.projects (user_id, id) on delete cascade,
  foreign key (user_id, test_case_id) references public.test_cases (user_id, id) on delete cascade,
  -- Failed and Blocked runs must say what happened; Blocked runs must say why.
  constraint executions_actual_result_required check (status = 'Passed' or length(trim(actual_result)) > 0),
  constraint executions_blocked_reason_required check (status <> 'Blocked' or length(trim(notes)) > 0)
);
create index executions_case_idx on public.executions (user_id, test_case_id);
create index executions_project_idx on public.executions (user_id, project_id);

-- ---------------------------------------------------------------- defects
create table public.defects (
  user_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id                 text not null,
  project_id         text not null,
  bug_id             text not null check (length(trim(bug_id)) > 0),
  title              text not null check (length(trim(title)) > 0),
  description        text not null default '',
  module             text not null check (length(trim(module)) > 0),
  preconditions      text not null default '',
  steps_to_reproduce text not null check (length(trim(steps_to_reproduce)) > 0),
  expected_result    text not null check (length(trim(expected_result)) > 0),
  actual_result      text not null check (length(trim(actual_result)) > 0),
  severity           text not null check (severity in ('Critical', 'Major', 'Minor', 'Trivial')),
  priority           text not null check (priority in ('Critical', 'High', 'Medium', 'Low')),
  environment        text not null default '',
  status             text not null check (status in ('New', 'Open', 'In Progress', 'Fixed', 'Ready for Retest', 'Closed', 'Reopened', 'Rejected')),
  evidence           jsonb,
  test_case_id       text,
  execution_id       text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, project_id) references public.projects (user_id, id) on delete cascade,
  -- Deleting a test case or run keeps the defect but removes the link.
  foreign key (user_id, test_case_id) references public.test_cases (user_id, id) on delete set null (test_case_id),
  foreign key (user_id, execution_id) references public.executions (user_id, id) on delete set null (execution_id)
);
create unique index defects_bug_id_unique on public.defects (user_id, project_id, upper(trim(bug_id)));
create index defects_project_idx on public.defects (user_id, project_id);
create index defects_case_idx on public.defects (user_id, test_case_id);
create index defects_execution_idx on public.defects (user_id, execution_id);

-- ---------------------------------------------------------------- row level security
alter table public.projects   enable row level security;
alter table public.test_cases enable row level security;
alter table public.executions enable row level security;
alter table public.defects    enable row level security;

create policy "Own projects" on public.projects for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own test cases" on public.test_cases for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own executions" on public.executions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "Own defects" on public.defects for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- evidence storage
-- Private bucket, 10 MB per file. Files live under "<user id>/...", and users can only
-- touch their own folder.
insert into storage.buckets (id, name, public, file_size_limit)
values ('evidence', 'evidence', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

create policy "Own evidence: read" on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own evidence: upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own evidence: update" on storage.objects for update to authenticated
  using (bucket_id = 'evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own evidence: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
