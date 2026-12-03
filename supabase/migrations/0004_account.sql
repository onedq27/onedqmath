-- Account functions (nickname, deletion, ping) and the figures storage bucket.

-- Nicknames are unique ignoring case.
create unique index profiles_nickname_lower_key on public.profiles (lower(nickname));

-- Creates the caller's profile, or renames it. An anonymous sign-in gets login_required.
create function public.set_nickname(p_nickname text) returns void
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
             where lower(p.nickname) = lower(p_nickname) and p.id <> v_uid) then
    raise exception 'nickname_taken';
  end if;
  begin
    insert into public.profiles (id, nickname) values (v_uid, p_nickname)
    on conflict (id) do update set nickname = excluded.nickname;
  exception when unique_violation then
    raise exception 'nickname_taken';  -- lost a race with another caller
  end;
end $$;
revoke execute on function public.set_nickname(text) from public, anon, authenticated;
grant execute on function public.set_nickname(text) to authenticated;

-- Deletes the caller's auth user; profile and attempts cascade.
create function public.delete_account() returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'login_required';
  end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke execute on function public.delete_account() from public, anon, authenticated;
grant execute on function public.delete_account() to authenticated;

-- Keep-alive for the hosted project.
create function public.ping() returns int
language sql stable security definer set search_path = ''
as $$ select 1; $$;
revoke execute on function public.ping() from public, anon, authenticated;
grant execute on function public.ping() to anon, authenticated;

-- Storage: public-read bucket for problem figures; only admins write.
-- Files are stored under random UUID names (client convention).
insert into storage.buckets (id, name, public) values ('figures', 'figures', true);

create policy figures_admin_write on storage.objects
  for all to authenticated
  using (bucket_id = 'figures' and public.is_admin())
  with check (bucket_id = 'figures' and public.is_admin());
