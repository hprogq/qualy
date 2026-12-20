import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { CircleCheckIcon } from 'lucide-react'

import { contractReasonWords } from '../report-words.ts'
import { ToneDot } from '../WorkbenchLayout.tsx'
import { workbenchStyles as w } from '../workbench-styles.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// What the compiler made of a proposal's source: that it compiles, or what
// stood in its way - a finding leads to its line in the proposed source.

const styles = stylex.create({
  stateLine: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: 10,
    paddingInline: 16,
    fontSize: 13,
  },
  failTitle: { fontWeight: 500, color: tokens.danger },
  failCount: { fontSize: 12, color: tokens.mutedForeground },
  row: {
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  middle: { verticalAlign: 'middle' },
})

interface Refusal {
  readonly _tag?: string
  readonly diagnostics?: readonly {
    readonly line: number
    readonly column: number
    readonly code: string
    readonly message: string
  }[]
  readonly issues?: readonly { readonly path: string; readonly reason: string }[]
}

/** a refusal that carries no findings of its own, in words */
const refusalWords = (tag: string | undefined): string => {
  switch (tag) {
    case 'ASSESSMENT_FORMULA_SOURCE_REFUSED':
      return m.error_sourceRefused()
    case 'ASSESSMENT_FORMULA_BUNDLE_FAILED':
      return m.error_bundleFailed()
    case 'ASSESSMENT_FORMULA_EXECUTION_LIMIT_EXCEEDED':
      return m.error_executionLimit()
    case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
      return m.error_sourceTooLarge()
    case 'ASSESSMENT_FORMULA_CONTRACT_INVALID':
      return m.error_contractInvalid()
    default:
      return m.error_typecheckFailed()
  }
}

/** the parameter a refused contract names, out of the path the validator gives */
const parameterOf = (path: string): string | null =>
  /(?:^|\.)properties\.([^.]+)/.exec(path)?.[1] ?? null

/** how many findings a refused proposal carries, for the tab that leads to them */
export const findingsOf = (review: CandidateReview): number => {
  if (review.trial.state !== 'refused') return 0
  const refusal = (review.trial.cause ?? {}) as Refusal
  return (refusal.diagnostics?.length ?? 0) + (refusal.issues?.length ?? 0)
}

export function ReviewCompile({
  review,
  onReveal,
}: {
  readonly review: CandidateReview
  /** brings a place in the proposed source into view */
  readonly onReveal: (
    place: { readonly line: number; readonly column: number } | { readonly word: string },
  ) => void
}) {
  const trial = review.trial
  if (trial.state === 'running') {
    return (
      <div role="status" {...stylex.props(w.verdictBlock)}>
        <Spinner aria-hidden xstyle={w.verdictSpinner} />
        <span {...stylex.props(w.verdictQuiet)}>{m.review_trying()}</span>
      </div>
    )
  }
  if (trial.state === 'done') {
    return (
      <div {...stylex.props(w.verdictBlock)} data-testid="formula-review-compiled">
        <CircleCheckIcon size={30} aria-hidden {...stylex.props(w.verdictGood)} />
        <span {...stylex.props(w.verdictWords)}>{m.review_compiles()}</span>
      </div>
    )
  }
  if (trial.state === 'unavailable') {
    return (
      <div {...stylex.props(w.verdictBlock)}>
        <span {...stylex.props(w.verdictQuiet)}>{m.error_compileUnavailable()}</span>
        <Button variant="outline" size="xs" onClick={review.retry}>
          {m.review_retry()}
        </Button>
      </div>
    )
  }
  const refusal = (trial.cause ?? {}) as Refusal
  const diagnostics = refusal.diagnostics ?? []
  const issues = refusal.issues ?? []
  return (
    <div {...stylex.props(w.panelScroll)} data-testid="formula-review-refused">
      <p {...stylex.props(styles.stateLine)}>
        <ToneDot tone="bad" />
        <span {...stylex.props(styles.failTitle)}>{m.review_refused()}</span>
        {diagnostics.length + issues.length === 0 ? null : (
          <span {...stylex.props(styles.failCount)}>
            {m.editor_compileFindings({ count: diagnostics.length + issues.length })}
          </span>
        )}
      </p>
      {diagnostics.length + issues.length === 0 ? (
        <p {...stylex.props(w.note)}>{refusalWords(refusal._tag)}</p>
      ) : (
        <table {...stylex.props(w.reportTable)}>
          <tbody>
            {diagnostics.map((row, index) => (
              <tr
                key={`d${index}`}
                title={m.editor_jumpToLine()}
                onClick={() => onReveal({ line: row.line, column: row.column })}
                {...stylex.props(styles.row)}
              >
                <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>
                  {row.line}:{row.column}
                </td>
                <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>{row.code}</td>
                <td {...stylex.props(w.reportCell, styles.middle)}>{row.message}</td>
              </tr>
            ))}
            {issues.map((row, index) => {
              const parameter = parameterOf(row.path)
              return (
                <tr
                  key={`i${index}`}
                  onClick={() => {
                    if (parameter !== null) onReveal({ word: parameter })
                  }}
                  {...stylex.props(parameter !== null && styles.row)}
                >
                  <td {...stylex.props(w.reportCell, w.mono, w.fit, styles.middle)}>
                    {parameter ?? ''}
                  </td>
                  <td {...stylex.props(w.reportCell, styles.middle)} colSpan={2}>
                    {contractReasonWords(row.reason)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
