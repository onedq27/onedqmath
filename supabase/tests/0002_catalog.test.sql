begin;
select plan(66);

-- ---- helpers (copy these into every DB test file) --------------------------
create function pg_temp.make_user(uid uuid, nick text, admin boolean default false)
returns void language plpgsql as $$
begin
  insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
          nick || '@example.test', '{}', jsonb_build_object('nickname', nick), now(), now());
  -- profiles may be created by a trigger in later tasks; make sure the row exists
  insert into public.profiles (id, nickname, is_admin) values (uid, nick, admin)
  on conflict (id) do update set nickname = excluded.nickname, is_admin = excluded.is_admin;
end $$;

create function pg_temp.act_as(who text, uid uuid default null)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when uid is null then '' else json_build_object('sub', uid, 'role', who)::text end, true);
  execute format('set local role %I', who);
end $$;

create function pg_temp.act_as_postgres() returns void language plpgsql as $$
begin execute 'reset role'; end $$;
-- a signed-in anonymous user (Supabase anonymous sign-in): role authenticated, is_anonymous claim
create function pg_temp.act_as_anonymous(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', uid, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  execute 'set local role authenticated';
end $$;
grant all on function pg_temp.make_user(uuid, text, boolean), pg_temp.act_as(text, uuid), pg_temp.act_as_postgres(),
  pg_temp.act_as_anonymous(uuid) to public;
-- ----------------------------------------------------------------------------

-- fixtures (as superuser)
-- users: b1 has a profile, a1 is an admin, c1 is signed in but has no profile yet
select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'admin1', true);
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b1', 'user1', false);
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'new1@example.test', '{}', '{}', now(), now());

-- problem 1: free, published, number answer 12.5, tolerance 0
insert into public.problems (id, number, title, statement, level_id, answer_type, video_url, is_free, is_published)
  overriding system value
  values (9001, 1, 'One', 'Find $x$.', 1, 'number', 'https://youtube.com/shorts/x', true, true);
insert into public.problem_secrets (problem_id, numeric_answer, tolerance, solution)
  values (9001, 12.5, 0, 'Solution one');

-- problem 2: locked, published, choice type with 4 choices (9203 is correct)
insert into public.problems (id, number, title, statement, level_id, answer_type, is_free, is_published)
  overriding system value
  values (9002, 2, 'Two', 'Pick one.', 2, 'choice', false, true);
insert into public.problem_choices (id, problem_id, text, sort_order) overriding system value values
  (9201, 9002, 'Choice A', 1), (9202, 9002, 'Choice B', 2),
  (9203, 9002, 'Choice C', 3), (9204, 9002, 'Choice D', 4);
insert into public.problem_secrets (problem_id, correct_choice_id, solution)
  values (9002, 9203, 'Solution two');
insert into public.problem_topics (problem_id, topic_id) values (9001, 1), (9002, 2);

-- problem 3: unpublished (and free, so only publication hides it)
insert into public.problems (id, number, title, answer_type, is_free, is_published)
  overriding system value
  values (9003, 3, 'Three', 'number', true, false);
insert into public.problem_secrets (problem_id, numeric_answer, solution) values (9003, 7, 'Solution three');

-- ---- privileges -------------------------------------------------------------
select is(pg_get_function_result('public.catalog()'::regprocedure),
  'TABLE(number integer, title text, level_id smallint, topic_ids smallint[], is_free boolean, has_video boolean, solved boolean, image_path text)',
  'catalog returns only the listed columns (no statement, no answer)');
select ok(not has_function_privilege('anon', 'public.grade(bigint, text)', 'execute')
      and not has_function_privilege('authenticated', 'public.grade(bigint, text)', 'execute')
      and not has_function_privilege('anon', 'public.open_problem_id(integer)', 'execute')
      and not has_function_privilege('authenticated', 'public.open_problem_id(integer)', 'execute'),
  'internal grade and open_problem_id are executable by neither anon nor authenticated');
select ok(has_function_privilege('anon', 'public.get_solution(integer)', 'execute')
      and has_function_privilege('authenticated', 'public.get_solution(integer)', 'execute'),
  'get_solution is callable by anon (to get login_required) and authenticated');

-- ---- guest ------------------------------------------------------------------
select pg_temp.act_as('anon');
select is((select array_agg(c.number order by c.number) from public.catalog() c where c.number in (1, 2, 3)),
  array[1, 2], 'guest catalog lists 1 and 2, not 3');
