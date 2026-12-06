begin;
select plan(138);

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

-- ---- fixtures (as superuser) ------------------------------------------------
-- a1 admin; b1..b4 users taking test 801; d1..d7 leaderboard fixtures; c1 signed in without a profile
select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'admin1', true);
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b1', 'user1');
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b2', 'user2');
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b3', 'user3');
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b4', 'user4');
select pg_temp.make_user(('00000000-0000-0000-0000-0000000000d' || n)::uuid, 'lb' || n) from generate_series(1, 7) n;
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'new1@example.test', '{}', '{}', now(), now());

-- 9101..9103 and 9105 unpublished; 9104 published
insert into public.problems (id, number, title, statement, answer_type, is_free, is_published) overriding system value values
  (9101, 101, 'Alpha', 'Find $a$.', 'number', true, false),
  (9102, 102, 'Beta', 'Pick $b$.', 'choice', true, false),
  (9103, 103, 'Gamma', 'Find $c$.', 'number', true, false),
  (9104, 104, 'Delta', 'Public.', 'number', true, true),
  (9105, 105, 'Epsilon', 'Spare.', 'number', true, false);
update public.problems set image_path = '102.png' where id = 9102;
insert into public.problem_choices (id, problem_id, text, sort_order) overriding system value values
  (9201, 9102, 'B one', 1), (9202, 9102, 'B two', 2), (9203, 9102, 'B three', 3);
insert into public.problem_secrets (problem_id, numeric_answer, correct_choice_id, solution) values
  (9101, 5, null, 'Sol alpha'), (9102, null, 9202, 'Sol beta'), (9103, 7.50, null, 'Sol gamma'),
  (9104, 1, null, 'Sol delta'), (9105, 2, null, 'Sol epsilon');

insert into public.tests (id, title, description, duration_minutes) overriding system value values
  (801, 'Main', 'The main test', 10), (802, 'Draft', '', 5), (803, 'Closed', '', 5),
  (804, 'Board', '', 5), (805, 'Ties', '', 5);

-- ---- privileges ---------------------------------------------------------------
select ok(
  (select bool_and(has_function_privilege(r, f, 'execute'))
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['public.list_tests()', 'public.start_test(bigint)', 'public.get_attempt(bigint)',
                       'public.save_answer(bigint, bigint, text)', 'public.submit_test(bigint)',
                       'public.test_result(bigint)', 'public.leaderboard(bigint)']) f),
  'the seven test functions are executable by anon and authenticated');
select ok(
  (select bool_and(not has_function_privilege(r, f, 'execute'))
     from unnest(array['anon', 'authenticated']) r,
          unnest(array['public.require_profile()', 'public.finalize_attempt(bigint)',
                       'public.finalize_expired_attempts(bigint)']) f),
  'internal helpers are executable by neither anon nor authenticated');

-- ---- triggers -----------------------------------------------------------------
-- test_problems: only while the test is draft; never a published problem
select lives_ok($$insert into public.test_problems (test_id, problem_id, position)
                  values (801, 9102, 1), (801, 9101, 2), (801, 9103, 3)$$,
  'problems can be added to a draft test');
select throws_ok($$insert into public.test_problems (test_id, problem_id, position) values (802, 9104, 1)$$,
  null, 'problem_is_published', 'a published problem cannot be added to a test');
select lives_ok($$insert into public.test_problems (test_id, problem_id, position) values (802, 9105, 1)$$,
  'an unpublished problem can be added to a test');
select lives_ok($$update public.test_problems set position = 2 where test_id = 802$$,
  'test_problems can change while draft');
select throws_ok($$update public.test_problems set problem_id = 9104 where test_id = 802$$,
  null, 'problem_is_published', 'a test_problems row cannot be changed to a published problem');

-- problems.is_published: not while in a test that is not closed (802 is draft)
select throws_ok($$update public.problems set is_published = true where id = 9105$$,
  null, 'problem_in_open_test', 'a problem in a draft test cannot be published');
