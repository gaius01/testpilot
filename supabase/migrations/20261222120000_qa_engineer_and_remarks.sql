-- QA engineer per project (shown on every report) and named remarks on defects.
-- Defaults keep existing rows and older app versions working.

alter table public.projects
  add column qa_engineer text not null default '';

alter table public.defects
  add column remarks jsonb not null default '[]'::jsonb;

alter table public.defects
  add constraint defects_remarks_list check (jsonb_typeof(remarks) = 'array');
