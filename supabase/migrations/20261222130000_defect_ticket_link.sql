-- Optional link from a defect to its ticket (Jira, Trello, Linear, GitHub…).
alter table public.defects
  add column ticket_url text not null default '';

-- Only web links, so a stored value can never be a javascript: URL.
alter table public.defects
  add constraint defects_ticket_url_web check (ticket_url = '' or ticket_url ~* '^https?://');
