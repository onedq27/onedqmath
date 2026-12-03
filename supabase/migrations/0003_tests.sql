-- Timed tests: one attempt per user, graded here, leaderboard.
-- Scores and times are computed only in this file. Answers and solutions of a test's
-- problems reach a participant only through test_result, once the test is closed and
-- no attempt on it is still running. Admins call these functions like anyone else.

create table public.tests (
  id bigint generated always as identity primary key,
  title text not null,
  description text default '',
  duration_minutes int not null check (duration_minutes > 0),
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  created_at timestamptz default now(),
  closed_at timestamptz
);

create table public.test_problems (
  test_id bigint not null references public.tests (id) on delete cascade,
  problem_id bigint not null references public.problems (id),
  position int not null,
  primary key (test_id, problem_id)
);

create table public.test_attempts (
  id bigint generated always as identity primary key,
  test_id bigint not null references public.tests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  deadline timestamptz not null,
  submitted_at timestamptz,
  score int,
  duration_seconds int,
  unique (test_id, user_id)
);

create table public.test_answers (
  attempt_id bigint not null references public.test_attempts (id) on delete cascade,
  problem_id bigint not null references public.problems (id),
  answer text,
  is_correct boolean,
  primary key (attempt_id, problem_id)
);

create index on public.test_problems (problem_id);
create index on public.test_attempts (user_id);
create index on public.test_answers (problem_id);

-- ---- RLS and grants: admins only; everyone else goes through the functions below ----
alter table public.tests enable row level security;
alter table public.test_problems enable row level security;
alter table public.test_attempts enable row level security;
alter table public.test_answers enable row level security;

create policy tests_admin_all on public.tests for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy test_problems_admin_all on public.test_problems for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy test_attempts_admin_all on public.test_attempts for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy test_answers_admin_all on public.test_answers for all to authenticated using (public.is_admin()) with check (public.is_admin());

revoke all on public.tests, public.test_problems, public.test_attempts, public.test_answers from anon, authenticated;
grant select, insert, update, delete on
  public.tests, public.test_problems, public.test_attempts, public.test_answers
  to authenticated;
grant usage, select on sequence public.tests_id_seq, public.test_attempts_id_seq to authenticated;

-- ---- triggers ----------------------------------------------------------------------

-- status goes draft → published → closed only; closing sets closed_at, nothing else does.
create function public.tests_status_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' then
      raise exception 'test_status_invalid';
    end if;
    new.closed_at := null;
    return new;
  end if;
  if new.status is distinct from old.status
     and not (old.status = 'draft' and new.status = 'published')
     and not (old.status = 'published' and new.status = 'closed') then
    raise exception 'test_status_invalid';
  end if;
  if new.status = 'closed' and old.status <> 'closed' then
    new.closed_at := now();
  else
    new.closed_at := old.closed_at;
  end if;
  return new;
end $$;
revoke execute on function public.tests_status_guard() from public, anon, authenticated;
create trigger tests_status_guard before insert or update on public.tests
  for each row execute function public.tests_status_guard();

-- test_problems change only while their test is draft, and never hold a published problem.
-- A problem sits in one test only: otherwise a closed test's results would show the answers
-- of a problem that another test still uses.
-- A missing test means the row goes with its test (on delete cascade): allowed.
create function public.test_problems_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE')
     and exists (select 1 from public.tests t where t.id = old.test_id and t.status <> 'draft') then
    raise exception 'test_not_draft';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  if exists (select 1 from public.tests t where t.id = new.test_id and t.status <> 'draft') then
    raise exception 'test_not_draft';
  end if;
  -- lock the problem: a concurrent publish of it waits for this row, or this waits for it
  perform 1 from public.problems p where p.id = new.problem_id for update;
  if exists (select 1 from public.problems p where p.id = new.problem_id and p.is_published is true) then
    raise exception 'problem_is_published';
  end if;
  if (tg_op = 'INSERT' or new.problem_id <> old.problem_id or new.test_id <> old.test_id)
     and exists (select 1 from public.test_problems tp
                  where tp.problem_id = new.problem_id and tp.test_id <> new.test_id) then
    raise exception 'problem_in_other_test';
  end if;
  return new;