select is((select array_agg(c.number) from public.catalog() c),
  (select array_agg(c.number order by c.number) from public.catalog() c), 'catalog is ordered by number');
select is((select row(c.title, c.level_id, c.topic_ids, c.is_free, c.has_video, c.solved)::text
           from public.catalog() c where c.number = 1),
  '(One,1,{1},t,t,f)', 'guest catalog row 1 values');
select is((select row(c.is_free, c.has_video, c.solved)::text from public.catalog() c where c.number = 2),
  '(f,f,f)', 'guest catalog row 2: locked, no video, not solved');
select throws_ok($$select public.grade(9001, '12.5')$$, '42501', null, 'guest cannot call grade');

select is(public.get_problem(1)->>'title', 'One', 'guest get_problem(1) works');
select is(public.get_problem(1)->'choices', '[]'::jsonb, 'number problem has an empty choices array');
select is(public.get_problem(1)->>'solved', 'false', 'guest has not solved problem 1');
select throws_ok($$select public.get_problem(2)$$, null, 'login_required', 'guest get_problem(2) → login_required');
select throws_ok($$select public.get_problem(3)$$, null, 'not_found', 'guest get_problem(3) → not_found');
select throws_ok($$select public.get_problem(999)$$, null, 'not_found', 'guest get_problem(missing) → not_found');

select is(public.check_answer(1, '12.5'), true, 'guest 12.5 correct');
select is(public.check_answer(1, '12,5'), true, 'guest 12,5 correct');
select is(public.check_answer(1, ' 12.5 '), true, 'guest padded 12.5 correct');
select is(public.check_answer(1, '12.50'), true, 'guest 12.50 correct');
select is(public.check_answer(1, '13'), false, 'guest 13 wrong');
select is(public.check_answer(1, 'abc'), false, 'guest abc wrong');
select is(public.check_answer(1, ''), false, 'guest empty wrong');
select is(public.check_answer(1, null), false, 'guest null wrong');
select is(public.check_answer(1, 'NaN'), false, 'guest NaN wrong');
select throws_ok($$select public.check_answer(2, '9203')$$, null, 'login_required', 'guest check_answer(2) → login_required');
select throws_ok($$select public.check_answer(3, '7')$$, null, 'not_found', 'guest check_answer(3) → not_found');
select throws_ok($$select public.get_solution(1)$$, null, 'login_required', 'anon get_solution → login_required');
select throws_ok($$select public.get_solution(3)$$, null, 'login_required', 'anon get_solution on unpublished → login_required');
select is(public.check_answer(1, repeat(' ', 100) || '12.5'), false, 'guest answer over 100 characters is false');

-- authenticated role with no user (no sub claim) is a guest too
select pg_temp.act_as('authenticated');
select throws_ok($$select public.get_solution(1)$$, null, 'login_required', 'authenticated without a user: get_solution → login_required');
select throws_ok($$select public.get_problem(2)$$, null, 'login_required', 'authenticated without a user is a guest');

select pg_temp.act_as_postgres();
select is((select count(*) from public.attempts), 0::bigint, 'guest checks write no attempts');

-- tolerance
update public.problem_secrets set tolerance = 0.01 where problem_id = 9001;
select pg_temp.act_as('anon');
select is(public.check_answer(1, '12.505'), true, 'tolerance 0.01: 12.505 correct');
select is(public.check_answer(1, '12.52'), false, 'tolerance 0.01: 12.52 wrong');
select pg_temp.act_as_postgres();
update public.problem_secrets set tolerance = 0 where problem_id = 9001;

-- ---- user with a profile ----------------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((select array_agg(k order by k) from jsonb_object_keys(public.get_problem(2)) k),
  array['answer_type', 'attempted', 'choices', 'image_path', 'is_free', 'level_id', 'number',
        'solved', 'statement', 'title', 'topic_ids', 'video_url'],
  'get_problem(2) has exactly the listed keys');
select is(public.get_problem(2)->'choices',
  '[{"id": 9201, "text": "Choice A"}, {"id": 9202, "text": "Choice B"},
    {"id": 9203, "text": "Choice C"}, {"id": 9204, "text": "Choice D"}]'::jsonb,
  'choices are {id, text} in sort_order and nothing more');
