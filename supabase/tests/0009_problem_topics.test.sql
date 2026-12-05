begin;
select plan(13);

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
select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'admin1', true);
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b1', 'user1', false);
-- topic ids from the first migration: Geometry 1, Algebra 2. Algebra is moved first here,
-- so the order of topic_ids shows sort_order, not id order.
update public.topics set sort_order = 0 where name = 'Algebra';

-- problem 1: free, published, topics Geometry and Algebra; problem 2: free, published, no topics
insert into public.problems (id, number, title, answer_type, is_free, is_published) overriding system value values
  (9001, 1, 'One', 'number', true, true),
  (9002, 2, 'Two', 'number', true, true);
insert into public.problem_topics (problem_id, topic_id) values (9001, 1), (9001, 2);

select is((select count(*) from public.topics), 25::bigint, 'the three old topics and the twenty-two later ones exist');
select is((select array_agg(t.name order by t.sort_order) from public.topics t where t.sort_order between 4 and 15),
  array['Areas', 'Circles', 'Triangles', 'Squares & rectangles', 'Perimeter', 'Unknowns', 'Systems of equations',
        'Exponents', 'Mental math', 'Shape equations', 'Matchsticks', 'Counting shapes'],
  'the new topics are in the agreed order');
select ok(not exists (select 1 from information_schema.columns
                       where table_schema = 'public' and table_name = 'problems' and column_name = 'topic_id'),
  'problems.topic_id is gone');

-- ---- guest ------------------------------------------------------------------
select pg_temp.act_as('anon');
select is((select c.topic_ids from public.catalog() c where c.number = 1), array[2, 1]::smallint[],
  'catalog gives every topic of a problem, ordered by the topics sort_order');
select is((select c.topic_ids from public.catalog() c where c.number = 2), '{}'::smallint[],
  'catalog gives an empty array for a problem without topics');
select is(public.get_problem(1)->'topic_ids', '[2, 1]'::jsonb, 'get_problem gives the same topics in the same order');
select is(public.get_problem(2)->'topic_ids', '[]'::jsonb, 'get_problem gives an empty array for a problem without topics');
select throws_ok('select count(*) from public.problem_topics', '42501', null, 'anon cannot select problem_topics');

-- ---- normal user --------------------------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((select count(*) from public.problem_topics), 0::bigint, 'user sees 0 rows of problem_topics');
select throws_ok('insert into public.problem_topics (problem_id, topic_id) values (9002, 1)', '42501', null,
  'user cannot insert into problem_topics');

-- ---- admin ----------------------------------------------------------------------
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select lives_ok('insert into public.problem_topics (problem_id, topic_id) values (9002, 3)', 'admin attaches a topic');
delete from public.problem_topics where problem_id = 9001 and topic_id = 1;
select is((select array_agg(pt.topic_id order by pt.topic_id) from public.problem_topics pt where pt.problem_id in (9001, 9002)),
  array[2, 3]::smallint[], 'admin detaches a topic and reads the rows');

select pg_temp.act_as_postgres();
delete from public.problems where id = 9001;
select is((select count(*) from public.problem_topics where problem_id = 9001), 0::bigint,
  'deleting a problem removes its topic rows');

select * from finish();
rollback;
