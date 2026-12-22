-- Release environments: each project moves as a whole through an ordered list of
-- environments (default Dev -> UAT -> Production). Runs and defects record the
-- environment they belong to. Existing rows start in the first environment (Dev),
-- and every column has a default, so older app versions keep working.

alter table public.projects
  add column environments jsonb not null
    default '[{"id":"env-dev","name":"Dev"},{"id":"env-uat","name":"UAT"},{"id":"env-prod","name":"Production"}]'::jsonb,
  add column current_env_id text not null default 'env-dev',
  add column stage_history jsonb not null default '[]'::jsonb;

alter table public.projects
  add constraint projects_environments_list
    check (jsonb_typeof(environments) = 'array' and jsonb_array_length(environments) between 1 and 20),
  -- The current environment must be one of the project's environments.
  add constraint projects_current_env_listed
    check (environments @> jsonb_build_array(jsonb_build_object('id', current_env_id))),
  add constraint projects_stage_history_list
    check (jsonb_typeof(stage_history) = 'array');

alter table public.executions
  add column environment_id text not null default 'env-dev';

alter table public.defects
  add column environment_id text not null default 'env-dev';

create index executions_env_idx on public.executions (user_id, project_id, environment_id);