select lives_ok($$update public.problems set is_free = false, title = title where id = 9105$$,
  'a problem in a draft test can be made not free');
select throws_ok($$update public.problems set is_free = true where id = 9105$$,
  null, 'problem_in_open_test', 'a problem in a draft test cannot be made free');
select lives_ok($$delete from public.test_problems where test_id = 802$$,
  'test_problems can be deleted while draft');

-- tests.status: draft → published → closed only
select throws_ok($$update public.tests set status = 'closed' where id = 802$$,
  null, 'test_status_invalid', 'draft → closed fails');
select throws_ok($$insert into public.tests (title, duration_minutes, status) values ('x', 5, 'published')$$,
  null, 'test_status_invalid', 'a test is created as draft');
select lives_ok($$update public.tests set status = 'published' where id in (801, 803, 804, 805)$$,
  'draft → published');
insert into public.test_problems (test_id, problem_id, position) values (802, 9105, 1);
-- a problem sits in one test only (9101 is in 801)
select throws_ok($$insert into public.test_problems (test_id, problem_id, position) values (802, 9101, 2)$$,
  null, 'problem_in_other_test', 'a problem already in another test cannot be added');
select throws_ok($$update public.test_problems set problem_id = 9102 where test_id = 802 and problem_id = 9105$$,
  null, 'problem_in_other_test', 'a row cannot be changed to a problem of another test');
select lives_ok($$insert into public.test_problems (test_id, problem_id, position) values (802, 9105, 3)
                  on conflict (test_id, problem_id) do update set position = excluded.position$$,
  'upserting a problem already in the same test is allowed');
select throws_ok($$update public.test_problems set test_id = 801 where test_id = 802$$,
  null, 'test_not_draft', 'a draft test''s row cannot be moved into a published test');
select throws_ok($$update public.tests set status = 'draft' where id = 801$$,
  null, 'test_status_invalid', 'published → draft fails');
select is((select closed_at from public.tests where id = 801), null, 'a published test has no closed_at');
select lives_ok($$update public.tests set status = 'closed' where id = 803$$, 'published → closed');
select is((select closed_at from public.tests where id = 803), now(), 'closing sets closed_at');
select throws_ok($$update public.tests set status = 'published' where id = 803$$,
  null, 'test_status_invalid', 'closed → published fails');
select lives_ok($$update public.tests set title = 'Closed test' where id = 803$$,
  'other columns of a closed test can change');

select throws_ok($$insert into public.test_problems (test_id, problem_id, position) values (801, 9105, 4)$$,
  null, 'test_not_draft', 'problems cannot be added to a published test');
select throws_ok($$update public.test_problems set position = 9 where test_id = 801 and problem_id = 9101$$,
  null, 'test_not_draft', 'test_problems of a published test cannot change');
select throws_ok($$delete from public.test_problems where test_id = 801$$,
  null, 'test_not_draft', 'test_problems of a published test cannot be deleted');
select throws_ok($$update public.problems set is_published = true where id = 9101$$,
  null, 'problem_in_open_test', 'a problem in a published test cannot be published');
update public.problems set is_free = false where id = 9101;
select throws_ok($$update public.problems set is_free = true where id = 9101$$,
  null, 'problem_in_open_test', 'a problem in a published test cannot be made free');

-- leaderboard fixtures: finished attempts on 804 and 805, one running attempt on 804
insert into public.test_attempts (test_id, user_id, started_at, deadline, submitted_at, score, duration_seconds) values
  (804, '00000000-0000-0000-0000-0000000000d1', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 3, 100),
  (804, '00000000-0000-0000-0000-0000000000d2', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 3, 200),
  (804, '00000000-0000-0000-0000-0000000000d3', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 2, 50),
  (805, '00000000-0000-0000-0000-0000000000d5', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 3, 100),
  (805, '00000000-0000-0000-0000-0000000000d6', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 3, 100),
  (805, '00000000-0000-0000-0000-0000000000d7', now() - interval '1 hour', now() - interval '55 minutes', now() - interval '58 minutes', 3, 150);
