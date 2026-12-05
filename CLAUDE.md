# onedqmath — the website for the onedq channel

Created on 2026-12-03 at the user's request. Talk to the user in Georgian.

## The idea (the user's words, 2026-12-03)

A site with problems and tests based on the problems of the YouTube Shorts channel onedq (https://www.youtube.com/@onedqonedq). A link from YouTube brings the viewer here to fill a test in. "First the project, details later."

## Decisions (2026-12-03)

- Stack: Vite + React + TypeScript static site, hash routes, Vite `base` `/onedqmath/`. Backend: Supabase (project `onedqmath`, ref `dqhmagkproblxculxryy`, eu-central-1). Site copy is English.
- Hosting: GitHub Pages from the public repository `onedq27/onedqmath`, at https://onedq27.github.io/onedqmath/. The Supabase URL and anon key are repository variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`); no other keys exist anywhere.
- Accounts: email + password and Google sign-in; answers and attempts are stored. Admin = `profiles.is_admin`. Owner's setup steps: `docs/setup.md` (Georgian).
- Design: `docs/superpowers/specs/2026-12-03-onedq-site-design.md`. Plan: `docs/superpowers/plans/2026-12-03-onedq-site.md`.

## Several topics per problem (2026-12-05)

The owner asked that a problem carry several categories (the site calls them topics), that Claude choose them, and that the owner keep creating more in the admin page "Levels and topics". A problem's topics are rows of `problem_topics`; `catalog()` and `get_problem()` return `topic_ids`. Migration `0009_problem_topics.sql` holds the fifteen topics and which existing problem has which. Design: `docs/superpowers/specs/2026-12-05-multi-category-design.md`.

Migration 0009 and the site that reads `topic_ids` go live together: the old site reads `topic_id`, which 0009 removes.

## Numbers 28-110 are site-only problems (2026-12-05)

The owner asked for a problem on every number up to 110, each made by its own agent, with picture, topics, level and solution, mostly easy. Asked about the clash with future video numbers, the owner chose "fill 28-110": so from video 028 on, a video's number is NOT its site number. New videos enter the site at 111 and up. Video 028 is site problem 111, 029 is 112, 030 is 113 (2026-12-06), and the next video takes the next free site number: 114-150 are site-only problems too (asked for on 2026-12-06), so that is 151. The agents in `../youtube/.claude/agents/` (`onedq-site-writer`, `onedq-site-illustrator`) take the site number in their brief.

Problems 28-100, 109 and 110 have no video. Their pictures are drawn from scenes in `import/scenes/NNN.py` (git-ignored: a scene computes the answer) with `tools/importer/still_site.py`, which runs in the video project's environment and only reads it. Migration `0010_more_topics.sql` adds the ten topics they use.

## Commands

- `npm run dev`, `npm test`, `npm run build` — site.
- `npm run db:start`, `npm run db:reset`, `npm run db:test` — local Supabase (needs Docker).
- Deploy the site: push to `main` (`.github/workflows/deploy.yml`). Deploy the schema: `npx supabase db push --remote --include-all` (migrations 0001–0004 were written out of order). `keepalive.yml` pings the database daily.

## Rules

- Correct answers, wrong choices and solutions never enter git (the repository is public). `import/` is ignored; the import tools live in `tools/importer/`.
- Non-admin clients reach data only through database functions (`security definer`), never through table `select`.

## The sibling project

`../youtube` makes the videos: each problem is `problems/NNN_slug/` with `scene.py` (the numbers, the checked `ANSWER`, the steps) and `meta.toml` (title, description, tags, difficulty). That is the source for this site's problems. Videos 020 and 021 give no answer on purpose (viewers answer in the comments) — a natural first use for a "check your answer" page. Do not change anything in `../youtube` from here without being asked.

## New videos enter the site through the importer (2026-12-05)

The user asked that every new video be entered into the site when it is made, with its picture, by agents (`onedq-site-illustrator`, `onedq-site-writer`, defined in `../youtube/.claude/agents/`). They feed the existing importer and nothing else:

- the writer adds the problem to `import/curated.json` (git-ignored: it holds the answers) in the shape the entries there already have, with `topics` as a list of existing topic names (the main one first, e.g. `["Algebra", "Unknowns", "Shape equations"]`; the older single `topic` is still read). The loader makes the problem's topics equal to that list on every run;
- the illustrator writes `import/out/figures/NNN.png` with `uv run python still.py NNN --out ... --box=...` in `../youtube` (figure only, no question line: `-4.2,4.2,5.25,-0.9`, or `-4.2,4.2,4.6,0` when the scene's question sits at y = 5.5);
- the owner then runs `bash tools/importer/load-hosted.sh --only=NNN` in their own terminal (it asks for the admin password), or, since 2026-12-06 at the owner's wish, Claude runs it: the script takes the email and password from the git-ignored `.env.admin` when that file exists. Claude runs the script only and never opens, prints or copies `.env.admin`. The owner then publishes the problem in the admin pages. New problems arrive unpublished, unless the run has `--publish` (asked for on 2026-12-06), which publishes every problem of that run after its answer is stored.

`curl` on the `catalog` function with the anon key (`gh variable get VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`) shows what is published and which problems have no picture.

History note (2026-12-05): Claude, not having read this file, once committed a parallel `content/problems/` folder with the answers of 026 and 027. Those commits were local only; with the owner's go-ahead ("ამოიღე") they were dropped before any push by rebuilding the history from a7a725d. Problem content never goes anywhere but `import/`.