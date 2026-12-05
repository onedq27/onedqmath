-- A problem has several topics: the join table problem_topics replaces problems.topic_id.
-- Non-admins never read the table; catalog() and get_problem() return topic_ids instead.

create table public.problem_topics (
  problem_id bigint not null references public.problems (id) on delete cascade,
  topic_id smallint not null references public.topics (id),
  primary key (problem_id, topic_id)
);
create index on public.problem_topics (topic_id);

alter table public.problem_topics enable row level security;
create policy problem_topics_admin_all on public.problem_topics for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.problem_topics to authenticated;

insert into public.problem_topics (problem_id, topic_id)
select p.id, p.topic_id from public.problems p where p.topic_id is not null;

-- Internal: a problem's topic ids, ordered as the topics are. Granted to nobody.
create function public.topic_ids_of(p_problem_id bigint) returns smallint[]
language sql stable security definer set search_path = ''
as $$
  select coalesce(array_agg(t.id order by t.sort_order, t.id), '{}'::smallint[])
    from public.problem_topics pt
    join public.topics t on t.id = pt.topic_id
   where pt.problem_id = p_problem_id;
$$;
revoke execute on function public.topic_ids_of(bigint) from public, anon, authenticated;

drop function public.catalog();
create function public.catalog()
returns table (number int, title text, level_id smallint, topic_ids smallint[],
               is_free boolean, has_video boolean, solved boolean, image_path text)
language sql stable security definer set search_path = ''
as $$
  select p.number, p.title, p.level_id, public.topic_ids_of(p.id),
         coalesce(p.is_free, false),
         coalesce(p.video_url, '') <> '',
         exists (select 1 from public.attempts a
                  where a.user_id = public.current_user_id() and a.problem_id = p.id and a.is_correct),
         p.image_path
    from public.problems p
   where p.is_published is true
   order by p.number;
$$;
revoke execute on function public.catalog() from public, anon, authenticated;
grant execute on function public.catalog() to anon, authenticated;

-- One problem for its page: statement and choices, never the answer.
create or replace function public.get_problem(p_number int) returns jsonb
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
      'topic_ids', to_jsonb(public.topic_ids_of(p.id)),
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

alter table public.problems drop column topic_id;

-- The new topics, after Geometry (1), Algebra (2) and Puzzles (3).
insert into public.topics (name, sort_order) values
  ('Areas', 4), ('Circles', 5), ('Triangles', 6), ('Squares & rectangles', 7), ('Perimeter', 8),
  ('Unknowns', 9), ('Systems of equations', 10), ('Exponents', 11), ('Mental math', 12),
  ('Shape equations', 13), ('Matchsticks', 14), ('Counting shapes', 15)
on conflict (name) do nothing;

-- Attach them to the existing problems by number. A number that is not in the database is skipped.
insert into public.problem_topics (problem_id, topic_id)
select p.id, t.id
  from (values
    (1, 'Areas'), (1, 'Circles'),
    (2, 'Areas'), (2, 'Triangles'), (2, 'Squares & rectangles'),
    (3, 'Circles'), (3, 'Squares & rectangles'),
    (4, 'Perimeter'),
    (5, 'Areas'), (5, 'Circles'), (5, 'Squares & rectangles'),
    (6, 'Areas'), (6, 'Circles'), (6, 'Squares & rectangles'),
    (7, 'Circles'), (7, 'Triangles'),
    (8, 'Triangles'),
    (9, 'Areas'), (9, 'Squares & rectangles'),
    (10, 'Areas'), (10, 'Triangles'), (10, 'Squares & rectangles'),
    (11, 'Areas'), (11, 'Triangles'),
    (12, 'Mental math'),
    (13, 'Unknowns'), (13, 'Systems of equations'),
    (14, 'Unknowns'), (14, 'Exponents'),
    (15, 'Matchsticks'), (16, 'Matchsticks'), (17, 'Matchsticks'),
    (18, 'Areas'),
    (19, 'Areas'), (19, 'Circles'),
    (20, 'Counting shapes'), (20, 'Triangles'),
    (21, 'Counting shapes'), (21, 'Squares & rectangles'),
    (22, 'Areas'), (22, 'Squares & rectangles'),
    (23, 'Unknowns'), (23, 'Shape equations'),
    (24, 'Unknowns'), (24, 'Shape equations'),
    (25, 'Counting shapes'), (25, 'Triangles'),
    (26, 'Areas'), (26, 'Squares & rectangles'),
    (27, 'Matchsticks'),
    (101, 'Unknowns'), (101, 'Shape equations'),
    (102, 'Unknowns'), (102, 'Shape equations'),
    (103, 'Unknowns'), (103, 'Shape equations'), (103, 'Systems of equations'),
    (104, 'Unknowns'), (104, 'Shape equations'), (104, 'Systems of equations'),
    (105, 'Unknowns'), (105, 'Shape equations'), (105, 'Systems of equations'),
    (106, 'Unknowns'), (106, 'Shape equations'),
    (107, 'Unknowns'), (107, 'Shape equations'), (107, 'Systems of equations'),
    (108, 'Unknowns'), (108, 'Shape equations')
  ) as v (number, name)
  join public.problems p on p.number = v.number
  join public.topics t on t.name = v.name
on conflict do nothing;