insert into public.test_attempts (test_id, user_id, started_at, deadline) values
  (804, '00000000-0000-0000-0000-0000000000d4', now(), now() + interval '5 minutes');

-- ---- table access ---------------------------------------------------------------
select pg_temp.act_as('anon');
select throws_ok('select count(*) from public.tests', '42501', null, 'anon cannot select tests');
select throws_ok('select count(*) from public.test_problems', '42501', null, 'anon cannot select test_problems');
select throws_ok('select count(*) from public.test_attempts', '42501', null, 'anon cannot select test_attempts');
select throws_ok('select count(*) from public.test_answers', '42501', null, 'anon cannot select test_answers');

-- ---- guests and callers without a profile: login_required everywhere ---------------
select throws_ok($$select * from public.list_tests()$$, null, 'login_required', 'anon list_tests → login_required');
select throws_ok($$select public.start_test(801)$$, null, 'login_required', 'anon start_test → login_required');
select throws_ok($$select public.get_attempt(801)$$, null, 'login_required', 'anon get_attempt → login_required');
select throws_ok($$select public.save_answer(801, 9101, '5')$$, null, 'login_required', 'anon save_answer → login_required');
select throws_ok($$select public.submit_test(801)$$, null, 'login_required', 'anon submit_test → login_required');
select throws_ok($$select public.test_result(801)$$, null, 'login_required', 'anon test_result → login_required');
select throws_ok($$select * from public.leaderboard(801)$$, null, 'login_required', 'anon leaderboard → login_required');

-- an anonymous sign-in is a guest, even for a user id that has a profile
select pg_temp.act_as_anonymous('00000000-0000-0000-0000-0000000000b4');
select throws_ok($$select public.start_test(801)$$, null, 'login_required', 'anonymous: start_test → login_required');
select throws_ok($$select * from public.list_tests()$$, null, 'login_required', 'anonymous: list_tests → login_required');

select pg_temp.act_as('authenticated');
select throws_ok($$select public.start_test(801)$$, null, 'login_required', 'authenticated without a user → login_required');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select * from public.list_tests()$$, null, 'login_required', 'no profile: list_tests → login_required');
select throws_ok($$select public.start_test(801)$$, null, 'login_required', 'no profile: start_test → login_required');
select throws_ok($$select public.get_attempt(801)$$, null, 'login_required', 'no profile: get_attempt → login_required');
select throws_ok($$select public.save_answer(801, 9101, '5')$$, null, 'login_required', 'no profile: save_answer → login_required');
select throws_ok($$select public.submit_test(801)$$, null, 'login_required', 'no profile: submit_test → login_required');
select throws_ok($$select public.test_result(801)$$, null, 'login_required', 'no profile: test_result → login_required');
select throws_ok($$select * from public.leaderboard(801)$$, null, 'login_required', 'no profile: leaderboard → login_required');

-- ---- user1 (b1): start, answer, submit ---------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((select count(*) from public.tests), 0::bigint, 'user sees 0 rows of tests');
select is((select count(*) from public.test_problems), 0::bigint, 'user sees 0 rows of test_problems');
select is((select count(*) from public.test_attempts), 0::bigint, 'user sees 0 rows of test_attempts');
select is((select count(*) from public.test_answers), 0::bigint, 'user sees 0 rows of test_answers');

select is((select array_agg(t.id order by t.id) from public.list_tests() t where t.id between 801 and 805),
  array[801, 803, 804, 805]::bigint[], 'list_tests shows published and closed tests, not drafts');
select is((select row(t.title, t.description, t.duration_minutes, t.status, t.problem_count, t.my_state)::text
             from public.list_tests() t where t.id = 801),
  '(Main,"The main test",10,published,3,not_started)', 'list_tests row before starting');

