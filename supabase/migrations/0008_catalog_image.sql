-- The catalogue also returns each problem's figure, for the thumbnails on the home page.
-- The figure of a locked problem is shown too: it is a teaser, the statement and answer stay locked.
drop function public.catalog();
create function public.catalog()
returns table (number int, title text, level_id smallint, topic_id smallint,
               is_free boolean, has_video boolean, solved boolean, image_path text)
language sql stable security definer set search_path = ''
as $$
  select p.number, p.title, p.level_id, p.topic_id,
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
