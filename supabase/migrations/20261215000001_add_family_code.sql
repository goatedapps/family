begin;

create schema family_spending_private;
revoke all on schema family_spending_private from public, anon, authenticated;

create table family_spending_private.access_code (
  singleton boolean primary key default true check (singleton),
  code_hash bytea not null check (octet_length(code_hash) = 32),
  generation uuid not null default gen_random_uuid()
);

create table family_spending_private.browser_access (
  token_hash bytea primary key,
  generation uuid not null
);

alter table family_spending_private.access_code enable row level security;
alter table family_spending_private.browser_access enable row level security;
revoke all on all tables in schema family_spending_private from public, anon, authenticated;

-- Code-based access only reaches shared rows. Existing account-owned rows remain private.
alter table public.family_expenses alter column owner_id drop not null;

create function public.family_unlock(p_code text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_generation uuid;
  browser_token text;
begin
  if p_code is null or length(p_code) not between 20 and 80 then
    raise sqlstate 'PT401' using message = 'Incorrect family code';
  end if;

  select generation into current_generation
    from family_spending_private.access_code
    where code_hash = sha256(convert_to(p_code, 'UTF8'));

  if not found then
    raise sqlstate 'PT401' using message = 'Incorrect family code';
  end if;

  browser_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into family_spending_private.browser_access (token_hash, generation)
    values (sha256(convert_to(browser_token, 'UTF8')), current_generation);

  return browser_token;
end;
$$;

create function public.family_ledger(
  p_token text,
  p_action text,
  p_id uuid default null,
  p_child text default null,
  p_item text default null,
  p_cost_cents integer default null,
  p_remarks text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  supplied_hash bytea;
  result jsonb;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    raise sqlstate 'PT401' using message = 'Unlock the tracker';
  end if;

  supplied_hash := sha256(convert_to(p_token, 'UTF8'));
  if not exists (
    select 1
    from family_spending_private.browser_access browser
    join family_spending_private.access_code current_code using (generation)
    where browser.token_hash = supplied_hash
  ) then
    raise sqlstate 'PT401' using message = 'Unlock the tracker';
  end if;

  case p_action
    when 'list' then
      select coalesce(jsonb_agg(to_jsonb(page) order by page.id), '[]'::jsonb) into result
      from (
        select id, child, item, cost_cents, remarks, created_at
        from public.family_expenses
        where owner_id is null and (p_id is null or id > p_id)
        order by id
        limit 500
      ) page;
    when 'add' then
      insert into public.family_expenses as expense (id, owner_id, child, item, cost_cents, remarks)
        values (p_id, null, p_child, p_item, p_cost_cents, coalesce(p_remarks, ''))
        on conflict (id) do update set id = excluded.id
        where expense.owner_id is null
        returning to_jsonb(expense) - 'owner_id' into result;
    when 'edit' then
      update public.family_expenses as expense
        set item = p_item, cost_cents = p_cost_cents, remarks = coalesce(p_remarks, '')
        where id = p_id and owner_id is null
        returning to_jsonb(expense) - 'owner_id' into result;
    when 'delete' then
      delete from public.family_expenses where id = p_id and owner_id is null;
    when 'lock' then
      delete from family_spending_private.browser_access where token_hash = supplied_hash;
    else
      raise sqlstate 'PT400' using message = 'Unknown action';
  end case;

  if p_action in ('add', 'edit') and result is null then
    raise sqlstate 'PT404' using message = 'Expense unavailable';
  end if;

  return result;
end;
$$;

revoke all on function public.family_unlock(text) from public, anon, authenticated;
revoke all on function public.family_ledger(text, text, uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.family_unlock(text) to anon;
grant execute on function public.family_ledger(text, text, uuid, text, text, integer, text) to anon;

commit;
