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

select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'admin1', true);
select pg_temp.make_user('00000000-0000-0000-0000-0000000000b1', 'user1');
insert into public.tests (id, title, duration_minutes) overriding system value
values (701, 'One', 5), (702, 'Two', 5), (703, 'Three', 5), (704, 'Four', 5), (705, 'Five', 5);

-- the admin publishes four tests; the fifth is refused
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select lives_ok($$update public.tests set status = 'published' where id in (701, 702, 703, 704)$$,
  'four tests can be published');
select throws_ok($$update public.tests set status = 'published' where id = 705$$,
  null, 'too_many_active_tests', 'a fifth active test is refused');

-- switching one off makes room; switching it back on is then refused
select lives_ok($$update public.tests set is_active = false where id = 701$$, 'a test can be switched off');
select lives_ok($$update public.tests set status = 'published' where id = 705$$, 'room for another test after one is off');
select throws_ok($$update public.tests set is_active = true where id = 701$$,
  null, 'too_many_active_tests', 'switching a fifth test back on is refused');
select lives_ok($$update public.tests set title = 'Two again' where id = 702$$, 'editing an active test is not counted');

-- a guest sees the open tests, without a state
select pg_temp.act_as('anon');
select is((select string_agg(id::text, ',' order by id) from public.active_tests()), '702,703,704,705',
  'guest: active_tests lists the tests that are published and on');
select is((select count(*) from public.active_tests() where my_state is not null), 0::bigint,
  'guest: no state');

-- a user: state, the full list without the test that is off, and no start on it
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000b1');
select is((select string_agg(distinct my_state, ',') from public.active_tests()), 'not_started', 'user: state is given');
select is((select count(*) from public.list_tests() where id = 701), 0::bigint, 'list_tests leaves out a test that is off');
select throws_ok($$select public.start_test(701)$$, null, 'test_not_open', 'a test that is off cannot be started');
select lives_ok($$select public.start_test(702)$$, 'an active test can be started');
select is((select my_state from public.active_tests() where id = 702), 'in_progress', 'user: the started test is in progress');

select * from finish();
rollback;