select is(public.get_problem(2)->>'attempted', 'false', 'not attempted yet');
select throws_ok($$select public.get_problem(3)$$, null, 'not_found', 'user get_problem(3) → not_found');

select is(public.check_answer(2, '9201'), false, 'user wrong choice id → false');
select is(public.get_problem(2)->>'attempted', 'true', 'attempted after a wrong answer');
select is(public.get_problem(2)->>'solved', 'false', 'not solved after a wrong answer');
select is(public.check_answer(2, 'abc'), false, 'user abc on a choice problem → false');
select is(public.check_answer(2, '9203'), true, 'user correct choice id → true');
select is(public.get_problem(2)->>'solved', 'true', 'solved after the correct answer');
select is((select c.solved from public.catalog() c where c.number = 2), true, 'catalog shows 2 as solved');
select is((select c.solved from public.catalog() c where c.number = 1), false, 'catalog shows 1 as not solved');
select throws_ok($$select public.check_answer(3, '7')$$, null, 'not_found', 'user check_answer(3) → not_found');

select pg_temp.act_as_postgres();
select is((select string_agg(a.answer || ':' || a.is_correct::text, ',' order by a.id) from public.attempts a
           where a.user_id = '00000000-0000-0000-0000-0000000000b1' and a.problem_id = 9002),
  '9201:false,abc:false,9203:true', 'one attempts row per check, the correct one recorded as correct');

-- long answers: graded false, stored truncated to 100 characters
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is(public.check_answer(1, repeat('7', 1000)), false, 'user answer of 1000 characters is false');
select is(public.check_answer(1, repeat(' ', 97) || '12.5'), false, 'correct answer padded past 100 characters is false');
select is(public.check_answer(1, repeat(' ', 96) || '12.5'), true, 'correct answer of exactly 100 characters is graded');
select pg_temp.act_as_postgres();
select is((select string_agg(length(a.answer)::text || ':' || a.is_correct::text, ',' order by a.id) from public.attempts a
           where a.user_id = '00000000-0000-0000-0000-0000000000b1' and a.problem_id = 9001),
  '100:false,100:false,100:true', 'long answers are stored truncated to 100 characters');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is(public.get_solution(1), '{"answer": "12.5", "solution": "Solution one"}'::jsonb,
  'user without an attempt gets the number answer and solution');
select is(public.get_solution(2), '{"answer": "Choice C", "solution": "Solution two"}'::jsonb,
  'choice problem solution gives the correct choice text');
select throws_ok($$select public.get_solution(3)$$, null, 'not_found', 'get_solution(3) → not_found');

-- ---- anonymous sign-in (is_anonymous claim) is a guest, even for a user id with a profile ----
select pg_temp.act_as_anonymous('00000000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.get_solution(1)$$, null, 'login_required', 'anonymous: get_solution → login_required');
select throws_ok($$select public.get_problem(2)$$, null, 'login_required', 'anonymous: get_problem on a locked problem → login_required');
select throws_ok($$select public.check_answer(2, '9203')$$, null, 'login_required', 'anonymous: check_answer on a locked problem → login_required');
select is(public.get_problem(1)->>'attempted', 'false', 'anonymous: get_problem shows no attempts of that id');
select is((select c.solved from public.catalog() c where c.number = 2), false, 'anonymous: catalog shows nothing solved');
select is(public.check_answer(1, '12.5'), true, 'anonymous: a free problem can be checked');
select pg_temp.act_as_postgres();
select is((select count(*) from public.attempts
            where user_id = '00000000-0000-0000-0000-0000000000b1' and problem_id = 9001),
  3::bigint, 'anonymous: a check records no attempt');

-- ---- signed in, no profile yet ----------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c1');
select is(public.get_problem(2)->>'title', 'Two', 'profile-less user can open a locked problem');
select is(public.check_answer(2, '9203'), true, 'profile-less user can check an answer');
select is(public.get_solution(2)->>'answer', 'Choice C', 'profile-less user can get the solution');
select pg_temp.act_as_postgres();
select is((select count(*) from public.attempts where user_id = '00000000-0000-0000-0000-0000000000c1'),
  0::bigint, 'no attempts row for a user without a profile');

-- ---- admin: same rules here ---------------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select throws_ok($$select public.get_problem(3)$$, null, 'not_found', 'admin get_problem(3) → not_found');

select * from finish();
rollback;
