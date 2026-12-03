import { Fragment } from 'react'
import katex from 'katex'
import { splitMath } from '../lib/mathText'

function Lines({ value }: { value: string }) {
  const lines = value.split('\n')
  return (
    <>
      {lines.map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line}
        </Fragment>
      ))}
    </>
  )
}

export default function MathText({ text }: { text: string }) {
  return (
    <span className="math-text">
      {splitMath(text).map((seg, i) =>
        seg.kind === 'text' ? (
          <Lines key={i} value={seg.value} />
        ) : (
          <span
            key={i}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(seg.value, { throwOnError: false }),
            }}
          />
        ),
      )}
    </span>
  )
}
