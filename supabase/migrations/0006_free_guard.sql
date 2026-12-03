-- A problem in a test that is not closed can be neither published nor made free.
-- (Publishing was already refused; this adds "free" to the same guard.)
create or replace function public.problems_publish_guard() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.is_published is true and old.is_published is not true)
     or (new.is_free is true and old.is_free is not true) then
    if exists (select 1 from public.test_problems tp
                 join public.tests t on t.id = tp.test_id
                where tp.problem_id = new.id and t.status <> 'closed') then
      raise exception 'problem_in_open_test';
    end if;
  end if;
  if new.is_published is true and old.is_published is not true then
    if exists (select 1 from public.test_problems tp
                where tp.problem_id = new.id and public.test_has_running_attempt(tp.test_id)) then
      raise exception 'problem_in_running_attempt';
    end if;
  end if;
  return new;
end $$;

drop trigger problems_publish_guard on public.problems;
create trigger problems_publish_guard before update of is_published, is_free on public.problems
  for each row execute function public.problems_publish_guard();
