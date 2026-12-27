import type * as stylex from '@stylexjs/stylex'
import { useMemo } from 'react'
import { languageClient, useFormulaLanguage } from '../language/use-language.ts'
import { CodeLines, Line } from './CodeLines.tsx'
import { linesOf } from './lines.ts'
import { useSourceInk } from './use-source-ink.ts'

// Source to be read, not edited: numbered lines and the code itself.
//
// The editor's Monaco is a chunk of its own that a reader deciding whether to
// copy a template should not wait for, and reading needs none of what it
// brings. Every line is there to read from the first paint; its colours arrive
// as a chunk of their own and change nothing but the ink. Where they do not
// arrive, the source stays plain, and nothing on screen says anything about it.

export function SourceView({
  source,
  language,
  ...rest
}: {
  readonly source: string
  /** the id of what it is written in */
  readonly language: string
  readonly xstyle?: stylex.StyleXStyles
  readonly 'data-testid'?: string
  readonly 'aria-label'?: string
}) {
  const ink = useSourceInk(source, languageClient(useFormulaLanguage(language)))
  const lines = useMemo(() => linesOf(source), [source])
  return (
    <CodeLines {...rest} data-state={ink === null ? 'plain' : 'inked'}>
      {lines.map((text, index) => (
        <Line key={index} number={index + 1} text={text} ink={ink?.[index]} />
      ))}
    </CodeLines>
  )
}