end $$;
revoke execute on function public.test_problems_guard() from public, anon, authenticated;
create trigger test_problems_guard before insert or update or delete on public.test_problems
  for each row execute function public.test_problems_guard();

-- Internal: does any attempt on the test still run? Closing a test leaves attempts
-- running, so answers stay hidden (test_result, publishing) until this is false.
create function public.test_has_running_attempt(p_test_id bigint) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.test_attempts a
                  where a.test_id = p_test_id
                    and a.submitted_at is null and a.deadline > now());
$$;
revoke execute on function public.test_has_running_attempt(bigint) from public, anon, authenticated;

-- A problem cannot be published while a test that is not closed holds it,
-- nor while an attempt on a (closed) test holding it still runs.
create function public.problems_publish_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.is_published is true and old.is_published is not true then
    if exists (select 1 from public.test_problems tp
                 join public.tests t on t.id = tp.test_id
                where tp.problem_id = new.id and t.status <> 'closed') then
      raise exception 'problem_in_open_test';
    end if;
    if exists (select 1 from public.test_problems tp
                where tp.problem_id = new.id and public.test_has_running_attempt(tp.test_id)) then
      raise exception 'problem_in_running_attempt';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.problems_publish_guard() from public, anon, authenticated;
create trigger problems_publish_guard before update of is_published on public.problems
  for each row execute function public.problems_publish_guard();

-- ---- internal helpers (granted to nobody) --------------------------------------------

-- The caller's id; login_required for a guest (anonymous sign-ins included) or a caller without a profile.
create function public.require_profile() returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_uid uuid := public.current_user_id();
begin
  if v_uid is null or not exists (select 1 from public.profiles p where p.id = v_uid) then
    raise exception 'login_required';
  end if;
  return v_uid;
end $$;
revoke execute on function public.require_profile() from public, anon, authenticated;

