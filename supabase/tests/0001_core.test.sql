begin;
select plan(20);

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
insert into public.problems (id, number, title, answer_type) overriding system value
  values (9001, 9001, 'Fixture', 'choice');
insert into public.problem_choices (id, problem_id, text) overriding system value values (9001, 9001, 'A');
insert into public.problem_secrets (problem_id, correct_choice_id, solution) values (9001, 9001, 'secret');

-- anon
select pg_temp.act_as('anon');
select is((select count(*) from public.levels), 3::bigint, 'anon reads 3 levels');
select is((select count(*) from public.topics), 25::bigint, 'anon reads 25 topics');
select is(public.is_admin(), false, 'anon is not admin');
select throws_ok('select count(*) from public.problems', '42501', null, 'anon cannot select problems');
select throws_ok('select count(*) from public.problem_secrets', '42501', null, 'anon cannot select problem_secrets');
select throws_ok('select count(*) from public.problem_choices', '42501', null, 'anon cannot select problem_choices');

-- normal user
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is(public.is_admin(), false, 'user is not admin');
select is((select count(*) from public.problems), 0::bigint, 'user sees 0 rows of problems');
select is((select count(*) from public.problem_secrets), 0::bigint, 'user sees 0 rows of problem_secrets');
select is((select count(*) from public.problem_choices), 0::bigint, 'user sees 0 rows of problem_choices');
select throws_ok($$insert into public.problems (number, title, answer_type) values (9002, 'x', 'number')$$,
  '42501', null, 'user cannot insert problems');
select is((select count(*) from public.profiles), 1::bigint, 'user sees only own profile');
with u as (update public.profiles set is_admin = true where id = '00000000-0000-0000-0000-0000000000b1' returning 1)
select is((select count(*) from u), 0::bigint, 'user cannot make self admin');

-- admin
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select is(public.is_admin(), true, 'admin is admin');
insert into public.problems (id, number, title, answer_type) overriding system value
  values (9100, 9100, 'Admin problem', 'choice');
insert into public.problem_choices (id, problem_id, text) overriding system value values (9100, 9100, 'B');
insert into public.problem_secrets (problem_id, correct_choice_id, solution) values (9100, 9100, 'sol');
select is((select count(*) from public.problems p
           join public.problem_choices c on c.problem_id = p.id
           join public.problem_secrets s on s.problem_id = p.id where p.id = 9100), 1::bigint,
          'admin inserts and reads problem, choice, secret');

-- current_user_id: the caller, or null for a guest or an anonymous sign-in
select pg_temp.act_as_postgres();
select ok(not has_function_privilege('anon', 'public.current_user_id()', 'execute')
      and not has_function_privilege('authenticated', 'public.current_user_id()', 'execute'),
  'internal current_user_id is executable by neither anon nor authenticated');
select set_config('request.jwt.claims', '{"sub": "00000000-0000-0000-0000-0000000000b1", "role": "authenticated"}', true);
select is(public.current_user_id(), '00000000-0000-0000-0000-0000000000b1'::uuid, 'current_user_id is the signed-in user');
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000b1", "role": "authenticated", "is_anonymous": false}', true);
select is(public.current_user_id(), '00000000-0000-0000-0000-0000000000b1'::uuid, 'is_anonymous false: the user');
select set_config('request.jwt.claims',
  '{"sub": "00000000-0000-0000-0000-0000000000b1", "role": "authenticated", "is_anonymous": true}', true);
select is(public.current_user_id(), null, 'is_anonymous true: null, a guest');
select set_config('request.jwt.claims', '', true);
select is(public.current_user_id(), null, 'no claims: null');

select * from finish();
rollback;
