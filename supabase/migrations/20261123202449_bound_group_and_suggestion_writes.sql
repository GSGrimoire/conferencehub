begin;
set local lock_timeout = '5s';

-- Block group inserts for the rest of this migration. A create_group call that is
-- already running either commits before the backfill below (and is attributed),
-- or waits here and then passes the new table trigger once this migration commits.
lock table public.groups in share row exclusive mode;

create table conferencehub_private.group_creators (
  group_id uuid primary key references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade
);
create index group_creators_user_idx on conferencehub_private.group_creators (user_id);

-- Existing rows have no recorded creator. Attribute them to the longest-standing current admin.
insert into conferencehub_private.group_creators (group_id, user_id)
select distinct on (group_id) group_id, user_id
from public.group_members where role = 'admin'
order by group_id, joined_at, user_id;

create table conferencehub_private.group_creation_lock (
  singleton boolean primary key default true check (singleton),
  last_write timestamptz not null default now()
);
insert into conferencehub_private.group_creation_lock default values;

-- The quota and the creator ledger are enforced on the table itself, so every insert
-- path counts, including a call to the previous create_group that was waiting on the
-- lock above when this migration committed.
create function conferencehub_private.enforce_group_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
begin
  if viewer is null then
    -- Only the database owner or service role reaches this: the API roles have no
    -- INSERT on public.groups, and create_group refuses calls without a session user.
    return null;
  end if;

  -- Hold a write lock to commit so simultaneous creations cannot share the last slot.
  update conferencehub_private.group_creation_lock set last_write = clock_timestamp();
  if (select count(*) from conferencehub_private.group_creators where user_id = viewer) >= 10 then
    raise exception 'Du kan højst oprette 10 aktive grupper';
  end if;
  if (select count(*) from public.groups) > 250 then
    raise exception 'Der kan ikke oprettes flere grupper lige nu';
  end if;
  insert into conferencehub_private.group_creators (group_id, user_id) values (new.id, viewer);
  return null;
end;
$$;
revoke execute on function conferencehub_private.enforce_group_quota() from public, anon, authenticated;
create trigger groups_creation_quota
  after insert on public.groups
  for each row execute function conferencehub_private.enforce_group_quota();

create or replace function public.create_group(group_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  clean_name text := btrim(coalesce(group_name, ''));
  new_group uuid;
begin
  if viewer is null then
    raise exception 'Log ind for at oprette en gruppe';
  end if;
  if char_length(clean_name) not between 2 and 80 then
    raise exception 'Gruppenavnet skal være på 2 til 80 tegn';
  end if;

  -- groups_creation_quota checks the limits and records the creator.
  insert into public.groups (name) values (clean_name) returning id into new_group;
  insert into public.group_members (group_id, user_id, role) values (new_group, viewer, 'admin');
  return new_group;
end;
$$;

create table conferencehub_private.suggestion_daily_total (
  singleton boolean primary key default true check (singleton),
  day date not null,
  used integer not null check (used between 1 and 100)
);
create table conferencehub_private.suggestion_daily_by_user (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  day date not null,
  used integer not null check (used between 1 and 5)
);

-- Input rules for suggestions. A name must contain a visible character and no control
-- characters. A link must be http(s) with a plain domain name: no user name or password,
-- no IP address and no localhost. Submitted links are never fetched by the database or
-- the site; an editor reads them by hand before anything is published.
--
-- The rules are a trigger, not a CHECK constraint, because PostgreSQL re-checks a CHECK
-- (even one added NOT VALID) on every UPDATE of a row. Existing records are retained as
-- they are, and account deletion anonymizes them (user_id on delete set null), so the
-- rules apply to every new submission and to every change of name, url or note, but not
-- to updates that leave the content unchanged.
create function conferencehub_private.check_suggestion_input() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.name, new.url, new.note) is not distinct from (old.name, old.url, old.note) then
    return new;
  end if;
  if not coalesce(
    (new.name is not null or new.url is not null)
    and (new.name is null or (
      char_length(new.name) <= 200
      and new.name !~ '[[:cntrl:]]'
      and new.name ~ '[^[:space:]\u00a0\u1680\u2000-\u200b\u2028\u2029\u202f\u205f\u3000\ufeff]'
    ))
    and (new.url is null or (
      char_length(new.url) <= 2048
      and new.url ~* '^https?://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]([a-z0-9-]{0,61}[a-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]]*)?$'
    ))
    and (new.note is null or char_length(new.note) <= 1000),
    false
  ) then
    raise exception using errcode = '23514', table = 'suggestions', constraint = 'suggestions_input_limits',
      message = 'Forslaget opfylder ikke kravene til navn, link og note (suggestions_input_limits)';
  end if;
  return new;
end;
$$;
revoke execute on function conferencehub_private.check_suggestion_input() from public, anon, authenticated;
-- Named so it fires before suggestions_write_limit: rejected input never touches the quota.
create trigger suggestions_input_check
  before insert or update of name, url, note on public.suggestions
  for each row execute function conferencehub_private.check_suggestion_input();

create function conferencehub_private.limit_suggestion_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  viewer uuid := auth.uid();
  utc_day date := (statement_timestamp() at time zone 'UTC')::date;
begin
  if viewer is null or new.user_id is distinct from viewer then
    raise exception using errcode = '42501', message = 'Log ind for at sende dit eget forslag';
  end if;

  insert into conferencehub_private.suggestion_daily_total as budget (day, used)
    values (utc_day, 1)
    on conflict (singleton) do update set
      used = case when budget.day = utc_day then budget.used + 1 else 1 end,
      day = utc_day
    where budget.day < utc_day or (budget.day = utc_day and budget.used < 100);
  if not found then
    raise exception 'Der kan ikke sendes flere forslag i dag';
  end if;

  insert into conferencehub_private.suggestion_daily_by_user as budget (user_id, day, used)
    values (viewer, utc_day, 1)
    on conflict (user_id) do update set
      used = case when budget.day = utc_day then budget.used + 1 else 1 end,
      day = utc_day
    where budget.day < utc_day or (budget.day = utc_day and budget.used < 5);
  if not found then
    raise exception 'Du kan højst sende fem forslag pr. dag';
  end if;
  return new;
end;
$$;
revoke execute on function conferencehub_private.limit_suggestion_write() from public, anon, authenticated;
create trigger suggestions_write_limit
  before insert on public.suggestions
  for each row execute function conferencehub_private.limit_suggestion_write();

-- Defence in depth: nothing in the private schema is readable or writable through the
-- API roles, whatever default privileges the hosting project applies to new tables.
revoke all on all tables in schema conferencehub_private from public, anon, authenticated;

commit;
