import { supabase } from './supabase'

export interface TaxonomyItem {
  id: number
  name: string
  sort_order: number
}

async function read(table: 'levels' | 'topics'): Promise<TaxonomyItem[]> {
  const { data, error } = await supabase.from(table).select('id,name,sort_order').order('sort_order')
  if (error) throw error
  return (data ?? []) as TaxonomyItem[]
}

export const fetchLevels = () => read('levels')
export const fetchTopics = () => read('topics')
