-- Card platform storage. Safe to re-run. Only the server (service-role key) can touch it: RLS on, no policies.
create table if not exists public.platform_games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  version integer not null default 1,
  status text not null default 'lobby',
  state jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.platform_games enable row level security;
revoke all on public.platform_games from anon, authenticated;
create index if not exists platform_games_updated_idx on public.platform_games (updated_at);
