-- Catalog functions: the only way non-admins read problems.
-- None of them returns a correct answer except get_solution, which needs a signed-in caller.
-- The caller is public.current_user_id(): an anonymous sign-in is a guest here.
-- Admins get the same published/unpublished rules here; they edit through the tables.

-- Internal: is p_answer correct for the problem? Granted to nobody.
create function public.grade(p_problem_id bigint, p_answer text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_type text;
  v_numeric_answer numeric;
  v_tolerance numeric;
  v_correct_choice_id bigint;
  v_value numeric;
begin
  select p.answer_type, s.numeric_answer, s.tolerance, s.correct_choice_id
    into v_type, v_numeric_answer, v_tolerance, v_correct_choice_id
    from public.problems p
    join public.problem_secrets s on s.problem_id = p.id
   where p.id = p_problem_id;
  if not found or p_answer is null then
    return false;
  end if;

  if v_type = 'number' then
    begin
      v_value := replace(trim(p_answer), ',', '.')::numeric;
    exception when data_exception then  -- not a number
      return false;
    end;
    return coalesce(abs(v_value - v_numeric_answer) <= v_tolerance, false);
  elsif v_type = 'choice' then
    return coalesce(p_answer = v_correct_choice_id::text, false);
  end if;
  return false;
end $$;
revoke execute on function public.grade(bigint, text) from public, anon, authenticated;

-- Internal: the id of a problem the caller may open, or the error saying why not.
-- Unpublished or missing → not_found; not free and a guest → login_required.
create function public.open_problem_id(p_number int) returns bigint
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_id bigint;
  v_is_free boolean;
begin
  select p.id, coalesce(p.is_free, false) into v_id, v_is_free
    from public.problems p
   where p.number = p_number and p.is_published is true;
  if v_id is null then
    raise exception 'not_found';
  end if;
  if not v_is_free and public.current_user_id() is null then
    raise exception 'login_required';
  end if;
  return v_id;
end $$;
revoke execute on function public.open_problem_id(int) from public, anon, authenticated;

-- Published problems for the list page. solved is false for guests.
create function public.catalog()
returns table (number int, title text, level_id smallint, topic_id smallint,
               is_free boolean, has_video boolean, solved boolean)
language sql stable security definer set search_path = ''
as $$
  select p.number, p.title, p.level_id, p.topic_id,
         coalesce(p.is_free, false),
         coalesce(p.video_url, '') <> '',
         exists (select 1 from public.attempts a
                  where a.user_id = public.current_user_id() and a.problem_id = p.id and a.is_correct)
    from public.problems p
   where p.is_published is true
   order by p.number;
$$;
revoke execute on function public.catalog() from public, anon, authenticated;
grant execute on function public.catalog() to anon, authenticated;

-- One problem for its page: statement and choices, never the answer.
create function public.get_problem(p_number int) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_id bigint := public.open_problem_id(p_number);
  v_uid uuid := public.current_user_id();
begin
  return (
    select jsonb_build_object(
      'number', p.number,
      'title', p.title,
      'statement', p.statement,
      'image_path', p.image_path,
      'level_id', p.level_id,
      'topic_id', p.topic_id,
      'answer_type', p.answer_type,
      'video_url', p.video_url,
      'is_free', coalesce(p.is_free, false),
      'choices', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'text', c.text)
                                            order by c.sort_order, c.id)
                             from public.problem_choices c where c.problem_id = p.id), '[]'::jsonb),
      'attempted', exists (select 1 from public.attempts a
                            where a.user_id = v_uid and a.problem_id = p.id),
      'solved', exists (select 1 from public.attempts a
                         where a.user_id = v_uid and a.problem_id = p.id and a.is_correct))
      from public.problems p
     where p.id = v_id);
end $$;
revoke execute on function public.get_problem(int) from public, anon, authenticated;
grant execute on function public.get_problem(int) to anon, authenticated;

-- Checks an answer. Signed-in callers with a profile get an attempts row; no limit on tries.
create function public.check_answer(p_number int, p_answer text) returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_id bigint := public.open_problem_id(p_number);
  v_uid uuid := public.current_user_id();
  v_is_correct boolean;
begin
  -- over 100 characters is never correct, and only 100 are stored
  v_is_correct := coalesce(length(p_answer) <= 100, false) and public.grade(v_id, p_answer);
  -- attempts.user_id references profiles: a caller without a nickname yet records nothing
  if v_uid is not null and exists (select 1 from public.profiles pr where pr.id = v_uid) then
    insert into public.attempts (user_id, problem_id, answer, is_correct)
    values (v_uid, v_id, left(p_answer, 100), v_is_correct);
  end if;
  return v_is_correct;
end $$;
revoke execute on function public.check_answer(int, text) from public, anon, authenticated;
grant execute on function public.check_answer(int, text) to anon, authenticated;

-- The answer (number as text, or the correct choice's text) and the solution.
-- Any signed-in caller, any published problem; no attempt needed first.
-- Granted to anon too, so a guest gets login_required rather than a permission error.
create function public.get_solution(p_number int) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_id bigint;
begin
  if public.current_user_id() is null then
    raise exception 'login_required';
  end if;
  v_id := public.open_problem_id(p_number);
  return (
    select jsonb_build_object(
      'answer', case p.answer_type
                  when 'number' then s.numeric_answer::text
                  when 'choice' then c.text
                end,
      'solution', s.solution)
      from public.problems p
      left join public.problem_secrets s on s.problem_id = p.id
      left join public.problem_choices c on c.id = s.correct_choice_id and c.problem_id = p.id
     where p.id = v_id);
end $$;
revoke execute on function public.get_solution(int) from public, anon, authenticated;
grant execute on function public.get_solution(int) to anon, authenticated;
