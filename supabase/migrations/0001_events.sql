-- Agent Ops – Events-Tabelle
-- Ausführen via Supabase SQL Editor oder Management API.

create table if not exists public.events (
  id bigint generated always as identity primary key,
  external_id text unique,
  occurred_at timestamptz not null default now(),
  source text not null default 'agent' check (source in ('github', 'agent', 'deploy', 'system')),
  type text not null,
  repo text,
  title text not null,
  status text not null default 'ok' check (status in ('ok', 'running', 'failed', 'info')),
  duration_ms integer,
  url text,
  meta jsonb not null default '{}'::jsonb
);

create index if not exists events_occurred_at_idx on public.events (occurred_at desc);

alter table public.events enable row level security;

drop policy if exists "events_public_read" on public.events;
create policy "events_public_read"
  on public.events
  for select
  using (true);

-- Realtime für INSERTs
do $$
begin
  alter publication supabase_realtime add table public.events;
exception
  when duplicate_object then null;
end $$;
