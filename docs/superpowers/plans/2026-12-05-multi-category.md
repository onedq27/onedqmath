# Several Categories per Problem Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A problem carries one or more topics instead of exactly one, everywhere: database, catalog, admin pages, importer; twelve new topics exist and the existing problems carry them.

**Architecture:** A join table `problem_topics` replaces the column `problems.topic_id`. The public functions `catalog()` and `get_problem()` return `topic_ids` (array, ordered by the topics' `sort_order`). Admin clients and the importer write the join rows directly (admin RLS), adding before removing so a problem never has zero topics mid-save.

**Tech Stack:** Supabase Postgres (pgTAP tests), Vite + React + TypeScript (Vitest), Node importer (`tools/importer/load.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-05-multi-category-design.md`

## Global Constraints

- Correct answers, wrong choices and solutions never enter git. `import/` stays git-ignored.
- Non-admin clients reach data only through `security definer` functions; `problem_topics` gets no grant for `anon` and no non-admin policy.
- Site copy is English. The word on the site stays "Topic"/"Topics".
- No `git push`. Local commits only.
- New topic names, in this order after the three existing ones: Areas, Circles, Triangles, Squares & rectangles, Perimeter, Unknowns, Systems of equations, Exponents, Mental math, Shape equations, Matchsticks, Counting shapes.

## Review Focus

1. A problem number in the migration's assignment list that is not in the database (local reset has no problems): the migration must succeed and skip it. Pinned in Task 1 (the migration runs on an empty `problems` table in `db:reset`).
2. Saving a problem in the admin editor with one topic removed and one added: the removed row goes, the added row appears, untouched rows keep existing. Pinned in Task 3.
3. A catalog row with `topic_ids` empty (a problem created before topics were attached): the card renders without a topic and without crashing. Pinned in Task 2.
4. A `curated.json` entry with the old `topic` string: still loads, as a one-item list. An entry with an empty `topics` list or an unknown name fails validation before any write. Pinned in Task 4.
5. Re-running the importer on a problem whose topics were edited in admin: the importer makes the topics equal to the entry's list (it is the source of truth for imported problems). Stated in Task 4's log line so the owner sees it.

---

### Task 1: Database

**Files:**
- Create: `supabase/migrations/0009_problem_topics.sql`
- Create: `supabase/tests/0009_problem_topics.test.sql`
- Modify: `supabase/tests/0001_core.test.sql` (topic count 3 → 15), `supabase/tests/0002_catalog.test.sql` (inserts, `catalog()` return type, row check, `get_problem` keys), any other `supabase/tests/*.sql` that inserts `topic_id`

**Interfaces:**
- Produces: table `public.problem_topics(problem_id bigint, topic_id smallint)`; `catalog()` returns `(number int, title text, level_id smallint, topic_ids smallint[], is_free boolean, has_video boolean, solved boolean, image_path text)`; `get_problem(int)` jsonb has `topic_ids` (json array of numbers) and no `topic_id`; `problems.topic_id` no longer exists.

- [ ] **Step 1: Write `0009_problem_topics.test.sql`** (pgTAP, in the style of `0002_catalog.test.sql`) asserting: 15 topics exist; a published problem with topics Algebra (sort 2) and Geometry (sort 1) comes back from `catalog()` with `topic_ids` in sort order (Geometry's id first); `get_problem` returns the same array; a problem with no topics returns `'{}'`; `anon` and a non-admin `authenticated` user cannot `select` from `problem_topics`; an admin can insert and delete rows; deleting a problem removes its rows.
- [ ] **Step 2: Update the existing test files** for the dropped column and new return type.
- [ ] **Step 3: Run `npm run db:reset && npm run db:test`** — expected: the new file fails (table missing).
- [ ] **Step 4: Write the migration**, in this order: create table (primary key `(problem_id, topic_id)`, `problem_id` `on delete cascade`, index on `topic_id`); enable RLS; policy `problem_topics_admin_all` (`for all to authenticated using (public.is_admin()) with check (public.is_admin())`); `grant select, insert, update, delete on public.problem_topics to authenticated`; copy `problems.topic_id` rows; `drop function public.catalog()` and recreate with `topic_ids` = `coalesce((select array_agg(t.id order by t.sort_order, t.id) from public.problem_topics pt join public.topics t on t.id = pt.topic_id where pt.problem_id = p.id), '{}')`, with the same revoke/grant lines as 0008; `create or replace` `get_problem` with `'topic_ids'` built the same way via `to_jsonb`; `alter table public.problems drop column topic_id`; insert the twelve topics with `sort_order` 4..15 (`on conflict (name) do nothing`); attach by number with one `insert ... select p.id, t.id from (values (1,'Areas'), ...) v(number, name) join public.problems p on p.number = v.number join public.topics t on t.name = v.name on conflict do nothing`, using the table in the spec.
- [ ] **Step 5: Run `npm run db:reset && npm run db:test`** — expected: all files pass.
- [ ] **Step 6: Commit** `feat(db): several topics per problem`.

### Task 2: Site types and catalog

**Files:**
- Modify: `src/lib/types.ts` (`CatalogRow.topic_ids: number[]`, `Problem.topic_ids: number[]`; remove `topic_id`)
- Modify: `src/pages/Catalog.tsx`, `src/styles.css`
- Test: `src/pages/Catalog.test.tsx`; fix fixtures in `src/pages/Account.test.tsx`, `src/pages/Problem.test.tsx`

**Interfaces:**
- Consumes: `catalog()` rows with `topic_ids` from Task 1.

- [ ] **Step 1: Tests in `Catalog.test.tsx`:** with topics Algebra (1) and Unknowns (2), a row with `topic_ids: [1, 2]` shows both names on its card; choosing Unknowns in the Topic filter keeps that row and hides a row with `topic_ids: [1]`; a row with `topic_ids: []` renders its title.
- [ ] **Step 2: Run `npx vitest run src/pages/Catalog.test.tsx`** — expected: the new tests fail.
- [ ] **Step 3: Implement:** filter with `r.topic_ids.includes(Number(topic))`; card renders one `.topic-tag` per id in `r.topic_ids` (same dot + name markup as today); `.problem-card-meta` wraps (`flex-wrap: wrap`, small row gap).
- [ ] **Step 4: Run `npm test` and `npx tsc --noEmit`** — the only remaining type errors may be in admin files (Task 3); the three page test files pass.
- [ ] **Step 5: Commit** `feat(catalog): show and filter by every topic of a problem`.

### Task 3: Admin

**Files:**
- Modify: `src/lib/adminApi.ts`, `src/pages/admin/ProblemEdit.tsx`, `src/pages/admin/Problems.tsx`, `src/styles.css`
- Test: `src/lib/adminApi.test.ts`, `src/pages/admin/ProblemEdit.test.tsx`, `src/lib/adminApi.integration.test.ts`; extend `src/pages/admin/fakeSupabase.testutil.ts` only if a test needs it

**Interfaces:**
- Produces: `ProblemForm.topicIds: string[]` (replaces `topicId`); `ProblemRow.topic_ids: number[]` (replaces `topic_id`).

- [ ] **Step 1: Tests:** `validateProblem` returns `'Pick at least one topic.'` for `topicIds: []` and null for `['2']`; `saveProblem` on an existing problem stored with topics 1 and 2 and a form with `['2', '3']` inserts `{problem_id, topic_id: 3}`, deletes topic 1, and does both in that order; `loadProblem` fills `topicIds` from `problem_topics`; in `ProblemEdit.test.tsx` the helper that picked `selectOptions('Topic', '2')` ticks the checkbox named `Algebra`, and a save without any ticked box shows `Pick at least one topic.`; the integration test's form uses `topicIds: ['1']` and asserts the row exists after save.
- [ ] **Step 2: Run `npm test`** — expected: the new tests fail.
- [ ] **Step 3: Implement in `adminApi.ts`:** `listProblems` selects `problem_topics(topic_id)` and maps it to `topic_ids`; `loadProblem` reads `problem_topics` for the id; `saveProblem` stops writing `topic_id` and, right after the problem row is written, calls a new `syncTopics(problemId: number, topicIds: number[]): Promise<void>` (read current, insert missing, then delete surplus with `.eq('problem_id', id).in('topic_id', surplus)`); `validateProblem` uses the new message.
- [ ] **Step 4: Implement the pages:** `ProblemEdit` replaces the Topic `<select>` with `<fieldset className="field topic-checks"><legend>Topics</legend>` holding one labelled checkbox per topic; `Problems` shows the names joined with `, ` (`-` when none) and filters with `includes`.
- [ ] **Step 5: Run `npm test` and `npm run build`** — expected: both pass. With the local database up, `npm run test:integration` passes.
- [ ] **Step 6: Commit** `feat(admin): pick several topics for a problem`.

### Task 4: Importer

**Files:**
- Modify: `tools/importer/load.mjs`, `tools/importer/export_youtube.py` (emit `"topics": [topic_for(tags)]` in place of `"topic"`), `tools/importer/test_export.py`
- Modify (git-ignored, local only): `import/curated.json`

- [ ] **Step 1: In `load.mjs`** add `topicsOf(e)` returning `e.topics` when it is an array, else `[e.topic]`; `validate` fails with `` `${where}: topics must be a non-empty list` `` or `` `${where}: unknown topic "${name}"` ``; `loadOne` drops `topic_id` from `fields`, adds `topics: A, B` to the printed plan line, and after the problem row is written makes `problem_topics` equal to the list (insert missing, then delete surplus).
- [ ] **Step 2: Update `export_youtube.py` and its test**; run `python3 -m pytest tools/importer/test_export.py` — expected: pass.
- [ ] **Step 3: Rewrite `topic` into `topics` in `import/curated.json`** with a one-off script (kept in the scratchpad, not the repo) using the spec's table: existing topic first, then the added ones. Check: every entry has `topics`, no entry has `topic`, every name is one of the 15.
- [ ] **Step 4: With the local database up and a local admin**, run the loader with `--dry-run` against it if the local setup has an admin account; otherwise run `node --check tools/importer/load.mjs` and say in the report that the loader was not exercised end to end.
- [ ] **Step 5: Commit** `feat(importer): a list of topics per problem` (the commit holds no file from `import/`).

### Task 5: Docs and final check

**Files:**
- Modify: `CLAUDE.md` (one line under the importer section: entries take `topics: [...]`; a line under Decisions: several topics per problem, `problem_topics`), `docs/setup.md` if it names the single topic, and the writer agent's instructions are in `../youtube` and are **not** touched (tell the owner instead).

- [ ] **Step 1: Edit the docs.**
- [ ] **Step 2: Run `npm test`, `npm run build`, `npm run db:reset && npm run db:test`** — expected: all pass.
- [ ] **Step 3: `git status` shows nothing from `import/`; `git grep -n "topic_id" -- src tools supabase/tests` shows no stale use** (the old migrations 0001, 0002, 0008 keep theirs).
- [ ] **Step 4: Commit** `docs: several topics per problem`.