select throws_ok($$select public.get_attempt(801)$$, null, 'not_started', 'get_attempt before starting → not_started');
select throws_ok($$select public.save_answer(801, 9101, '5')$$, null, 'not_started', 'save_answer before starting → not_started');
select throws_ok($$select public.test_result(801)$$, null, 'not_available_yet', 'test_result before starting → not_available_yet');
select throws_ok($$select public.start_test(802)$$, null, 'test_not_open', 'start_test on a draft test → test_not_open');
select throws_ok($$select public.start_test(803)$$, null, 'test_not_open', 'start_test on a closed test → test_not_open');
select throws_ok($$select public.start_test(999)$$, null, 'test_not_open', 'start_test on a missing test → test_not_open');

select lives_ok($$select public.start_test(801)$$, 'start_test on a published test');
select throws_ok($$select public.start_test(801)$$, null, 'already_started', 'second start_test → already_started');
select is((select t.my_state from public.list_tests() t where t.id = 801), 'in_progress', 'my_state in_progress');

select is((select array_agg(k order by k) from jsonb_object_keys(public.get_attempt(801)) k),
  array['answers', 'deadline', 'finished', 'problems', 'server_now', 'started_at'],
  'get_attempt keys while running');
select is((public.get_attempt(801)->>'finished')::boolean, false, 'attempt not finished');
select is((public.get_attempt(801)->>'deadline')::timestamptz - (public.get_attempt(801)->>'started_at')::timestamptz,
  interval '10 minutes', 'deadline is started_at + duration');
select is((select array_agg((e->>'problem_id')::bigint order by o)
             from jsonb_array_elements(public.get_attempt(801)->'problems') with ordinality x(e, o)),
  array[9102, 9101, 9103]::bigint[], 'problems in position order');
select is((select array_agg(distinct k order by k)
             from jsonb_array_elements(public.get_attempt(801)->'problems') e, jsonb_object_keys(e) k),
  array['answer_type', 'choices', 'image_path', 'position', 'problem_id', 'statement', 'title'],
  'problem items have exactly the listed keys');
select ok(public.get_attempt(801)::text !~ '(numeric_answer|correct_choice_id|solution|Sol )',
  'get_attempt never contains answers or solutions');
select is(public.get_attempt(801)->'problems'->0->'choices',
  '[{"id": 9201, "text": "B one"}, {"id": 9202, "text": "B two"}, {"id": 9203, "text": "B three"}]'::jsonb,
  'choices are {id, text} in sort_order');
select is(public.get_attempt(801)->'answers', '[]'::jsonb, 'no answers yet');

select throws_ok($$select public.check_answer(101, '5')$$, null, 'not_found', 'check_answer on a test problem during the test → not_found');
select throws_ok($$select public.get_problem(101)$$, null, 'not_found', 'get_problem on a test problem during the test → not_found');
select throws_ok($$select public.get_solution(101)$$, null, 'not_found', 'get_solution on a test problem during the test → not_found');

select lives_ok($$select public.save_answer(801, 9101, '4')$$, 'save_answer');
select lives_ok($$select public.save_answer(801, 9101, '5')$$, 'save_answer again for the same problem');
select lives_ok($$select public.save_answer(801, 9102, '9202')$$, 'save_answer for a choice problem');
select throws_ok($$select public.save_answer(801, 9104, '1')$$, null, 'not_found', 'save_answer for a problem not in the test → not_found');
select throws_ok($$select public.save_answer(802, 9101, '1')$$, null, 'not_started', 'save_answer on a test not started → not_started');
select is(public.get_attempt(801)->'answers',
  '[{"problem_id": 9101, "answer": "5"}, {"problem_id": 9102, "answer": "9202"}]'::jsonb,
  'get_attempt returns the saved answers');
select throws_ok($$select public.test_result(801)$$, null, 'not_available_yet', 'test_result while running → not_available_yet');

