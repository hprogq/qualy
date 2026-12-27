import * as stylex from '@stylexjs/stylex'
import { memo, type ReactNode } from 'react'
import { columnProperty } from '@qualy/ui/use-column-widths'
import { kindOf, type NormalizedInputSchema } from '@qualy/value-schema'
import { exampleName, type DraftExample } from '../draft/content.ts'
import { gridStyles as g } from '../grid/grid-styles.ts'
import { amountOf, type Tried } from '../language/use-outcomes.ts'
import { amountWords } from '../words/amount-words.ts'
import { outcomeWords, reasonWords } from '../words/report-words.ts'
import { EXPECTED, NAME, cellWords, type InputColumn } from './columns.ts'
import { ExampleMark } from './ExampleMark.tsx'
import * as m from '#messages'

export interface GridRow {
  readonly key: string
  /** as it stands, or as it would */
  readonly example: DraftExample
  /** its place among the others, by which one nobody named is called */
  readonly index: number
  readonly tried: Tried | undefined
  /** it is being taken away: nothing is run of it */
  readonly gone?: boolean
  /** what it was, where what differs is shown beside it */
  readonly was?: Pick<DraftExample, 'input' | 'expected'> | null
  /** what is proposed of it, after its name */
  readonly aside?: ReactNode
  readonly acts: ReactNode
  readonly writable: boolean
}

/** a table's own width of a column, or what the column asks for by itself */
export const sizeOf = (table: string, column: string) => {
  const kept = columnProperty(table, column)
  return g.sized(`var(${kept}, auto)`, `var(${kept}, none)`)
}

/** what is wrong with each parameter of an example, in words */
export const cellProblems = (tried: Tried | undefined): ReadonlyMap<string, string> =>
  new Map(
    tried?.outcome?.outcome !== 'invalid'
      ? []
      : tried.outcome.problems.flatMap((problem) =>
          // what is not there yet is no mistake: the mark before the name says so
          problem.at === 'input' && problem.parameter !== undefined && problem.reason !== 'required'
            ? [[problem.parameter, reasonWords(problem)] as const]
            : [],
        ),
  )

export const expectedProblem = (tried: Tried | undefined): string | undefined => {
  const problem =
    tried?.outcome?.outcome === 'invalid'
      ? tried.outcome.problems.find((one) => one.at === 'expected')
      : undefined
  return problem === undefined ? undefined : reasonWords(problem)
}

const isPicked = ({ schema }: InputColumn): boolean =>
  ['choice', 'boolean'].includes(kindOf(schema) ?? '')

const Cells = memo(function Cells({
  table,
  columns,
  example,
  was,
  tried,
  writable,
  gone,
  lit,
  here,
  editor,
  locale,
}: {
  readonly table: string
  readonly columns: readonly InputColumn[]
  readonly example: DraftExample
  readonly was: GridRow['was']
  readonly tried: Tried | undefined
  readonly writable: boolean
  readonly gone: boolean
  readonly lit: string | null
  /** the column that is written in on this line */
  readonly here: string | null
  readonly editor: ReactNode
  readonly locale: string
}) {
  const problems = cellProblems(tried)
  return columns.map((column) => {
    const { key, schema, numeric } = column
    const words = cellWords(schema, example.input[key], locale)
    const before =
      was === undefined || was === null ? words : cellWords(schema, was.input[key], locale)
    const wrong = gone ? undefined : problems.get(key)
    return (
      <td
        key={key}
        data-cell={key}
        data-of={key}
        data-hint={wrong}
        data-wrong={wrong === undefined ? undefined : ''}
        {...stylex.props(
          g.cell,
          sizeOf(table, key),
          numeric && g.numeric,
          writable && (isPicked(column) ? g.picked : g.written),
          gone && g.gone,
          lit === key && g.lit,
          wrong !== undefined && g.wrong,
          here === key && g.here,
        )}
      >
        {before !== words && !gone ? (
          <>
            {before === '' ? null : <s {...stylex.props(g.was)}>{before}</s>}
            <span {...stylex.props(g.moved)}>{words}</span>
          </>
        ) : (
          words
        )}
        {here === key && editor}
      </td>
    )
  })
})

