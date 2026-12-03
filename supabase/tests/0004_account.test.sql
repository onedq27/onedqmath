begin;
select plan(27);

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

-- fixtures: an admin and a user with no profile yet (auth row only)
select pg_temp.make_user('00000000-0000-0000-0000-0000000000a1', 'admin1', true);
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'new1@example.test', '{}', '{}', now(), now()),
       ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
        'new2@example.test', '{}', '{}', now(), now());
insert into public.problems (id, number, title, answer_type) overriding system value
  values (9001, 9001, 'Fixture', 'number');

-- anon
select pg_temp.act_as('anon');
select is(public.ping(), 1, 'anon ping returns 1');
select throws_ok($$select public.set_nickname('anon_user')$$, '42501', null, 'anon cannot call set_nickname');
select throws_ok($$select public.delete_account()$$, '42501', null, 'anon cannot call delete_account');

-- user 1: create a profile
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c1');
select is(public.ping(), 1, 'authenticated ping returns 1');
select lives_ok($$select public.set_nickname('alice')$$, 'valid nickname accepted');
select is((select nickname || ':' || is_admin::text from public.profiles), 'alice:false',
  'profile created, not admin');
select lives_ok($$select public.set_nickname('alice_2')$$, 'rename works');
select is((select nickname from public.profiles), 'alice_2', 'profile renamed');
select lives_ok($$select public.set_nickname('alice_2')$$, 'keeping own nickname is not a conflict');
select throws_ok($$select public.set_nickname('ab')$$, null, 'nickname_invalid', 'too short is invalid');
select throws_ok($$select public.set_nickname('bad name!')$$, null, 'nickname_invalid', 'bad characters are invalid');
select throws_ok($$select public.set_nickname(repeat('a', 21))$$, null, 'nickname_invalid', 'too long is invalid');
select lives_ok($$select public.set_nickname('alice')$$, 'back to alice');

-- user 2: case-insensitive uniqueness
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c2');
select throws_ok($$select public.set_nickname('Alice')$$, null, 'nickname_taken', 'Alice taken after alice');

-- an anonymous sign-in cannot create a profile
select pg_temp.act_as_anonymous('00000000-0000-0000-0000-0000000000c2');
select throws_ok($$select public.set_nickname('anon_nick')$$, null, 'login_required', 'anonymous: set_nickname → login_required');

-- delete: user 1 has an attempt, then deletes the account
select pg_temp.act_as_postgres();
insert into public.attempts (user_id, problem_id, answer, is_correct)
values ('00000000-0000-0000-0000-0000000000c1', 9001, '1', false);
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c1');
select public.delete_account();
select pg_temp.act_as_postgres();
select is((select count(*) from auth.users where id = '00000000-0000-0000-0000-0000000000c1'),
  0::bigint, 'delete_account removes the auth user');
select is((select nickname || ':' || (deleted_at is not null)::text || ':' || is_admin::text
             from public.profiles where id = '00000000-0000-0000-0000-0000000000c1'),
  'alice:true:false', 'delete_account keeps the profile, marked deleted');
select is((select count(*) from public.attempts where user_id = '00000000-0000-0000-0000-0000000000c1'),
  1::bigint, 'delete_account keeps the answers');

-- a token issued before the deletion is a guest
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c1');
select throws_ok($$select public.list_tests()$$, null, 'login_required', 'deleted account: list_tests → login_required');
select throws_ok($$select public.set_nickname('alice_back')$$, null, 'login_required', 'deleted account cannot rename itself back');

-- the nickname is free again
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c2');
select lives_ok($$select public.set_nickname('Alice')$$, 'nickname of a deleted account can be taken');

-- a deleted admin is no admin; a deleted account is off the leaderboard but its attempt stays
select pg_temp.act_as_postgres();
select pg_temp.make_user('00000000-0000-0000-0000-0000000000d1', 'gone_admin', true);
insert into public.tests (id, title, duration_minutes) overriding system value values (9101, 'T', 10);
update public.tests set status = 'published' where id = 9101;
insert into public.test_attempts (test_id, user_id, started_at, deadline, submitted_at, score, duration_seconds)
values (9101, '00000000-0000-0000-0000-0000000000d1', now() - interval '1 hour', now() - interval '50 minutes', now() - interval '55 minutes', 1, 300),
       (9101, '00000000-0000-0000-0000-0000000000c2', now() - interval '1 hour', now() - interval '50 minutes', now() - interval '55 minutes', 0, 300);
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000d1');
select public.delete_account();
select is(public.is_admin(), false, 'deleted admin is not an admin');
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c2');
select is((select string_agg(rank || ':' || nickname, ',') from public.leaderboard(9101)), '1:Alice',
  'leaderboard leaves deleted accounts out');
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select is((select count(*) from public.test_attempts where test_id = 9101), 2::bigint, 'admin still sees the deleted account''s attempt');
select is((select count(*) from public.profiles where deleted_at is not null), 2::bigint, 'admin sees deleted profiles');

-- storage: figures bucket
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000c2');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('figures', 'x.png')$$,
  '42501', null, 'non-admin cannot insert into figures');
select pg_temp.act_as('authenticated', '00000000-0000-0000-0000-0000000000a1');
select lives_ok($$insert into storage.objects (bucket_id, name) values ('figures', 'x.png')$$,
  'admin can insert into figures');

select * from finish();
rollback;
