begin;

create table public.family_expenses (
  id uuid primary key,
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  child text not null check (child in ('SD', 'RM', 'RQ')),
  item text not null check (char_length(btrim(item)) between 1 and 120),
  cost_cents integer not null check (cost_cents between 1 and 99999999),
  remarks text not null default '' check (char_length(remarks) <= 1000),
  created_at timestamptz not null default now()
);

create index family_expenses_owner_id_id_idx on public.family_expenses (owner_id, id);

alter table public.family_expenses enable row level security;

create policy "Own family expenses"
  on public.family_expenses
  for all
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

revoke all on public.family_expenses from public, anon, authenticated;
grant select, insert, update, delete on public.family_expenses to authenticated;

commit;
