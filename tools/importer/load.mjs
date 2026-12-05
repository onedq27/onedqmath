// Loads import/curated.json and import/out/figures/NNN.png into Supabase as draft problems.
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... ADMIN_EMAIL=... ADMIN_PASSWORD=... node tools/importer/load.mjs [--dry-run] [--force] [--publish] [--only=23,24]
//
// Signs in as the admin (no service-role key). For each problem: problems (by number),
// problem_secrets, then the choices. New problems start unpublished and not free; on a
// re-run is_published, is_free and video_url are left as the owner set them. With --publish
// every problem of the run ends published: it is switched on last, once the answer is stored.
//
// An entry names its topics as "topics": ["Algebra", "Unknowns"] (the older "topic": "Algebra"
// still works, as a list of one). The problem's topics are made equal to that list on every run.
//
// Choice ids are stored as answers (attempts.answer, test_answers.answer), so choices are
// synced by position and keep their ids: texts are updated in place, missing positions are
// inserted at the end, surplus ones deleted from the end, and correct_choice_id is set once
// to the row at the correct position (never cleared in between). Nothing is written for
// choices that did not change. If the answer itself changes (answer type, number, choice
// texts or correct position) for a problem that is published or in a test, that problem is
// skipped with a warning unless --force is given.
//
// A figure is uploaded under a new random name; the problem's old figure file, if any,
// is removed once the problem points at the new one. Running it twice gives the same problems.

import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const CURATED = join(ROOT, 'import', 'curated.json')
const FIGURES = join(ROOT, 'import', 'out', 'figures')
const BUCKET = 'figures'
const DRY_RUN = process.argv.includes('--dry-run')
const FORCE = process.argv.includes('--force')
const PUBLISH = process.argv.includes('--publish')
// --only=23,24,101 loads just these numbers and leaves every other problem untouched.
const ONLY_ARG = process.argv.find((a) => a.startsWith('--only='))
const ONLY = ONLY_ARG ? new Set(ONLY_ARG.slice(7).split(',').map(Number)) : null

function fail(message) {
  console.error(`Error: ${message}`)
  process.exit(1)
}

function check(error, what) {
  if (error) throw new Error(`${what}: ${error.message}`)
}

/** The entry's topic names: "topics" when given, else the older single "topic". */
function topicsOf(e) {
  if (Array.isArray(e.topics)) return e.topics
  return e.topics === undefined && typeof e.topic === 'string' ? [e.topic] : []
}

/** Checks every entry before anything is written, so a typo stops the run up front. */
function validate(curated, levels, topics) {
  const problems = []
  for (const [key, e] of Object.entries(curated)) {
    const number = Number(key)
    const where = `problem ${key}`
    if (!Number.isInteger(number) || number < 1) fail(`${where}: the key must be a problem number`)
    if (!e.title?.trim() || !e.statement?.trim()) fail(`${where}: title and statement are required`)
    if (!levels.has(e.level)) fail(`${where}: unknown level "${e.level}"`)
    const names = topicsOf(e)
    if (!names.length) fail(`${where}: topics must be a non-empty list`)
    for (const name of names) if (!topics.has(name)) fail(`${where}: unknown topic "${name}"`)
    if (e.answer_type === 'number') {
      if (typeof e.numeric_answer !== 'number' || !Number.isFinite(e.numeric_answer)) fail(`${where}: numeric_answer must be a number`)
      if (typeof e.tolerance !== 'number' || e.tolerance < 0) fail(`${where}: tolerance must be a number >= 0`)
    } else if (e.answer_type === 'choice') {
      const texts = e.choices ?? []
      if (texts.length !== 4 || texts.some((t) => typeof t !== 'string' || !t.trim())) fail(`${where}: choices must be 4 texts`)
      if (new Set(texts.map((t) => t.trim())).size !== 4) fail(`${where}: choices must be distinct`)
      if (!Number.isInteger(e.correct) || e.correct < 0 || e.correct >= texts.length) fail(`${where}: correct must be a choice index`)
    } else {
      fail(`${where}: answer_type must be "number" or "choice"`)
    }
    if (e.solution !== null && typeof e.solution !== 'string') fail(`${where}: solution must be text or null`)
    if (typeof e.use_figure !== 'boolean') fail(`${where}: use_figure must be true or false`)
    problems.push({ number, ...e, topics: [...new Set(names)] })
  }
  return problems.sort((a, b) => a.number - b.number)
}

