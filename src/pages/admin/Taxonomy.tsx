import { useState } from 'react'
import { addTaxon, renameTaxon, type TaxonomyTable } from '../../lib/adminApi'
import { fetchLevels, fetchTopics } from '../../lib/taxonomy'
import { useLoad } from './useLoad'

function Section({ title, table, fetcher }: { title: string; table: TaxonomyTable; fetcher: typeof fetchLevels }) {
  const list = useLoad(fetcher)
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function run(action: () => Promise<void>) {
    setError(null)
    try {
      await action()
      list.reload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.')
    }
  }

  const add = async () => {
    const name = newName.trim()
    if (!name) return setError('Type a name first.')
    const next = Math.max(0, ...(list.data ?? []).map((i) => i.sort_order)) + 1
    await run(async () => {
      await addTaxon(table, name, next)
      setNewName('')
    })
  }

  const save = async () => {
    if (!editing) return
    if (!editing.name.trim()) return setError('The name cannot be empty.')
    await run(async () => {
      await renameTaxon(table, editing.id, editing.name)
      setEditing(null)
    })
  }

  return (
    <section className="card stack">
      <h2>{title}</h2>
      {list.loading && <p className="muted">Loading...</p>}
      {list.error && <p className="error" role="alert">{list.error}</p>}
      <ul className="admin-list">
        {list.data?.map((item) => (
          <li key={item.id} className="row admin-row">
            {editing?.id === item.id ? (
              <>
                <input
                  className="input"
                  aria-label={`New name for ${item.name}`}
                  value={editing.name}
                  onChange={(e) => setEditing({ id: item.id, name: e.target.value })}
                />
                <button className="btn btn-primary" onClick={save}>Save</button>
                <button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span className="admin-choice-text">{item.name}</span>
                <button className="btn btn-ghost" onClick={() => setEditing({ id: item.id, name: item.name })}>
                  Rename
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <div className="row">
        <input
          className="input"
          aria-label={`Add to ${title.toLowerCase()}`}
          placeholder="New name"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button className="btn btn-primary" onClick={add}>Add</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}

export default function Taxonomy() {
  return (
    <div className="stack">
      <h1>Levels and topics</h1>
      <div className="admin-two">
        <Section title="Levels" table="levels" fetcher={fetchLevels} />
        <Section title="Topics" table="topics" fetcher={fetchTopics} />
      </div>
    </div>
  )
}
