-- Ten more topics, for the site-only problems 28-100, 109 and 110.
insert into public.topics (name, sort_order) values
  ('Angles', 16), ('Pythagoras', 17), ('Fractions', 18), ('Percentages', 19), ('Sequences', 20),
  ('Logic', 21), ('Word problems', 22), ('Number puzzles', 23), ('Clocks', 24), ('3D shapes', 25)
on conflict (name) do nothing;
