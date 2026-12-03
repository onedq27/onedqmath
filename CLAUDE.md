# onedqmath — the website for the onedq channel

Created on 2026-12-03 at the user's request. Talk to the user in Georgian.

## The idea (the user's words, 2026-12-03)

A site with problems and tests based on the problems of the YouTube Shorts channel onedq (https://www.youtube.com/@onedqonedq). A link from YouTube brings the viewer here to fill a test in. "First the project, details later."

## Decisions (2026-12-03)

- Stack: Vite + React + TypeScript static site, hash routes, Vite `base` `/onedqmath/`. Backend: Supabase (project `onedqmath`, ref `dqhmagkproblxculxryy`, eu-central-1). Site copy is English.
- Hosting: GitHub Pages from the public repository `onedq27/onedqmath`, at https://onedq27.github.io/onedqmath/. The Supabase URL and anon key are repository variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`); no other keys exist anywhere.
- Accounts: email + password and Google sign-in; answers and attempts are stored. Admin = `profiles.is_admin`. Owner's setup steps: `docs/setup.md` (Georgian).
- Design: `docs/superpowers/specs/2026-12-03-onedq-site-design.md`. Plan: `docs/superpowers/plans/2026-12-03-onedq-site.md`.

## Commands

- `npm run dev`, `npm test`, `npm run build` — site.
- `npm run db:start`, `npm run db:reset`, `npm run db:test` — local Supabase (needs Docker).
- Deploy the site: push to `main` (`.github/workflows/deploy.yml`). Deploy the schema: `npx supabase db push --remote --include-all` (migrations 0001–0004 were written out of order). `keepalive.yml` pings the database daily.

## Rules

- Correct answers, wrong choices and solutions never enter git (the repository is public). `import/` is ignored; the import tools live in `tools/importer/`.
- Non-admin clients reach data only through database functions (`security definer`), never through table `select`.

## The sibling project

`../youtube` makes the videos: each problem is `problems/NNN_slug/` with `scene.py` (the numbers, the checked `ANSWER`, the steps) and `meta.toml` (title, description, tags, difficulty). That is the source for this site's problems. Videos 020 and 021 give no answer on purpose (viewers answer in the comments) — a natural first use for a "check your answer" page. Do not change anything in `../youtube` from here without being asked.