select pg_temp.act_as_postgres();
select is((select string_agg(a.answer, ',') from public.test_answers a
             join public.test_attempts t on t.id = a.attempt_id
            where t.user_id = '00000000-0000-0000-0000-0000000000b1' and a.problem_id = 9101),
  '5', 'saving twice keeps one row with the later value');
select is((select count(*) from public.test_attempts
            where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1'),
  1::bigint, 'one attempt for the pair');
-- move time: user1 started 90 seconds ago
update public.test_attempts set started_at = now() - interval '90 seconds',
                                deadline = now() - interval '90 seconds' + interval '10 minutes'
 where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1';

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select lives_ok($$select public.submit_test(801)$$, 'submit_test');
select pg_temp.act_as_postgres();
select is((select row(score, duration_seconds, submitted_at = now())::text from public.test_attempts
            where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1'),
  '(2,90,t)', '3 problems, 2 correct, submitted 90 seconds in: score 2, 90 seconds');
select is((select string_agg(a.problem_id || ':' || a.is_correct, ',' order by a.problem_id) from public.test_answers a
             join public.test_attempts t on t.id = a.attempt_id
            where t.user_id = '00000000-0000-0000-0000-0000000000b1'),
  '9101:true,9102:true', 'saved answers are graded');
-- a second submit must not grade again: change a saved answer behind its back
update public.test_answers set answer = '0'
 where problem_id = 9101 and attempt_id = (select id from public.test_attempts
   where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1');
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select lives_ok($$select public.submit_test(801)$$, 'second submit_test is accepted');
select pg_temp.act_as_postgres();
select is((select score from public.test_attempts
            where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1'),
  2, 'second submit_test does not grade again');
update public.test_answers set answer = '5'
 where problem_id = 9101 and attempt_id = (select id from public.test_attempts
   where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b1');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select throws_ok($$select public.save_answer(801, 9103, '7')$$, null, 'time_up', 'save_answer after submit → time_up');
select is((select array_agg(k order by k) from jsonb_object_keys(public.get_attempt(801)) k),
  array['deadline', 'finished', 'server_now', 'started_at'], 'a finished attempt has no problems or answers');
select is((public.get_attempt(801)->>'finished')::boolean, true, 'attempt finished');
select is((select t.my_state from public.list_tests() t where t.id = 801), 'finished', 'my_state finished');

select is((select array_agg(k order by k) from jsonb_object_keys(public.test_result(801)) k),
  array['duration_seconds', 'items', 'revealed', 'score', 'total'], 'test_result keys');
select is((select row(r->>'score', r->>'total', r->>'duration_seconds', r->>'revealed')::text
             from public.test_result(801) r),
  '(2,3,90,false)', 'test_result on a published test: score 2 of 3, 90 s, not revealed');
select is(public.test_result(801)->'items',
  '[{"position": 1, "title": "Beta", "answer_type": "choice", "image_path": "102.png", "my_answer": "B two"},
    {"position": 2, "title": "Alpha", "answer_type": "number", "image_path": null, "my_answer": "5"},
    {"position": 3, "title": "Gamma", "answer_type": "number", "image_path": null, "my_answer": null}]'::jsonb,
  'unrevealed items: position, title, answer_type, image_path, my_answer (choice text) only; no is_correct');

-- ---- user2 (b2): never submits; deadline passes ---------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b2');
select lives_ok($$select public.start_test(801)$$, 'user2 starts');
select lives_ok($$select public.save_answer(801, 9101, '5')$$, 'user2 saves a correct answer');
select lives_ok($$select public.save_answer(801, 9103, repeat('7', 1000))$$, 'user2 saves a 1000-character answer');
select lives_ok($$select public.save_answer(801, 9102, '9104')$$, 'user2 saves a value that is not one of the choices');
select pg_temp.act_as_postgres();
select is((select length(a.answer) from public.test_answers a join public.test_attempts t on t.id = a.attempt_id
            where t.user_id = '00000000-0000-0000-0000-0000000000b2' and a.problem_id = 9103),
  100, 'a long answer is stored truncated to 100 characters');
update public.test_attempts set started_at = now() - interval '700 seconds',
                                deadline = now() - interval '700 seconds' + interval '10 minutes'
 where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b2';

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b2');
select throws_ok($$select public.save_answer(801, 9102, '9202')$$, null, 'time_up', 'save_answer after the deadline → time_up');
select is((select t.my_state from public.list_tests() t where t.id = 801), 'finished', 'my_state finished once the deadline passed');

-- user3 (b3) starts and stays running
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b3');
select lives_ok($$select public.start_test(801)$$, 'user3 starts');

-- leaderboard, asked by user4 who never took the test
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b4');
select is((select string_agg(row(l.rank, l.nickname, l.score, l.duration_seconds, l.is_me)::text, ' ' order by l.rank, l.nickname)
             from public.leaderboard(801) l),
  '(1,user1,2,90,f) (2,user2,1,600,f)',
  'leaderboard finalizes the expired attempt (score 1, full duration) and leaves out the running one');
select pg_temp.act_as_postgres();
select is((select submitted_at = deadline from public.test_attempts
            where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b2'),
  true, 'an expired attempt is finalized at its deadline');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b4');
select is((select string_agg(row(l.rank, l.nickname, l.score, l.duration_seconds)::text, ' ' order by l.rank, l.nickname)
             from public.leaderboard(804) l),
  '(1,lb1,3,100) (2,lb2,3,200) (3,lb3,2,50)', 'leaderboard order: score desc, then duration asc; running attempts left out');
select is((select string_agg(row(l.rank, l.nickname)::text, ' ' order by l.rank, l.nickname)
             from public.leaderboard(805) l),
  '(1,lb5) (1,lb6) (3,lb7)', 'equal score and duration share a rank; the next rank skips');

-- ---- closing the test ----------------------------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.tests where id between 801 and 805), 5::bigint, 'admin reads tests');
select lives_ok($$update public.tests set status = 'closed' where id = 801$$, 'admin closes the test');
select is((select closed_at from public.tests where id = 801), now(), 'closed_at set');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b3');
select lives_ok($$select public.save_answer(801, 9101, '5,0')$$, 'a running attempt keeps saving after the test closes');
select lives_ok($$select public.save_answer(801, 9102, '9201')$$, 'user3 picks a wrong choice');
select is((public.get_attempt(801)->>'finished')::boolean, false, 'a running attempt is still running after closing');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select throws_ok($$update public.problems set is_published = true where id = 9101$$,
  null, 'problem_in_running_attempt', 'a closed test''s problem cannot be published while an attempt still runs');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((public.test_result(801)->>'revealed')::boolean, false, 'closed but another attempt is running: not revealed');
select ok(not exists (select 1 from jsonb_array_elements(public.test_result(801)->'items') e
                       where e ? 'correct_answer' or e ? 'solution' or e ? 'statement' or e ? 'is_correct'),
  'unrevealed items carry no is_correct, correct_answer, solution or statement');
select is((select row(r->>'score', r->>'total', r->>'duration_seconds')::text from public.test_result(801) r),
  '(2,3,90)', 'unrevealed result still has score, total and duration');
select throws_ok($$select public.check_answer(101, '5')$$, null, 'not_found', 'check_answer on a test problem after closing → not_found');
select throws_ok($$select public.get_problem(101)$$, null, 'not_found', 'get_problem on a test problem after closing → not_found');
select throws_ok($$select public.get_solution(101)$$, null, 'not_found', 'get_solution on a test problem after closing → not_found');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b4');
select throws_ok($$select public.start_test(801)$$, null, 'test_not_open', 'start_test on the closed test → test_not_open');
select throws_ok($$select public.test_result(801)$$, null, 'not_available_yet', 'a user who never took the test: not_available_yet');
select is((select t.status || ':' || t.my_state from public.list_tests() t where t.id = 801), 'closed:not_started',
  'list_tests shows the closed test');

-- user3's deadline passes
select pg_temp.act_as_postgres();
update public.test_attempts set started_at = now() - interval '700 seconds',
                                deadline = now() - interval '700 seconds' + interval '10 minutes'
 where test_id = 801 and user_id = '00000000-0000-0000-0000-0000000000b3';

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((public.test_result(801)->>'revealed')::boolean, true, 'closed and no attempt running: revealed');
select is(public.test_result(801)->'items',
  '[{"position": 1, "title": "Beta", "answer_type": "choice", "image_path": "102.png", "my_answer": "B two", "is_correct": true,
     "statement": "Pick $b$.", "correct_answer": "B two", "solution": "Sol beta"},
    {"position": 2, "title": "Alpha", "answer_type": "number", "image_path": null, "my_answer": "5", "is_correct": true,
     "statement": "Find $a$.", "correct_answer": "5", "solution": "Sol alpha"},
    {"position": 3, "title": "Gamma", "answer_type": "number", "image_path": null, "my_answer": null, "is_correct": false,
     "statement": "Find $c$.", "correct_answer": "7.5", "solution": "Sol gamma"}]'::jsonb,
  'revealed items add statement, correct_answer (choice text; 7.50 shown as 7.5) and solution');
select throws_ok($$select public.get_solution(101)$$, null, 'not_found', 'get_solution on a test problem after the test → not_found');
select is((select string_agg(row(l.rank, l.nickname, l.score, l.duration_seconds, l.is_me)::text, ' ' order by l.rank, l.nickname)
             from public.leaderboard(801) l),
  '(1,user1,2,90,t) (2,user2,1,600,f) (2,user3,1,600,f)', 'final leaderboard; is_me marks the caller');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b3');
select is((public.test_result(801)->>'score')::int, 1, 'user3 result after the deadline');
select is((select jsonb_agg(jsonb_build_object('a', e->'my_answer', 'c', e->'correct_answer', 'ok', e->'is_correct')
                            order by (e->>'position')::int)
             from jsonb_array_elements(public.test_result(801)->'items') e),
  '[{"a": "B one", "c": "B two", "ok": false}, {"a": "5,0", "c": "5", "ok": true},
    {"a": null, "c": "7.5", "ok": false}]'::jsonb,
  'wrong choice shows the picked choice text; a number answer shows the typed text');

