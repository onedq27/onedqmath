-- Core schema: profiles, levels, topics, problems, choices, secrets, attempts.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text unique not null,
  is_admin boolean not null default false,
  created_at timestamptz default now()
);

create table public.levels (
  id smallint generated always as identity primary key,
  name text unique not null,
  sort_order int not null default 0
);

create table public.topics (
  id smallint generated always as identity primary key,
  name text unique not null,
  sort_order int not null default 0
);

create table public.problems (
  id bigint generated always as identity primary key,
  number int unique not null,
  title text not null,
  statement text not null default '',
  image_path text,
  level_id smallint references public.levels (id),
  topic_id smallint references public.topics (id),
  answer_type text check (answer_type in ('number', 'choice')),
  video_url text,
  is_free boolean default false,
  is_published boolean default false,
  created_at timestamptz default now()
);

create table public.problem_choices (
  id bigint generated always as identity primary key,
  problem_id bigint not null references public.problems (id) on delete cascade,
  text text not null,
  sort_order int default 0
);

create table public.problem_secrets (
  problem_id bigint primary key references public.problems (id) on delete cascade,
  numeric_answer numeric,
  tolerance numeric not null default 0,
  correct_choice_id bigint references public.problem_choices (id),
  solution text
);

create table public.attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  problem_id bigint not null references public.problems (id) on delete cascade,
  answer text,
  is_correct boolean not null,
  created_at timestamptz default now()
);

create index on public.problems (level_id);
create index on public.problems (topic_id);
create index on public.problem_choices (problem_id);
create index on public.problem_secrets (correct_choice_id);
create index on public.attempts (user_id);
create index on public.attempts (problem_id);

insert into public.levels (name, sort_order) values ('Easy', 1), ('Medium', 2), ('Hard', 3);
insert into public.topics (name, sort_order) values ('Geometry', 1), ('Algebra', 2), ('Puzzles', 3);

-- Admin check. security definer so it can read profiles regardless of RLS.
create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select p.is_admin from public.profiles p where p.id = auth.uid()), false);
$$;
revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Internal: the caller's user id, or null for a guest. An anonymous sign-in counts as a guest,
-- so turning anonymous sign-ins on in the dashboard opens nothing. Granted to nobody.
create function public.current_user_id() returns uuid
language sql stable security definer set search_path = ''
as $$
  select case when coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then null
              else auth.uid() end;
$$;
revoke execute on function public.current_user_id() from public, anon, authenticated;

-- RLS
alter table public.profiles enable row level security;
alter table public.levels enable row level security;
alter table public.topics enable row level security;
alter table public.problems enable row level security;
alter table public.problem_choices enable row level security;
alter table public.problem_secrets enable row level security;
alter table public.attempts enable row level security;

create policy levels_read on public.levels for select to anon, authenticated using (true);
create policy topics_read on public.topics for select to anon, authenticated using (true);
create policy profiles_own_read on public.profiles for select to authenticated using (id = auth.uid());
create policy attempts_own_read on public.attempts for select to authenticated using (user_id = auth.uid());

create policy profiles_admin_all on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy levels_admin_all on public.levels for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy topics_admin_all on public.topics for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy problems_admin_all on public.problems for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy problem_choices_admin_all on public.problem_choices for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy problem_secrets_admin_all on public.problem_secrets for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy attempts_admin_all on public.attempts for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Data API grants (explicit; RLS does the row filtering).
-- Objects created by later migrations start with no access for the API roles;
-- each migration grants explicitly what it means to expose.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
revoke all on all tables in schema public from anon, authenticated;
grant select on public.levels, public.topics to anon, authenticated;
grant select, insert, update, delete on
  public.profiles, public.levels, public.topics, public.problems,
  public.problem_choices, public.problem_secrets, public.attempts
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