-- Ends an attempt: grades its answers, sets score, submitted_at and duration.
-- No-op if already ended. Locks the attempt row so concurrent callers grade it once.
create function public.finalize_attempt(p_attempt_id bigint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_attempt public.test_attempts%rowtype;
  v_submitted_at timestamptz;
begin
  select * into v_attempt from public.test_attempts a where a.id = p_attempt_id for update;
  if not found or v_attempt.submitted_at is not null then
    return;
  end if;
  update public.test_answers ta
     set is_correct = public.grade(ta.problem_id, ta.answer)
   where ta.attempt_id = p_attempt_id;
  v_submitted_at := least(now(), v_attempt.deadline);
  update public.test_attempts a
     set submitted_at = v_submitted_at,
         score = (select count(*) from public.test_answers ta
                   where ta.attempt_id = p_attempt_id and ta.is_correct),
         duration_seconds = floor(extract(epoch from v_submitted_at - v_attempt.started_at))::int
   where a.id = p_attempt_id;
end $$;
revoke execute on function public.finalize_attempt(bigint) from public, anon, authenticated;

-- Ends every attempt of a test whose deadline has passed.
create function public.finalize_expired_attempts(p_test_id bigint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id bigint;
begin
  -- unlocked read: finalize_attempt re-checks under its row lock, which makes this safe
  for v_id in
    select a.id from public.test_attempts a
     where a.test_id = p_test_id and a.submitted_at is null and a.deadline <= now()
     order by a.id
  loop
    perform public.finalize_attempt(v_id);
  end loop;
end $$;
revoke execute on function public.finalize_expired_attempts(bigint) from public, anon, authenticated;

-- ---- functions for the site -------------------------------------------------------------
-- Granted to anon too, so a guest gets login_required rather than a permission error.

-- Published and closed tests, with the caller's state on each.
create function public.list_tests()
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
   where t.status in ('published', 'closed')
   order by t.created_at desc, t.id desc;
end $$;
revoke execute on function public.list_tests() from public, anon, authenticated;
grant execute on function public.list_tests() to anon, authenticated;

-- Starts the caller's one attempt. The unique (test_id, user_id) decides races.
create function public.start_test(p_test_id bigint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_status text;
  v_minutes int;
begin
  -- for share: an admin closing the test waits for this start to commit, and vice versa
  select t.status, t.duration_minutes into v_status, v_minutes
    from public.tests t where t.id = p_test_id for share;
  if v_status is distinct from 'published' then
    raise exception 'test_not_open';
  end if;
  begin
    insert into public.test_attempts (test_id, user_id, started_at, deadline)
    values (p_test_id, v_uid, now(), now() + make_interval(mins => v_minutes));
  exception when unique_violation then
    raise exception 'already_started';
  end;
end $$;
revoke execute on function public.start_test(bigint) from public, anon, authenticated;
grant execute on function public.start_test(bigint) to anon, authenticated;

-- The caller's attempt; problems and saved answers only while it runs. Never answers or solutions.
create function public.get_attempt(p_test_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_attempt public.test_attempts%rowtype;
  v_result jsonb;
begin
  select * into v_attempt from public.test_attempts a
   where a.test_id = p_test_id and a.user_id = v_uid;
  if not found then
    raise exception 'not_started';
  end if;
  -- unlocked read: finalize_attempt re-checks under its row lock, which makes this safe
  if v_attempt.submitted_at is null and v_attempt.deadline <= now() then
    perform public.finalize_attempt(v_attempt.id);
    select * into v_attempt from public.test_attempts a where a.id = v_attempt.id;
  end if;

  v_result := jsonb_build_object(
    'server_now', now(),
    'started_at', v_attempt.started_at,
    'deadline', v_attempt.deadline,
    'finished', v_attempt.submitted_at is not null);
  if v_attempt.submitted_at is not null then
    return v_result;
  end if;

  return v_result || jsonb_build_object(
    'problems', coalesce((
      select jsonb_agg(jsonb_build_object(
               'problem_id', p.id,
               'position', tp.position,
               'title', p.title,
               'statement', p.statement,
               'image_path', p.image_path,
               'answer_type', p.answer_type,
               'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.text)
                                                     order by c.sort_order, c.id)
                                      from public.problem_choices c where c.problem_id = p.id), '[]'::jsonb))
             order by tp.position, p.id)
        from public.test_problems tp
        join public.problems p on p.id = tp.problem_id
       where tp.test_id = p_test_id), '[]'::jsonb),
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('problem_id', ta.problem_id, 'answer', ta.answer)
                       order by ta.problem_id)
        from public.test_answers ta
       where ta.attempt_id = v_attempt.id), '[]'::jsonb));
end $$;
revoke execute on function public.get_attempt(bigint) from public, anon, authenticated;
grant execute on function public.get_attempt(bigint) to anon, authenticated;

-- Saves (or replaces) one answer of the caller's running attempt. Stores at most 100 characters.
create function public.save_answer(p_test_id bigint, p_problem_id bigint, p_answer text) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_attempt public.test_attempts%rowtype;
begin
  -- for update: waits for a concurrent finalize, so no answer lands after grading
  select * into v_attempt from public.test_attempts a
   where a.test_id = p_test_id and a.user_id = v_uid for update;
  if not found then
    raise exception 'not_started';
  end if;
  if v_attempt.submitted_at is not null or v_attempt.deadline <= now() then
    raise exception 'time_up';
  end if;
  if not exists (select 1 from public.test_problems tp
                  where tp.test_id = p_test_id and tp.problem_id = p_problem_id) then
    raise exception 'not_found';
  end if;
  insert into public.test_answers (attempt_id, problem_id, answer)
  values (v_attempt.id, p_problem_id, left(p_answer, 100))
  on conflict (attempt_id, problem_id) do update set answer = excluded.answer;