select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b2');
select is(public.test_result(801)->'items'->0->'my_answer', 'null'::jsonb,
  'a stored value that is not one of the choices shows as null');
select is(public.test_result(801)->'items'->2->>'my_answer', repeat('7', 100),
  'a long number answer shows its stored 100 characters');
select pg_temp.act_as_postgres();
select is((select a.answer from public.test_answers a join public.test_attempts t on t.id = a.attempt_id
            where t.user_id = '00000000-0000-0000-0000-0000000000b3' and a.problem_id = 9102),
  '9201', 'stored answer stays the raw choice id');

-- once every test holding it is closed, a problem can be published
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select lives_ok($$update public.problems set is_published = true where id = 9101$$,
  'a problem whose tests are all closed, with no attempt running, can be published');

-- Deleting a published test is allowed for an admin: its problems, attempts and answers go with it.
select lives_ok($$delete from public.tests where id = 801$$, 'admin deletes a closed test');
select lives_ok($$delete from public.tests where id = 804$$, 'admin deletes a published test with attempts');
select pg_temp.act_as_postgres();
select is((select count(*) from public.test_problems where test_id in (801, 804))
        + (select count(*) from public.test_attempts where test_id in (801, 804))
        + (select count(*) from public.test_answers a where not exists
             (select 1 from public.test_attempts t where t.id = a.attempt_id)),
  0::bigint, 'a deleted test takes its problems, attempts and answers with it');

select * from finish();
rollback;
