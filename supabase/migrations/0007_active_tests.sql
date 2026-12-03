-- Tests can be switched off (hidden from users, cannot be started) and at most four
-- published tests can be on at once. A public list of them feeds the home page sidebar.

alter table public.tests add column is_active boolean not null default true;

-- At most four tests are published and on at the same time.
create function public.tests_active_limit() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'published' and new.is_active
     and (tg_op = 'INSERT' or old.status <> 'published' or not old.is_active) then
    -- one at a time, so two admins cannot both take the last free place
    perform pg_advisory_xact_lock(hashtext('public.tests_active_limit'));
    if (select count(*) from public.tests t
         where t.status = 'published' and t.is_active and t.id <> new.id) >= 4 then
      raise exception 'too_many_active_tests';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.tests_active_limit() from public, anon, authenticated;
create trigger tests_active_limit before insert or update on public.tests
  for each row execute function public.tests_active_limit();

-- Published and closed tests that are on, with the caller's state on each.
create or replace function public.list_tests()
returns table (id bigint, title text, description text, duration_minutes int, status text,
               problem_count int, my_state text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
begin
  return query
  select t.id, t.title, t.description, t.duration_minutes, t.status,
         (select count(*)::int from public.test_problems tp where tp.test_id = t.id),
         case
           when a.id is null then 'not_started'
           when a.submitted_at is not null or a.deadline <= now() then 'finished'
           else 'in_progress'
         end
    from public.tests t
    left join public.test_attempts a on a.test_id = t.id and a.user_id = v_uid
   where t.status in ('published', 'closed') and t.is_active
   order by t.created_at desc, t.id desc;
end $$;

-- The open tests (published and on), newest first, for everyone including guests.
-- my_state is null for a guest or a caller without a profile.
create function public.active_tests()
returns table (id bigint, title text, duration_minutes int, problem_count int, my_state text)
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, t.duration_minutes,
         (select count(*)::int from public.test_problems tp where tp.test_id = t.id),
         case
           when public.current_user_id() is null then null
           when a.id is null then 'not_started'
           when a.submitted_at is not null or a.deadline <= now() then 'finished'
           else 'in_progress'
         end
    from public.tests t
    left join public.test_attempts a on a.test_id = t.id and a.user_id = public.current_user_id()
   where t.status = 'published' and t.is_active
   order by t.created_at desc, t.id desc
   limit 4;
$$;
revoke execute on function public.active_tests() from public, anon, authenticated;
grant execute on function public.active_tests() to anon, authenticated;

-- A test that is switched off cannot be started.
create or replace function public.start_test(p_test_id bigint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_status text;
  v_active boolean;
  v_minutes int;
begin
  -- for share: an admin closing the test waits for this start to commit, and vice versa
  select t.status, t.is_active, t.duration_minutes into v_status, v_active, v_minutes
    from public.tests t where t.id = p_test_id for share;
  if v_status is distinct from 'published' or v_active is not true then
    raise exception 'test_not_open';
  end if;
  begin
    insert into public.test_attempts (test_id, user_id, started_at, deadline)
    values (p_test_id, v_uid, now(), now() + make_interval(mins => v_minutes));
  exception when unique_violation then
    raise exception 'already_started';
  end;
end $$;