end $$;
revoke execute on function public.save_answer(bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.save_answer(bigint, bigint, text) to anon, authenticated;

-- Ends the caller's attempt now (or at its deadline if that has passed). Repeat calls do nothing.
create function public.submit_test(p_test_id bigint) returns void
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_attempt_id bigint;
begin
  select a.id into v_attempt_id from public.test_attempts a
   where a.test_id = p_test_id and a.user_id = v_uid;
  if v_attempt_id is null then
    raise exception 'not_started';
  end if;
  -- finalize_attempt locks the row and does nothing if it already ended: repeat calls are no-ops
  perform public.finalize_attempt(v_attempt_id);
end $$;
revoke execute on function public.submit_test(bigint) from public, anon, authenticated;
grant execute on function public.submit_test(bigint) to anon, authenticated;

-- The caller's result once their attempt has ended: score, total and time at once. Which
-- answers were right, the correct answers and the solutions only when revealed: the test is
-- closed and no attempt on it is still running.
create function public.test_result(p_test_id bigint) returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_uid uuid := public.require_profile();
  v_attempt public.test_attempts%rowtype;
  v_revealed boolean;
begin
  select * into v_attempt from public.test_attempts a
   where a.test_id = p_test_id and a.user_id = v_uid;
  if not found then
    raise exception 'not_available_yet';
  end if;
  -- unlocked read: finalize_attempt re-checks under its row lock, which makes this safe
  if v_attempt.submitted_at is null and v_attempt.deadline <= now() then
    perform public.finalize_attempt(v_attempt.id);
    select * into v_attempt from public.test_attempts a where a.id = v_attempt.id;
  end if;
  if v_attempt.submitted_at is null then
    raise exception 'not_available_yet';
  end if;

  v_revealed := exists (select 1 from public.tests t where t.id = p_test_id and t.status = 'closed')
                and not public.test_has_running_attempt(p_test_id);

  return jsonb_build_object(
    'score', v_attempt.score,
    'total', (select count(*) from public.test_problems tp where tp.test_id = p_test_id),
    'duration_seconds', v_attempt.duration_seconds,
    'revealed', v_revealed,
    'items', coalesce((
      select jsonb_agg(
               jsonb_build_object(
                 'position', tp.position,
                 'title', p.title,
                 'answer_type', p.answer_type,
                 -- display text: the picked choice's text, or the typed answer
                 'my_answer', case p.answer_type
                                when 'choice' then mc.text
                                else ta.answer
                              end)
               || case when v_revealed then jsonb_build_object(
                    'is_correct', coalesce(ta.is_correct, false),
                    'statement', p.statement,
                    'correct_answer', case p.answer_type
                                        when 'number' then trim_scale(s.numeric_answer)::text
                                        when 'choice' then c.text
                                      end,
                    'solution', s.solution)
                  else '{}'::jsonb end
             order by tp.position, p.id)
        from public.test_problems tp
        join public.problems p on p.id = tp.problem_id
        left join public.test_answers ta on ta.attempt_id = v_attempt.id and ta.problem_id = p.id
        left join public.problem_choices mc on mc.problem_id = p.id and mc.id::text = ta.answer
        left join public.problem_secrets s on s.problem_id = p.id
        left join public.problem_choices c on c.id = s.correct_choice_id and c.problem_id = p.id
       where tp.test_id = p_test_id), '[]'::jsonb));
end $$;
revoke execute on function public.test_result(bigint) from public, anon, authenticated;
grant execute on function public.test_result(bigint) to anon, authenticated;

-- Finished attempts ranked by score, then time. Ends expired attempts first.
create function public.leaderboard(p_test_id bigint)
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
   where a.test_id = p_test_id and a.submitted_at is not null
   order by 1, pr.nickname;
end $$;
revoke execute on function public.leaderboard(bigint) from public, anon, authenticated;
grant execute on function public.leaderboard(bigint) to anon, authenticated;