async function main() {
  const env = Object.fromEntries(
    ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'].map((k) => [k, process.env[k]]),
  )
  const missing = Object.keys(env).filter((k) => !env[k])
  if (missing.length) fail(`set ${missing.join(', ')} in the environment`)

  const curated = JSON.parse(await readFile(CURATED, 'utf8'))

  const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const signIn = await supabase.auth.signInWithPassword({ email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD })
  if (signIn.error) fail(`could not sign in as ${env.ADMIN_EMAIL}: ${signIn.error.message}`)
  const profile = await supabase.from('profiles').select('is_admin').eq('id', signIn.data.user.id).maybeSingle()
  check(profile.error, 'reading the profile')
  if (!profile.data?.is_admin) {
    fail(`${env.ADMIN_EMAIL} is not an admin (profiles.is_admin is not true). Nothing was changed.`)
  }

  const [lv, tp] = await Promise.all([
    supabase.from('levels').select('id,name'),
    supabase.from('topics').select('id,name'),
  ])
  check(lv.error, 'reading levels')
  check(tp.error, 'reading topics')
  const levels = new Map(lv.data.map((r) => [r.name, r.id]))
  const topics = new Map(tp.data.map((r) => [r.name, r.id]))

  const problems = validate(curated, levels, topics).filter((p) => !ONLY || ONLY.has(p.number))
  if (ONLY && problems.length !== ONLY.size) fail(`--only names a number that is not in ${CURATED}`)
  const figures = new Map()
  for (const p of problems) {
    if (!p.use_figure) continue
    const file = join(FIGURES, `${String(p.number).padStart(3, '0')}.png`)
    try {
      figures.set(p.number, await readFile(file))
    } catch {
      fail(`problem ${p.number}: figure ${file} is missing`)
    }
  }

  console.log(`${DRY_RUN ? 'Dry run: nothing will be written.\n' : ''}${problems.length} problems from ${CURATED}`)
  const skipped = []
  for (const p of problems) {
    const loaded = await loadOne(supabase, p, figures.get(p.number) ?? null, levels, topics)
    if (!loaded) skipped.push(p.number)
  }

  if (!DRY_RUN) {
    const numbers = problems.map((p) => p.number)
    const { data, error } = await supabase.from('problems').select('number,is_published').in('number', numbers)
    check(error, 'reading back')
    const published = data.filter((r) => r.is_published).map((r) => r.number)
    console.log(`Done: ${data.length} of ${numbers.length} problems are in the database` +
      (published.length ? `; published${PUBLISH ? '' : ' (left as they were)'}: ${published.join(', ')}` : '; all unpublished'))
  }
  if (skipped.length) {
    console.error(`Skipped (answer changed on a published or tested problem; re-run with --force to apply): ${skipped.join(', ')}`)
    process.exitCode = 2
  }
}

/** What is in the database for this problem number now (null if it is new). */
async function readExisting(supabase, number, label) {
  const found = await supabase.from('problems').select('id,image_path,is_published,answer_type').eq('number', number).maybeSingle()
  check(found.error, `${label} lookup`)
  if (!found.data) return null
  const id = found.data.id
  const [choices, secret, tests] = await Promise.all([
    supabase.from('problem_choices').select('id,text,sort_order').eq('problem_id', id).order('sort_order').order('id'),
    supabase.from('problem_secrets').select('numeric_answer,tolerance,correct_choice_id').eq('problem_id', id).maybeSingle(),
    supabase.from('test_problems').select('test_id', { count: 'exact', head: true }).eq('problem_id', id),
  ])
  check(choices.error, `${label} choices`)
  check(secret.error, `${label} secrets`)
  check(tests.error, `${label} tests`)
  return { ...found.data, choices: choices.data, secret: secret.data, inTests: tests.count ?? 0 }
}

/** Does the curated answer differ from the stored one (type, number, choice texts or correct position)? */
function answerChanged(p, existing) {
  const secret = existing.secret ?? {}
  if (existing.answer_type !== p.answer_type) return true
  if (p.answer_type === 'number') {
    return Number(secret.numeric_answer) !== p.numeric_answer || Number(secret.tolerance) !== p.tolerance
  }
  const texts = existing.choices.map((c) => c.text)
  const wanted = p.choices.map((t) => t.trim())
  const correctAt = existing.choices.findIndex((c) => c.id === secret.correct_choice_id)
  return texts.length !== wanted.length || texts.some((t, i) => t !== wanted[i]) || correctAt !== p.correct
}

