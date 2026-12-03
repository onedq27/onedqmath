// A recording stand-in for the Supabase client, used only by admin tests.
export interface Call {
  table: string
  op: string
  args: unknown[]
}

export const calls: Call[] = []
/** Filter calls (`in`), kept apart so write assertions stay simple. */
export const filters: Call[] = []
/** Per "table.op" result, e.g. results['problems.insert'] = { data: { id: 1 } }. */
export const results: Record<string, { data?: unknown; error?: { message: string; code?: string } | null }> = {}

export function resetFake() {
  calls.length = 0
  filters.length = 0
  for (const k of Object.keys(results)) delete results[k]
}

function builder(table: string) {
  let primary = 'select'
  let range: [number, number] | null = null
  const make = (): unknown =>
    new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then') {
            const r = results[`${table}.${primary}`] ?? {}
            // Like PostgREST: a ranged read of a list returns only that slice.
            const data = range && Array.isArray(r.data) ? r.data.slice(range[0], range[1] + 1) : (r.data ?? null)
            const value = { data, error: r.error ?? null }
            return (resolve: (v: unknown) => unknown) => resolve(value)
          }
          return (...args: unknown[]) => {
            if (prop === 'in') filters.push({ table, op: prop, args })
            if (prop === 'range') range = [args[0] as number, args[1] as number]
            if (['select', 'insert', 'update', 'upsert', 'delete'].includes(prop)) {
              if (prop !== 'select') primary = prop
              calls.push({ table, op: prop, args })
            }
            return make()
          }
        },
      },
    )
  return make()
}

export const fake = {
  from: (table: string) => builder(table),
  storage: { from: () => ({ upload: async () => ({ error: null }), remove: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: 'https://x.test/f.png' } }) }) },
  rpc: async () => ({ data: [], error: null }),
}
