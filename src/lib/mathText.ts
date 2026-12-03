export type MathSegment = { kind: 'text' | 'math'; value: string }

// $...$ with no space just inside the dollar signs, so "from $5 to $6" stays text.
const MATH = /\$(?=\S)([^$]+?)(?<=\S)\$/g

export function splitMath(text: string): MathSegment[] {
  const out: MathSegment[] = []
  let last = 0
  for (const m of text.matchAll(MATH)) {
    if (m.index > last) out.push({ kind: 'text', value: text.slice(last, m.index) })
    out.push({ kind: 'math', value: m[1] })
    last = m.index + m[0].length
  }
  if (last < text.length) out.push({ kind: 'text', value: text.slice(last) })
  return out
}