/** Loads one problem. Returns false when it was skipped by the published/tested guard. */
async function loadOne(supabase, p, figure, levels, topics) {
  const label = `#${String(p.number).padStart(3, '0')}`
  const existing = await readExisting(supabase, p.number, label)
  const oldFigure = existing?.image_path ?? null
  const changed = existing ? answerChanged(p, existing) : true
  const guarded = existing && changed && (existing.is_published || existing.inTests > 0)

  const plan = [
    existing ? `update problem id ${existing.id}` : 'insert problem (unpublished, not free)',
    ...(PUBLISH && !existing?.is_published ? ['then publish'] : []),
    `topics: ${p.topics.join(', ')}`,
    figure ? `upload figure${oldFigure ? ` and remove old ${oldFigure}` : ''}` : oldFigure ? `drop figure ${oldFigure}` : 'no figure',
    p.answer_type === 'number'
      ? `number answer ${p.numeric_answer} (tolerance ${p.tolerance})`
      : `${p.choices.length} choices, correct #${p.correct + 1}`,
    existing ? (changed ? 'answer CHANGED' : 'answer unchanged') : 'new answer',
    p.solution ? 'solution' : 'no solution',
  ]
  console.log(`${label} ${p.title}: ${plan.join('; ')}`)
  if (guarded) {
    const where = [existing.is_published && 'published', existing.inTests > 0 && `in ${existing.inTests} test(s)`].filter(Boolean).join(' and ')
    const what = `${label} the answer differs from the database and the problem is ${where}: stored answers may grade differently.`
    if (!FORCE) {
      console.warn(`WARNING ${what} Skipped; re-run with --force to apply.`)
      return false
    }
    console.warn(`WARNING ${what} Applying it because of --force.`)
  }
  if (DRY_RUN) return true

  let newFigure = null
  if (figure) {
    newFigure = `${randomUUID()}.png`
    const up = await supabase.storage.from(BUCKET).upload(newFigure, figure, { contentType: 'image/png' })
    check(up.error, `${label} figure upload`)
  }

  const fields = {
    number: p.number,
    title: p.title.trim(),
    statement: p.statement,
    image_path: newFigure,
    level_id: levels.get(p.level),
    answer_type: p.answer_type,
  }
  let id = existing?.id ?? null
  try {
    if (id === null) {
      const ins = await supabase
        .from('problems')
        .insert({ ...fields, is_published: false, is_free: false })
        .select('id')
        .single()
      check(ins.error, `${label} insert`)
      id = ins.data.id
    } else {
      const upd = await supabase.from('problems').update(fields).eq('id', id)
      check(upd.error, `${label} update`)
    }
  } catch (err) {
    // the problem still points at its old figure: drop the file nobody uses
    if (newFigure) await supabase.storage.from(BUCKET).remove([newFigure])
    throw err
  }
  if (oldFigure && oldFigure !== newFigure) {
    const rm = await supabase.storage.from(BUCKET).remove([oldFigure])
    if (rm.error) console.warn(`${label} warning: could not remove old figure ${oldFigure}: ${rm.error.message}`)
  }

  await syncTopics(supabase, id, p.topics.map((name) => topics.get(name)), label)

  // correct_choice_id is left out for choice problems: it is set below, never cleared on the way
  const secret = {
    problem_id: id,
    numeric_answer: p.answer_type === 'number' ? p.numeric_answer : null,
    tolerance: p.answer_type === 'number' ? p.tolerance : 0,
    solution: p.solution?.trim() ? p.solution : null,
  }
  if (p.answer_type === 'number') secret.correct_choice_id = null
  const up = await supabase.from('problem_secrets').upsert(secret)
  check(up.error, `${label} secrets`)

  await syncChoices(supabase, id, p, existing, label)

  if (PUBLISH && !existing?.is_published) {
    const pub = await supabase.from('problems').update({ is_published: true }).eq('id', id)
    check(pub.error, `${label} publish`)
  }
  return true
}

/** Makes the problem's topics equal to the curated ones: adds the missing first, then removes the rest. */
async function syncTopics(supabase, id, want, label) {
  const current = await supabase.from('problem_topics').select('topic_id').eq('problem_id', id)
  check(current.error, `${label} topics`)
  const have = current.data.map((r) => r.topic_id)
  const missing = want.filter((t) => !have.includes(t))
  const surplus = have.filter((t) => !want.includes(t))
  if (missing.length) {
    const ins = await supabase.from('problem_topics').insert(missing.map((topic_id) => ({ problem_id: id, topic_id })))
    check(ins.error, `${label} add topics`)
  }
  if (surplus.length) {
    const del = await supabase.from('problem_topics').delete().eq('problem_id', id).in('topic_id', surplus)
    check(del.error, `${label} remove topics`)
  }
}

/** Makes the problem's choices equal to the curated ones by position, keeping the ids of existing rows. */
async function syncChoices(supabase, id, p, existing, label) {
  const have = existing?.choices ?? []
  const want = p.answer_type === 'choice' ? p.choices.map((t) => t.trim()) : []
  const shared = Math.min(have.length, want.length)

  for (let i = 0; i < shared; i++) {
    if (have[i].text === want[i] && have[i].sort_order === i + 1) continue
    const upd = await supabase.from('problem_choices').update({ text: want[i], sort_order: i + 1 }).eq('id', have[i].id)
    check(upd.error, `${label} update choice ${i + 1}`)
  }
  let rows = have.slice(0, shared)
  if (want.length > shared) {
    const extra = want.slice(shared).map((text, k) => ({ problem_id: id, text, sort_order: shared + k + 1 }))
    const ins = await supabase.from('problem_choices').insert(extra).select('id,sort_order').order('sort_order')
    check(ins.error, `${label} insert choices`)
    rows = rows.concat(ins.data)
  }

  if (p.answer_type === 'choice') {
    const correctId = rows[p.correct]?.id
    if (!correctId) throw new Error(`${label}: the correct choice row is missing`)
    if (existing?.secret?.correct_choice_id !== correctId) {
      const upd = await supabase.from('problem_secrets').update({ correct_choice_id: correctId }).eq('problem_id', id)
      check(upd.error, `${label} correct choice`)
    }
  }

  const surplus = have.slice(want.length).map((c) => c.id)
  if (surplus.length) {
    const del = await supabase.from('problem_choices').delete().in('id', surplus)
    check(del.error, `${label} delete surplus choices`)
  }
}

main().catch((err) => fail(err.message))