/** one example on its line: what it is called, what it says, what it should come to and does */
export function ExampleRow({
  table,
  parameters,
  columns,
  row,
  lit,
  here,
  editor,
  locale,
}: {
  readonly table: string
  readonly parameters: NormalizedInputSchema
  readonly columns: readonly InputColumn[]
  readonly row: GridRow
  readonly lit: string | null
  /** the column that is written in on this line */
  readonly here: string | null
  /** what it is written in with */
  readonly editor: ReactNode
  readonly locale: string
}) {
  const { key, example, tried, was, writable, gone = false } = row
  const name = exampleName(example, row.index)
  const outcome = tried?.outcome ?? null
  const came = amountOf(outcome)
  const said = outcome === null ? null : outcomeWords(outcome, parameters, locale)
  const verdict = gone ? 'gone' : (tried?.verdict ?? 'not-run')
  const repriced = !gone && was !== undefined && was !== null && was.expected !== example.expected
  const wrong = gone ? undefined : expectedProblem(tried)
  return (
    <tr
      data-row={key}
      data-testid="formula-example"
      data-verdict={verdict}
      data-fresh={tried?.fresh === true || undefined}
      {...stylex.props(g.row)}
    >
      <td
        data-cell={NAME}
        data-of={NAME}
        {...stylex.props(
          g.cell,
          sizeOf(table, NAME),
          g.name,
          writable && g.written,
          gone && g.gone,
          here === NAME && g.hereStuck,
        )}
      >
        <span {...stylex.props(g.named)}>
          <span {...stylex.props(g.before)}>
            <ExampleMark verdict={verdict} detail={gone ? null : said} />
          </span>
          <span
            title={name}
            {...stylex.props(
              g.nameWords,
              g.nameShort,
              example.name.trim() === '' && g.unnamed,
              gone && g.struck,
            )}
          >
            {name}
          </span>
          {row.aside === undefined ? null : <span {...stylex.props(g.aside)}>{row.aside}</span>}
        </span>
        {here === NAME && editor}
      </td>
      <Cells
        table={table}
        columns={columns}
        example={example}
        was={was}
        tried={tried}
        writable={writable}
        gone={gone}
        lit={lit}
        here={here}
        editor={here === null || here === NAME || here === EXPECTED ? null : editor}
        locale={locale}
      />
      <td aria-hidden {...stylex.props(g.cell, g.spare)} />
      <td
        data-cell={EXPECTED}
        data-hint={wrong}
        {...stylex.props(
          g.cell,
          g.numeric,
          g.expected,
          writable && g.written,
          gone && g.gone,
          wrong !== undefined && g.wrong,
          here === EXPECTED && g.hereStuck,
        )}
      >
        {repriced ? (
          <>
            {was.expected === '' ? null : (
              <s {...stylex.props(g.was)}>{amountWords(was.expected)}</s>
            )}
            <span {...stylex.props(g.moved)}>{amountWords(example.expected)}</span>
          </>
        ) : (
          amountWords(example.expected)
        )}
        {here === EXPECTED && editor}
      </td>
      <td
        data-actual=""
        data-hint={came === undefined ? (said ?? undefined) : undefined}
        {...stylex.props(
          g.cell,
          g.numeric,
          g.actual,
          came === undefined ? g.actualWords : g.actualValue,
          verdict === 'failed' && g.bad,
        )}
      >
        {gone
          ? null
          : came !== undefined
            ? amountWords(came)
            : outcome?.outcome === 'refused'
              ? m.examples_refused()
              : outcome?.outcome === 'failed'
                ? m.examples_broke()
                : null}
      </td>
      <td {...stylex.props(g.cell, g.acts, g.keys)}>{row.acts}</td>
    </tr>
  )
}
