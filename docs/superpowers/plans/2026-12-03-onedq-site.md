# onedq Problems Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An English problems site for the onedq YouTube channel with a gated catalog, registration, an admin side, and one-attempt tests with per-test leaderboards.

**Architecture:** A static single-page app on GitHub Pages talks to Supabase from the browser. Non-admins never read problem tables directly: every read and write goes through Postgres functions (RPC) that decide what the caller may see, so answers, solutions, scores and times are computed in the database. Admins use the tables directly under an `is_admin()` row-level-security policy.

**Tech Stack:** Vite, React, TypeScript, react-router (`HashRouter`), `@supabase/supabase-js` (PKCE flow), KaTeX, Vitest + Testing Library; Supabase (Postgres, Auth, Storage) with SQL migrations and pgTAP tests run by `npx supabase`; GitHub Actions; Python (the `../youtube` uv environment) and Node for the one-off import.

**Spec:** `docs/superpowers/specs/2026-12-03-onedq-site-design.md` (Georgian). Read it with this plan.

## Global Constraints

- All site copy is English. Talk to the user in Georgian.
- Never change anything under `../youtube`. Read only.
- The repository is public. Correct answers, wrong choices written for import, and solution texts never enter git. `import/` is gitignored.
- Only the Supabase URL and anon key appear in the repo, the build, or CI. No service-role key anywhere; the import signs in as the admin user.
- Site address: `https://onedq27.github.io/onedqmath/`. Vite `base` is `/onedqmath/`. Routes are hash routes.
- Non-admin clients have no `select` on `problems`, `problem_choices`, `problem_secrets`, `tests`, `test_problems`, `test_attempts`, `test_answers`. They use the functions in Tasks 2 to 4.
- Every function is `security definer` with `set search_path = ''`, has execute revoked from `public`, and is granted only to the roles named for it. New Supabase projects need explicit grants for the Data API: grant them in the migrations.
- Function errors are raised with these exact messages, which the frontend maps to copy: `login_required`, `not_found`, `already_started`, `not_started`, `time_up`, `test_not_open`, `not_available_yet`, `nickname_taken`, `nickname_invalid`.
- Colours: background `#0E1116`, text `#E6EDF3`, accent `#FFB703`. Mobile first (360px wide must work).
- Formulas are written `$...$` and rendered with KaTeX in statements, choices and solutions.
- Commit after each task. End commit messages with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. A user opens the same test in two tabs, or double-clicks Start: exactly one attempt exists and both tabs show the same deadline. (Task 4 test.)
2. A number answer typed as `12,5`, ` 12.5 `, `12.50`, or `abc`: the first three grade like `12.5`, the last is simply wrong, never an error. (Task 3 test.)
3. A user closes the tab mid-test and never returns: after the deadline their saved answers are graded and they appear on the leaderboard with duration equal to the limit. (Task 4 test.)
4. Statement text with a lone `$` (a price, a typo) or broken LaTeX: the page still renders, showing the raw text for the broken part. (Task 6 test.)
5. The browser clock is wrong by minutes: the countdown still ends when the database deadline does, because it is computed from the server time returned with the attempt. (Task 9 test.)

## File Structure

```
supabase/config.toml                     local stack settings (email confirmation off)
supabase/migrations/0001_core.sql        profiles, levels, topics, problems, choices, secrets, attempts, RLS, is_admin()
supabase/migrations/0002_catalog.sql     catalog(), get_problem(), check_answer(), get_solution(), grade()
supabase/migrations/0003_tests.sql       tests tables, triggers, test functions, leaderboard
supabase/migrations/0004_account.sql     set_nickname(), delete_account(), ping(), storage bucket
supabase/tests/*.sql                     pgTAP, one file per migration
src/lib/supabase.ts                      client
src/lib/api.ts                           one typed wrapper per database function
src/lib/types.ts                         shared types
src/lib/format.ts                        formatDuration, secondsLeft
src/lib/mathText.ts                      split text into plain and formula segments
src/components/MathText.tsx              renders segments with KaTeX
src/components/Layout.tsx                header with logo, nav, footer
src/auth/AuthProvider.tsx                session, profile, isAdmin
src/pages/*.tsx                          Catalog, Problem, Login, Nickname, Tests, TestPage, Leaderboard, Account, Privacy
src/pages/admin/*.tsx                    Problems, ProblemEdit, Taxonomy, Tests, TestEdit, TestResults, Users
src/styles.css                           the whole look
public/logo.png, public/favicon.png      copied from ../youtube/assets/brand
tools/import/export_youtube.py           reads ../youtube, writes import/out
tools/import/load.mjs                    loads import/ into Supabase as the admin user
.github/workflows/deploy.yml             build, test, publish to Pages
.github/workflows/keepalive.yml          daily ping
docs/setup.md                            what the user does in Supabase and Google Cloud
```

