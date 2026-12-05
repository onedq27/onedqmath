# Several categories per problem — design

Approved by the owner on 2026-12-05 ("yes, you understood it right, start").

## Intent

A problem has exactly one topic today (Geometry, Algebra or Puzzles). The owner wants a problem to carry several categories at once (for example Algebra and Unknowns), wants Claude to choose the categories and attach them to the existing problems, and wants to keep being able to create further categories from the admin pages.

## Goals

- A problem has one or more topics.
- The catalog shows every topic of a problem and its Topic filter finds every problem that has the chosen topic.
- The admin problem editor picks several topics; at least one is required.
- The admin problem list shows all topics and filters the same way as the catalog.
- New topics exist in the database and the 35 existing problems carry them.
- The importer accepts a list of topics per problem.

## Non-goals

- No hierarchy (parent and child topics). No separate "tags" next to topics.
- No deleting of topics from the admin page (it has add and rename today; that stays).
- Levels are untouched.

## Anti-goal

Answers, wrong choices or solutions entering git. The topic assignment by problem number is not secret and may live in a migration.

## Approaches

1. **One list of topics, many per problem (chosen).** A join table `problem_topics`. One concept on the site, in the admin pages and in the importer.
2. A main topic plus a separate list of tags. Two lists for one job, two admin screens, two filters. Rejected.
3. A `topic_ids smallint[]` column on `problems`. Less SQL, but no foreign keys, so a bad id can sit in the array. Rejected.

## Design

### Database (migration `0009_problem_topics.sql`)

- `public.problem_topics (problem_id bigint references problems on delete cascade, topic_id smallint references topics, primary key (problem_id, topic_id))`, index on `topic_id`, RLS on, admin-only policy and grants like the other admin tables (no `select` for non-admins).
- Copy every existing `problems.topic_id` into it, then drop `problems.topic_id`.
- `catalog()` returns `topic_ids smallint[]` (ordered by the topics' `sort_order`) in place of `topic_id`. The problem-page function that returns `topic_id` returns `topic_ids` the same way.
- Insert the new topics (after the three existing ones, in this order): Areas, Circles, Triangles, Squares & rectangles, Perimeter, Unknowns, Systems of equations, Exponents, Mental math, Shape equations, Matchsticks, Counting shapes.
- Attach them by problem number (`on conflict do nothing`; a number that is not in the database is skipped):

| Problems | Topics added to the existing one |
|---|---|
| 1, 19 | Areas, Circles |
| 2, 10 | Areas, Triangles, Squares & rectangles |
| 3 | Circles, Squares & rectangles |
| 4 | Perimeter |
| 5, 6 | Areas, Circles, Squares & rectangles |
| 7 | Circles, Triangles |
| 8 | Triangles |
| 9, 22, 26 | Areas, Squares & rectangles |
| 11 | Areas, Triangles |
| 18 | Areas |
| 12 | Mental math |
| 13 | Unknowns, Systems of equations |
| 14 | Unknowns, Exponents |
| 23, 24, 101, 102, 106, 108 | Unknowns, Shape equations |
| 103, 104, 105, 107 | Unknowns, Shape equations, Systems of equations |
| 15, 16, 17, 27 | Matchsticks |
| 20, 25 | Counting shapes, Triangles |
| 21 | Counting shapes, Squares & rectangles |

### Site

- Types: `topic_id: number` becomes `topic_ids: number[]`.
- Catalog card: one dot-and-name tag per topic, wrapping. Filter: `r.topic_ids.includes(chosen)`.
- Problem page: wherever the topic is shown, show all.

### Admin

- Problem editor: the Topic dropdown becomes a group of checkboxes; "Pick at least one topic." on save. Saving writes the `problem_topics` rows (delete the removed, insert the added).
- Problem list: the Topic column lists all names; the filter matches any.
- "Levels and topics" page: unchanged (add and rename already work).

### Importer

- `curated.json` entries take `topics: ["Algebra", "Unknowns"]`; the old `topic: "Algebra"` is still read as a one-item list. Unknown names fail validation as today.
- `load.mjs` writes `problem_topics` rows for the problem.
- `export_youtube.py` keeps emitting its one guessed topic; the site-writer agent may add more.
- The local `import/curated.json` (git-ignored) gets the `topics` lists from the table above so a later re-import does not undo them.

## Left to the builder

Component and CSS details, test layout, the exact SQL of the functions.

## Deployment (owner's steps)

- Schema: `npx supabase db push --remote --include-all`.
- Site: a push to `main`, which stays blocked until the owner decides about the two local commits that hold the answers of 026 and 027 (see `CLAUDE.md`). The schema must not be pushed before the site, or the live site (which reads `topic_id`) breaks; do both together.
