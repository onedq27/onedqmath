-- Soft delete of accounts: deleting an account removes the sign-in (auth user, email) but
-- keeps the profile, marked deleted, with its answers and test results for the admin.

-- The profile outlives its auth user, so it no longer references it.
alter table public.profiles drop constraint profiles_id_fkey;
alter table public.profiles add column deleted_at timestamptz;

-- A deleted profile frees its nickname.
alter table public.profiles drop constraint profiles_nickname_key;
drop index public.profiles_nickname_lower_key;
create unique index profiles_nickname_lower_key on public.profiles (lower(nickname)) where deleted_at is null;

-- A token issued before the deletion stays valid for a while: its holder is a guest.
create or replace function public.current_user_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select case when coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then null
              when exists (select 1 from public.profiles p
                           where p.id = auth.uid() and p.deleted_at is not null) then null
              else auth.uid() end;
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p
                   where p.id = auth.uid() and p.deleted_at is null), false);
$$;

create or replace function public.set_nickname(p_nickname text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := public.current_user_id();
begin
  if v_uid is null then
    raise exception 'login_required';
  end if;
  if p_nickname is null or p_nickname !~ '^[A-Za-z0-9_]{3,20}$' then
    raise exception 'nickname_invalid';
  end if;
  if exists (select 1 from public.profiles p
             where lower(p.nickname) = lower(p_nickname) and p.id <> v_uid and p.deleted_at is null) then
    raise exception 'nickname_taken';
  end if;
  begin
    insert into public.profiles (id, nickname) values (v_uid, p_nickname)
    on conflict (id) do update set nickname = excluded.nickname;
  exception when unique_violation then
    raise exception 'nickname_taken';  -- lost a race with another caller
  end;
end $$;

-- Marks the caller's profile deleted and removes the auth user. Answers and results stay.
create or replace function public.delete_account() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'login_required';
  end if;
  update public.profiles set deleted_at = now(), is_admin = false
   where id = auth.uid() and deleted_at is null;
  delete from auth.users where id = auth.uid();
end $$;

-- Deleted accounts are not ranked or shown on the public leaderboard.
create or replace function public.leaderboard(p_test_id bigint)
returns table (rank int, nickname text, score int, duration_seconds int, is_me boolean)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
begin
  perform public.finalize_expired_attempts(p_test_id);
  return query
  select (rank() over (order by a.score desc, a.duration_seconds asc))::int,
         pr.nickname, a.score, a.duration_seconds, a.user_id = v_uid
    from public.test_attempts a
    join public.profiles pr on pr.id = a.user_id
   where a.test_id = p_test_id and a.submitted_at is not null and pr.deleted_at is null
   order by 1, pr.nickname;
end $$;
