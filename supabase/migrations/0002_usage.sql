-- Usage-Snapshots für Token-/Tool-/Kosten-Metriken.

create table if not exists public.usage_snapshots (
  id bigint generated always as identity primary key,
  captured_at timestamptz not null default now(),
  range_from timestamptz,
  range_to timestamptz,
  sessions integer not null default 0,
  subagents integer not null default 0,
  prompts integer not null default 0,
  steps integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  reasoning_tokens bigint not null default 0,
  cache_read_tokens bigint not null default 0,
  cost_usd numeric(12,4) not null default 0,
  tool_calls integer not null default 0,
  tool_failed integer not null default 0,
  models jsonb not null default '[]'::jsonb
);

create index if not exists usage_snapshots_captured_at_idx on public.usage_snapshots (captured_at desc);
alter table public.usage_snapshots enable row level security;

drop policy if exists "usage_public_read" on public.usage_snapshots;
create policy "usage_public_read" on public.usage_snapshots for select using (true);

do $$
begin
  alter publication supabase_realtime add table public.usage_snapshots;
exception when duplicate_object then null;
end $$;
