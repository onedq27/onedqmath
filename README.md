# onedqmath

A website with problems and tests based on the problems of the YouTube Shorts channel [onedq](https://www.youtube.com/@onedqonedq). A link from a video brings the viewer here to solve the problem or fill in a test.

Live site: https://onedq27.github.io/onedqmath/

## Stack

Vite, React and TypeScript (hash routes, KaTeX for formulas), hosted on GitHub Pages. Backend: Supabase (Postgres, Auth, Storage). Non-admin clients reach data only through database functions; correct answers and solutions are never in this repository.

## Run locally

Needs Node 24 and Docker (for the local Supabase stack).

```
cp .env.example .env.local   # then fill in the URL and anon key printed by `npm run db:start`
npm install
npm run db:start
npm run dev
```

The dev server runs at http://localhost:5173/onedqmath/.

## Tests

- `npm test` — frontend tests (Vitest).
- `npm run db:test` — database tests (needs the local stack running).

## Deploy

Pushing to `main` builds and publishes the site (`.github/workflows/deploy.yml`). `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are repository variables. The schema is deployed with `npx supabase db push --remote --include-all`. A daily workflow (`keepalive.yml`) keeps the free database from pausing. Owner setup steps are in `docs/setup.md`.
