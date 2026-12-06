-- The result of a test lists its problems by title only; with the picture beside each title
-- a participant sees at once which problem a line is about. The picture is the one the
-- running test already showed, so it is sent whether or not the result is revealed.
create or replace function public.test_result(p_test_id bigint) returns jsonb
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
                 'image_path', p.image_path,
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