---

### Task 1: Project skeleton and core schema

**Files:**
- Create: `package.json`, `vite.config.ts`, `tsconfig.json`, `index.html`, `src/main.tsx`, `.gitignore`, `.env.example`, `supabase/config.toml`, `supabase/migrations/0001_core.sql`, `supabase/tests/0001_core.test.sql`

**Interfaces:**
- Produces: tables below; `public.is_admin() returns boolean` (true when the caller's profile has `is_admin`); npm scripts `dev`, `build`, `test` (Vitest), `db:start` (`supabase start`), `db:reset` (`supabase db reset`), `db:test` (`supabase test db`).

Tables (all in `public`, RLS enabled on every one):

| Table | Columns |
|---|---|
| `profiles` | `id uuid pk → auth.users on delete cascade`, `nickname text unique not null`, `is_admin boolean not null default false`, `created_at timestamptz default now()` |
| `levels`, `topics` | `id smallint identity pk`, `name text unique not null`, `sort_order int not null default 0` |
| `problems` | `id bigint identity pk`, `number int unique not null`, `title text not null`, `statement text not null default ''`, `image_path text`, `level_id → levels`, `topic_id → topics`, `answer_type text check in ('number','choice')`, `video_url text`, `is_free boolean default false`, `is_published boolean default false`, `created_at` |
| `problem_choices` | `id bigint identity pk`, `problem_id → problems on delete cascade`, `text text not null`, `sort_order int default 0` |
| `problem_secrets` | `problem_id pk → problems on delete cascade`, `numeric_answer numeric`, `tolerance numeric not null default 0`, `correct_choice_id → problem_choices`, `solution text` |
| `attempts` | `id bigint identity pk`, `user_id → profiles on delete cascade`, `problem_id → problems on delete cascade`, `answer text`, `is_correct boolean not null`, `created_at` |

Policies: `levels` and `topics` are readable by `anon` and `authenticated`. A user reads their own `profiles` row and their own `attempts`. On every table, `authenticated` has full access `using (public.is_admin()) with check (public.is_admin())`. Nothing else. Seed levels Easy, Medium, Hard and topics Geometry, Algebra, Puzzles in the migration.

- [ ] **Step 1:** Scaffold Vite + React + TypeScript with `base: '/onedqmath/'`, add Vitest, add the npm scripts above. `.gitignore` includes `node_modules`, `dist`, `.env*` except `.env.example`, `import/`, `supabase/.temp`, `.idea/`. `.env.example` names `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- [ ] **Step 2:** `npx supabase init`; in `config.toml` set `[auth.email] enable_confirmations = false`. Run `npm run db:start` (Docker must be running). Expected: it prints a local API URL and anon key; put them in `.env.local`.
- [ ] **Step 3:** Write `supabase/tests/0001_core.test.sql` (pgTAP). Helpers used by all DB test files: create users by inserting into `auth.users`, switch caller with `set local role anon|authenticated` plus `set local request.jwt.claims`. Assertions:
  - as `anon`: `select count(*) from problems` raises or returns 0 with rows present; same for `problem_secrets`, `problem_choices`.
  - as a normal user: same three; `insert into problems` fails; `update profiles set is_admin = true` changes 0 rows or fails.
  - as an admin: can insert a problem, a choice, a secret, and read them back.
  - `levels` returns 3 rows for `anon`.
- [ ] **Step 4:** Run `npm run db:test`. Expected: FAIL, relations do not exist.
- [ ] **Step 5:** Write `0001_core.sql`. Run `npm run db:reset && npm run db:test`. Expected: PASS.
- [ ] **Step 6:** `npm run build` succeeds with an empty page. Commit.

### Task 2: Nickname, account deletion, ping, storage

**Files:**
- Create: `supabase/migrations/0004_account.sql`, `supabase/tests/0004_account.test.sql`

**Interfaces:**
- Produces:
  - `set_nickname(p_nickname text) returns void` — `authenticated`. Creates the caller's profile, or renames it. 3 to 20 characters of `[A-Za-z0-9_]`, else `nickname_invalid`; unique ignoring case, else `nickname_taken`.
  - `delete_account() returns void` — `authenticated`. Deletes the caller's `auth.users` row; everything of theirs cascades.
  - `ping() returns int` — `anon`, `authenticated`. Returns 1.
  - Storage bucket `figures`, public read, write only when `is_admin()`. Files are stored under random UUID names.

- [ ] **Step 1:** Write the test: valid nickname creates a profile with `is_admin = false`; `ab` and `bad name!` raise `nickname_invalid`; a second user taking `Alice` after `alice` raises `nickname_taken`; after `delete_account()` the user's profile and attempts are gone; `ping()` returns 1 as `anon`.
- [ ] **Step 2:** Run `npm run db:test`. Expected: FAIL.
- [ ] **Step 3:** Write the migration. Run reset and test. Expected: PASS. Commit.

### Task 3: Catalog functions

**Files:**
- Create: `supabase/migrations/0002_catalog.sql`, `supabase/tests/0002_catalog.test.sql`

**Interfaces:**
- Consumes: Task 1 tables.
- Produces:
  - `grade(p_problem_id bigint, p_answer text) returns boolean` — internal, granted to nobody. Number type: trim, replace `,` with `.`, cast to numeric (not a number → false), true when `abs(value - numeric_answer) <= tolerance`. Choice type: true when `p_answer` equals `correct_choice_id` as text.
  - `catalog() returns table (number int, title text, level_id smallint, topic_id smallint, is_free boolean, has_video boolean, solved boolean)` — `anon`, `authenticated`. Published problems ordered by `number`. `solved` is true when the caller has a correct attempt; false for guests.
  - `get_problem(p_number int) returns jsonb` — `anon`, `authenticated`. Keys: `number, title, statement, image_path, level_id, topic_id, answer_type, video_url, is_free, choices` (array of `{id, text}` in `sort_order`), `attempted`, `solved`. Unpublished or missing → `not_found`. Not free and caller is a guest → `login_required`.
  - `check_answer(p_number int, p_answer text) returns boolean` — same access rules as `get_problem`. Records an `attempts` row when the caller is signed in. No limit on tries.
  - `get_solution(p_number int) returns jsonb` — `authenticated`. Keys: `answer` (the number as text, or the correct choice's text), `solution` (may be null). Guest → `login_required`. Unpublished → `not_found`. No attempt is needed first.

- [ ] **Step 1:** Write the test with fixtures: problem 1 free, published, number answer 12.5 tolerance 0; problem 2 locked, published, choice type with 4 choices; problem 3 unpublished. Assertions:
  - guest `catalog()` has rows 1 and 2, not 3; no column carries statement or answer.
  - guest `get_problem(1)` works; `get_problem(2)` raises `login_required`; `get_problem(3)` raises `not_found` for a guest and for a user alike.
  - guest `check_answer(1, x)` for `'12.5'`, `'12,5'`, `' 12.5 '`, `'12.50'` → true; `'13'`, `'abc'`, `''` → false; no `attempts` row is written.
  - with tolerance 0.01, `'12.505'` → true and `'12.52'` → false.
  - user `check_answer(2, <correct choice id>)` → true and one `attempts` row; a wrong id → false; `'abc'` → false.
  - `get_solution`: guest → `login_required`; a user with no attempt gets the correct choice's text and the solution; problem 3 → `not_found`.
  - `get_problem(2)` output for a user contains no key or value equal to the correct choice marker (assert the jsonb has exactly the keys listed above).
- [ ] **Step 2:** Run `npm run db:test`. Expected: FAIL.
- [ ] **Step 3:** Write the migration. Run reset and test. Expected: PASS. Commit.

### Task 4: Tests, attempts, leaderboard

**Files:**
- Create: `supabase/migrations/0003_tests.sql`, `supabase/tests/0003_tests.test.sql`

**Interfaces:**
- Consumes: `grade()`, Task 1 tables.
- Produces tables (RLS on, admin-only policies as in Task 1):

| Table | Columns |
|---|---|
| `tests` | `id bigint identity pk`, `title text not null`, `description text default ''`, `duration_minutes int check (> 0)`, `status text check in ('draft','published','closed') default 'draft'`, `created_at`, `closed_at timestamptz` |
| `test_problems` | `test_id → tests on delete cascade`, `problem_id → problems`, `position int`, `pk (test_id, problem_id)` |
| `test_attempts` | `id bigint identity pk`, `test_id → tests on delete cascade`, `user_id → profiles on delete cascade`, `started_at`, `deadline`, `submitted_at`, `score int`, `duration_seconds int`, `unique (test_id, user_id)` |
| `test_answers` | `attempt_id → test_attempts on delete cascade`, `problem_id → problems`, `answer text`, `is_correct boolean`, `pk (attempt_id, problem_id)` |

- Produces triggers:
  - `tests.status` may only go `draft → published → closed`; closing sets `closed_at`.
  - `test_problems` rows can be inserted, changed or deleted only while the test is `draft`.
  - Inserting a `test_problems` row for a published problem fails.
  - Setting `problems.is_published = true` fails while the problem is in a test that is not `closed`.
- Produces functions (all `authenticated` only; guests get `login_required`; callers without a profile get `login_required`):
  - `list_tests() returns table (id bigint, title text, description text, duration_minutes int, status text, problem_count int, my_state text)` — published and closed tests. `my_state` is `not_started`, `in_progress` or `finished`.
  - `start_test(p_test_id bigint) returns void` — test must be `published`, else `test_not_open`. Creates the attempt with `deadline = now() + duration`. An attempt already exists → `already_started`.
  - `get_attempt(p_test_id bigint) returns jsonb` — keys: `server_now, started_at, deadline, finished` and, when not finished, `problems` (array of `{problem_id, position, title, statement, image_path, answer_type, choices}`) and `answers` (array of `{problem_id, answer}`). No attempt → `not_started`. Finalizes the caller's attempt first if its deadline has passed.
  - `save_answer(p_test_id bigint, p_problem_id bigint, p_answer text) returns void` — upserts. Past the deadline or already submitted → `time_up`. Problem not in the test → `not_found`.
  - `submit_test(p_test_id bigint) returns void` — finalizes now. Calling it again is a no-op.
  - `test_result(p_test_id bigint) returns jsonb` — participant with a finished attempt only, else `not_available_yet`. Keys: `score, total, duration_seconds, revealed, items` (array of `{position, title, my_answer, is_correct}`); when `revealed`, each item also has `statement, correct_answer, solution`. `revealed` is true when the test is `closed` and no attempt on it is still running.
  - `leaderboard(p_test_id bigint) returns table (rank int, nickname text, score int, duration_seconds int, is_me boolean)` — finalizes every expired attempt of the test first. Finished attempts only, ordered by `score desc, duration_seconds asc`; equal score and duration share a rank.
- Finalizing an attempt: grade every saved answer with `grade()`, `score` = count correct, `submitted_at = least(now(), deadline)`, `duration_seconds = submitted_at - started_at` in whole seconds. Unanswered problems count as wrong.

- [ ] **Step 1:** Write the test. Move time by updating `started_at` and `deadline` directly as the table owner. Assertions:
  - triggers: each of the four rules above, one failing and one passing case.
  - `start_test` on a draft or closed test → `test_not_open`; second call → `already_started`; `select count(*) from test_attempts` for the pair is 1.
  - `get_attempt` before starting → `not_started`; after starting returns the problems in `position` order and never contains `numeric_answer`, `correct_choice_id` or `solution`.
  - `save_answer` twice for one problem keeps one row with the later value; after the deadline → `time_up`; after `submit_test` → `time_up`.
  - 3 problems, 2 answered correctly, submitted 90 seconds in: `score = 2`, `duration_seconds = 90`.
  - never submitted, deadline passed, 1 correct answer saved: `leaderboard()` lists the user with `score = 1` and `duration_seconds = duration_minutes * 60`.
  - leaderboard order: (3, 100s), (3, 200s), (2, 50s) rank 1, 2, 3; two attempts with (3, 100s) both rank 1 and the next is rank 3.
  - `test_result` while running → `not_available_yet`; after submit on a published test → `revealed = false` and no item has `correct_answer` or `solution`; after closing with another user's attempt still running → still `revealed = false`; after that attempt's deadline → `revealed = true` with `correct_answer` present.
  - a user who never took the test: `test_result` → `not_available_yet` even when closed.
  - `check_answer`, `get_problem`, `get_solution` on a test's (unpublished) problem → `not_found`, during and after the test.
  - guest calls to every function → `login_required`.
- [ ] **Step 2:** Run `npm run db:test`. Expected: FAIL.
- [ ] **Step 3:** Write the migration. Run reset and test. Expected: PASS. Commit.

### Task 5: API layer and auth

**Files:**
- Create: `src/lib/supabase.ts`, `src/lib/types.ts`, `src/lib/api.ts`, `src/auth/AuthProvider.tsx`, `src/lib/api.test.ts`

**Interfaces:**
- Consumes: every function from Tasks 2 to 4.
- Produces:
  - `supabase` client created with `auth: { flowType: 'pkce' }`.
  - `api.ts`: one async function per database function with the same name in camelCase (`catalog`, `getProblem`, `checkAnswer`, `getSolution`, `listTests`, `startTest`, `getAttempt`, `saveAnswer`, `submitTest`, `testResult`, `leaderboard`, `setNickname`, `deleteAccount`), returning the types in `types.ts`. Failures throw `ApiError` with `code` equal to one of the Global Constraints messages, or `'unknown'`.
  - `figureUrl(path: string | null): string | null` — public URL in the `figures` bucket.
  - `useAuth(): { loading, session, profile: { nickname, isAdmin } | null, signInWithGoogle(), signInWithPassword(email, password), signUp(email, password), signOut(), refreshProfile() }`. OAuth and email redirects go to `window.location.origin + import.meta.env.BASE_URL`.

- [ ] **Step 1:** Write `api.test.ts` with the Supabase client mocked: `getProblem(2)` rejecting with a Postgres error whose message is `login_required` throws `ApiError` with `code === 'login_required'`; an unrecognised message gives `code === 'unknown'`; `figureUrl(null)` is `null`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Run `npm test`. Expected: PASS. Commit.

### Task 6: Layout, look, formula rendering

**Files:**
- Create: `src/lib/mathText.ts`, `src/lib/mathText.test.ts`, `src/components/MathText.tsx`, `src/components/Layout.tsx`, `src/styles.css`, `src/App.tsx`, `src/pages/Privacy.tsx`, `public/logo.png`, `public/favicon.png`

**Interfaces:**
- Produces:
  - `splitMath(text: string): Array<{ kind: 'text' | 'math'; value: string }>`.
  - `<MathText text={string} />` — renders text segments as text (line breaks kept) and math segments with KaTeX using `throwOnError: false`.
  - `<Layout>` — header with the logo linking to `/`, links Problems, Tests, and either Sign in or the nickname (linking to `/account`), plus Admin for admins; footer with a Privacy link.
  - `App.tsx` routes under `HashRouter`: `/`, `/p/:number`, `/login`, `/tests`, `/t/:id`, `/t/:id/leaderboard`, `/account`, `/privacy`, `/admin/*`. A signed-in user without a profile is sent to the nickname screen from every route except `/privacy`.

- [ ] **Step 1:** Copy `../youtube/assets/brand/onedq_mark.png` to `public/logo.png` and `onedq_avatar.png` to `public/favicon.png`.
- [ ] **Step 2:** Write `mathText.test.ts`:
  - `splitMath('Area is $2\\pi - 4$ units')` → text, math `2\pi - 4`, text.
  - `splitMath('costs $5')` → one text segment `costs $5`.
  - `splitMath('')` → `[]`.
  - `splitMath('$a$$b$')` → two math segments.
  - rendering `<MathText text="$\\frac{1}{$" />` does not throw.
- [ ] **Step 3:** Run `npm test`. Expected: FAIL. Implement. Expected: PASS.
- [ ] **Step 4:** Write `styles.css` with the three colours as CSS variables and the Privacy page: what is stored (email, nickname, answers), that nicknames are public on leaderboards, that the account can be deleted on the Account page. Run `npm run dev` and check the header at 360px and 1280px wide. Commit.

### Task 7: Sign in, nickname, account

**Files:**
- Create: `src/pages/Login.tsx`, `src/pages/Nickname.tsx`, `src/pages/Account.tsx`, `src/pages/Login.test.tsx`

**Interfaces:**
- Consumes: `useAuth`, `api.setNickname`, `api.deleteAccount`.
- Produces: `/login?next=<hash path>` returns the user to `next` after sign-in.

Behaviour: Login has a "Continue with Google" button and an email + password form with a Sign in / Create account switch; password at least 8 characters. There is no password reset; the page says "Forgot your password? Sign in with Google using the same email, or contact us." Nickname screen explains the name is shown on leaderboards and maps `nickname_taken` and `nickname_invalid` to messages. Account shows the nickname (editable), Sign out, and Delete account behind a confirmation that requires typing the nickname.

- [ ] **Step 1:** Write `Login.test.tsx` with `useAuth` mocked: submitting a 5-character password shows a validation message and calls nothing; a rejected sign-in shows the error text; clicking Google calls `signInWithGoogle`.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement. Expected: PASS.
- [ ] **Step 3:** Against the local stack: create an account, pick a nickname, rename it, sign out, sign in, delete the account. Commit.

### Task 8: Catalog and problem page

**Files:**
- Create: `src/pages/Catalog.tsx`, `src/pages/Problem.tsx`, `src/pages/Problem.test.tsx`

**Interfaces:**
- Consumes: `api.catalog`, `api.getProblem`, `api.checkAnswer`, `api.getSolution`, `figureUrl`, `<MathText>`.

Behaviour:
- Catalog: filter by level and topic (both read from `levels` and `topics`), one row per problem with number, title, level, topic, a lock for non-free problems when signed out, a check mark when solved. A locked row links to `/login?next=/p/N`.
- Problem: title, figure, statement, then a number input or the choices as buttons, and Check. After Check: "Correct" or "Not quite, try again". "Watch the video" opens `video_url` in a new tab when set.
- "Show solution": for guests it reads "Sign up to see the solution" and links to login. For users it is enabled from the start. Clicking it loads and shows the answer and the solution; when `solution` is null it shows the answer alone.
- `login_required` from `getProblem` shows a sign-up prompt with the title only; `not_found` shows a not-found page.

- [ ] **Step 1:** Write `Problem.test.tsx` with `api` mocked: the solution button is enabled for a user before any check; a guest sees the sign-up text instead; clicking it calls `getSolution` once and renders `answer`; `getProblem` rejecting with `login_required` renders the sign-up prompt.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement. Expected: PASS.
- [ ] **Step 3:** Seed three problems locally through SQL and walk through guest and user flows in the browser. Commit.

### Task 9: Tests and leaderboard pages

**Files:**
- Create: `src/lib/format.ts`, `src/lib/format.test.ts`, `src/pages/Tests.tsx`, `src/pages/TestPage.tsx`, `src/pages/Leaderboard.tsx`

**Interfaces:**
- Consumes: `api.listTests`, `startTest`, `getAttempt`, `saveAnswer`, `submitTest`, `testResult`, `leaderboard`.
- Produces:
  - `formatDuration(seconds: number): string` — `75` → `1:15`, `3725` → `1:02:05`, `0` → `0:00`.
  - `secondsLeft(deadline: string, serverNow: string, clientNowAtFetch: number, clientNow: number): number` — time to the deadline measured on the server's clock, never below 0.

Behaviour:
- Tests: list with title, description, problem count, time limit and the user's state; guests are sent to login.
- TestPage by state. Not started: rules ("One attempt. The clock starts when you press Start and does not stop.") and Start behind a confirmation. In progress: a countdown, all problems on one page, each answer saved on change with a small "saved" mark, Submit behind a confirmation; at zero the page submits and shows the result. Finished: score, time, per-problem right or wrong, a link to the leaderboard; when `revealed`, the correct answers and solutions; otherwise "Answers and solutions appear when the test closes."
- `already_started` on Start is treated as success (load the attempt). `time_up` on save switches to the result.
- Leaderboard: rank, nickname, score, time; the caller's row highlighted.

- [ ] **Step 1:** Write `format.test.ts`: the three `formatDuration` cases; `secondsLeft` with the client clock 300 seconds ahead of the server and a deadline 60 server-seconds away returns 60, then 50 ten client-seconds later, and 0 once past.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement. Expected: PASS.
- [ ] **Step 3:** Locally create a 1-minute test through SQL with two users: finish one early, let the other run out with the tab closed, check both on the leaderboard. Commit.

### Task 10: Admin

**Files:**
- Create: `src/pages/admin/Problems.tsx`, `ProblemEdit.tsx`, `Taxonomy.tsx`, `Tests.tsx`, `TestEdit.tsx`, `TestResults.tsx`, `Users.tsx`, `src/pages/admin/ProblemEdit.test.tsx`

**Interfaces:**
- Consumes: direct table access through `supabase.from(...)` (allowed by the admin policies), `api.leaderboard`, the `figures` bucket.

Behaviour:
- `/admin/*` renders only when `profile.isAdmin`; otherwise the not-found page.
- Problems: table with number, title, level, topic, type, free, published, and "in test" when used by one; filters for level, topic, published.
- ProblemEdit: every `problems` field; number defaults to the highest plus one; figure upload stored as `<uuid>.<ext>`; for choice type an editable ordered list with one marked correct; for number type the answer and tolerance; solution text with a live `<MathText>` preview of statement and solution. Saving writes `problems`, `problem_choices` and `problem_secrets`. Validation before saving: a number problem has an answer; a choice problem has at least two choices and exactly one correct.
- Taxonomy: add and rename levels and topics.
- Tests / TestEdit: title, description, minutes; pick from unpublished problems and order them (draft only); Publish and Close, each behind a confirmation stating it cannot be undone. Database trigger errors are shown as readable messages.
- TestResults: the leaderboard, plus a grid of participants by problems with each answer marked right or wrong, including attempts still running.
- Users: nickname, joined date, solved count, tests taken. No emails.

- [ ] **Step 1:** Write `ProblemEdit.test.tsx` with the client mocked: saving a choice problem with no correct choice shows the validation message and writes nothing; with one correct choice it writes the three tables.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL. Implement. Expected: PASS.
- [ ] **Step 3:** Locally make a user admin with `update profiles set is_admin = true where nickname = '...'`, then create a problem of each type with a figure, a test, publish it, take it as another user, close it, and read the results grid. Commit.

### Task 11: GitHub repository, Pages, keep-alive, setup guide

**Files:**
- Create: `.github/workflows/deploy.yml`, `.github/workflows/keepalive.yml`, `docs/setup.md`
- Modify: `CLAUDE.md` (replace the "Not decided" section with the decisions and the commands)

**Interfaces:**
- Consumes: repository variables `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`; `ping()`.

- [ ] **Step 1:** `deploy.yml`: on push to `main`, `npm ci`, `npm test`, `npm run build` with the two variables, publish `dist` with the official Pages actions. `keepalive.yml`: daily cron and manual trigger; POST to `$VITE_SUPABASE_URL/rest/v1/rpc/ping` with the anon key and fail unless the body is `1`; then re-enable itself through the GitHub API with `permissions: actions: write`, so the 60-day inactivity rule does not switch it off. Check that rule and the enable endpoint against current GitHub docs before relying on it.
- [ ] **Step 2:** Write `docs/setup.md` in Georgian for the user, step by step with the exact screens:
  1. Create a Supabase account and a project; copy the project URL and anon key.
  2. Authentication settings: turn off "Confirm email"; Site URL and redirect URL `https://onedq27.github.io/onedqmath/`.
  3. Google Cloud: create an OAuth client, the redirect URI Supabase shows, paste the client id and secret into Supabase's Google provider.
  4. After first sign-up on the live site, with email and password (the import signs in with them; Google alone is not enough): the one SQL line that makes their account admin.
- [ ] **Step 3:** Create the public repository `onedq27/onedqmath` with `gh repo create`, push `main`, enable Pages with GitHub Actions as the source. The site shows a configuration notice until the user's Supabase values exist. This step publishes the code: it was requested by the user on 2026-12-03.
- [ ] **Step 4:** When the user supplies the Supabase URL, anon key and database password: `npx supabase link`, `npx supabase db push`, set the two repository variables with `gh variable set`, re-run deploy, run keepalive manually. Expected: the live site loads the empty catalog and the keepalive run is green.
- [ ] **Step 5:** Commit.

### Task 12: Import from `../youtube`

**Files:**
- Create: `tools/import/export_youtube.py`, `tools/import/load.mjs`, `tools/import/test_export.py`
- Not in git: `import/out/problems.json`, `import/out/figures/NNN.png`, `import/curated.json`

**Interfaces:**
- Consumes: `../youtube/problems/NNN_slug/{meta.toml,scene.py}`, `../youtube/out/NNN_slug.mp4`; admin table access.
- Produces:
  - `clean_statement(description: str) -> str` — drops the sentences "Pause and try it before the solution appears." and "Write your answer in the comments!" and joins the rest.
  - `topic_for(tags: list[str]) -> str` — `Geometry` if `geometry` in tags, `Algebra` if `algebra`, else `Puzzles`.
  - `import/out/problems.json`: per problem `number, slug, title, statement, topic, level, answer` (`repr` of `ANSWER`), `answer_is_int`.
  - `import/curated.json`, written by Claude, per number: `answer_type`, and either `numeric_answer` or `choices` (4 texts with `$...$`) and `correct` (index), plus `solution` (null for 20 and 21).

- [ ] **Step 1:** Write `test_export.py`: `clean_statement` on the 001 and 020 descriptions gives text without either sentence; `topic_for` on one tag list of each kind.
- [ ] **Step 2:** Run `uv run --project ../youtube pytest tools/import/test_export.py`. Expected: FAIL. Implement the two functions. Expected: PASS.
- [ ] **Step 3:** Finish `export_youtube.py`: load each `scene.py` as a module with `../youtube` on `sys.path` to read `ANSWER`; take one frame from each mp4 at 1.5 seconds with PyAV (already in that environment; there is no ffmpeg) and crop to the figure. Run it; open every PNG and fix the crop where a figure is cut. Expected: 22 entries and 22 images.
- [ ] **Step 4:** Write `import/curated.json`. Integer answers are `number` type. Problem 001 (`2π − 4`) and the matchstick problems 015 to 017 are `choice` type with three plausible wrong choices each; for 016 and 017 read the scene first, since more than one move may be valid and exactly one choice must be correct. Solutions are 2 to 5 short lines following the `self.step(...)` formulas in each scene.
- [ ] **Step 5:** `load.mjs`: sign in with `ADMIN_EMAIL` and `ADMIN_PASSWORD` from the environment, upload figures, upsert by `number` into `problems`, `problem_choices`, `problem_secrets`, all with `is_published = false`. Run it against the local stack. Expected: 22 unpublished problems visible in `/admin`.
- [ ] **Step 6:** `git status` shows nothing under `import/`. Commit the tools. Run against production once the user's admin account exists, then ask the user to review, add video links, mark the free ones and publish.
