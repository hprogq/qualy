import * as stylex from '@stylexjs/stylex'
import { EmptyRow } from '@qualy/ui/empty-row'
import { useLocale } from '@qualy/web-i18n'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { exampleName, type DraftExample } from '../draft/content.ts'
import type { Tried } from '../language/use-outcomes.ts'
import { inputFactsOf, outcomeWords } from '../words/report-words.ts'
import { exampleStyles } from './example-grid.ts'
import { ExampleRow } from './ExampleRow.tsx'
import { workbenchStyles as w } from './workbench-styles.ts'
import * as m from '#messages'

const NOT_RUN: Tried = { verdict: 'not-run', outcome: null, fresh: true }

/** a formula's examples and what became of each: a table, and cards on a phone */
export function ExamplesPanel({
  examples,
  parameters,
  tried,
  narrow = false,
  openKey,
  onOpen,
  onLoadIntoTry,
  editing,
  empty = m.examples_empty(),
}: {
  readonly examples: readonly DraftExample[]
  readonly parameters: NormalizedInputSchema
  /** by an example's key */
  readonly tried: ReadonlyMap<string, Tried>
  readonly narrow?: boolean
  /** the example whose sheet is showing */
  readonly openKey: string | null
  readonly onOpen: (key: string) => void
  readonly onLoadIntoTry?: (example: DraftExample) => void
  /** what can be done to a draft's; the examples of anything frozen are a record */
  readonly editing?: {
    readonly onDuplicate: (example: DraftExample) => void
    readonly onRemove: (key: string) => void
  }
  readonly empty?: string
}) {
  const locale = useLocale()
  const rows =
    examples.length === 0 ? (
      <div {...stylex.props(w.emptyFill)}>
        <EmptyRow>{empty}</EmptyRow>
      </div>
    ) : (
      examples.map((example, index) => {
        const one = tried.get(example.key) ?? NOT_RUN
        return (
          <ExampleRow
            key={example.key}
            index={index}
            name={exampleName(example, index)}
            narrow={narrow}
            facts={inputFactsOf(locale, parameters, example.input)}
            expected={example.expected}
            tried={one}
            detail={one.outcome === null ? null : outcomeWords(one.outcome, parameters, locale)}
            open={openKey === example.key}
            onOpen={() => onOpen(example.key)}
            {...(onLoadIntoTry === undefined
              ? {}
              : { onLoadIntoTry: () => onLoadIntoTry(example) })}
            {...(editing === undefined
              ? {}
              : {
                  onDuplicate: () => editing.onDuplicate(example),
                  onRemove: () => editing.onRemove(example.key),
                })}
          />
        )
      })
    )
  if (narrow) return <div {...stylex.props(w.panelScroll)}>{rows}</div>
  return (
    <>
      <div {...stylex.props(exampleStyles.columns, exampleStyles.head)}>
        <span>{m.editor_testName()}</span>
        <span>{m.examples_inputColumn()}</span>
        <span {...stylex.props(exampleStyles.end)}>{m.examples_expectedColumn()}</span>
        <span {...stylex.props(exampleStyles.end)}>{m.report_actualColumn()}</span>
        <span>{m.report_outcome()}</span>
        <span />
      </div>
      <div {...stylex.props(w.panelScroll)}>{rows}</div>
    </>
  )
}
