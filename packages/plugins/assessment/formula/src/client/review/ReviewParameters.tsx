import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Spinner } from '@qualy/ui/spinner'
import { ArrowRightIcon } from 'lucide-react'

import { ContractTable } from '../ContractTable.tsx'
import { workbenchStyles as w } from '../workbench-styles.ts'
import { contractChanges, type ContractChanges } from './contract-diff.ts'
import type { CandidateReview } from './use-candidate-review.ts'
import * as m from '#messages'

// What a proposal under review changes in what the formula takes and
// gives: one parameter a line, read off the two contracts the compiler
// extracted - never off what the proposal says about itself. A line leads
// to the place in the proposed source that declares the parameter.

const styles = stylex.create({
  row: {
    cursor: 'pointer',
    backgroundColor: { default: null, ':hover': tokens.surfaceInset },
  },
  name: { display: 'flex', flexDirection: 'column', gap: 2 },
  key: {
    fontFamily: 'ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace',
    fontSize: 11,
    color: tokens.mutedForeground,
  },
  kind: {
    display: 'inline-flex',
    alignItems: 'center',
    height: 18,
    paddingInline: 6,
    borderRadius: 4,
    fontSize: 11,
    whiteSpace: 'nowrap',
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  kindAdded: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  kindRemoved: { backgroundColor: tokens.dangerSurface, color: tokens.danger },
  lines: { display: 'flex', flexDirection: 'column', gap: 3 },
  line: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 6,
    lineHeight: '18px',
  },
  label: { flexShrink: 0, color: tokens.mutedForeground },
  was: { color: tokens.mutedForeground, textDecorationLine: 'line-through' },
  now: { fontWeight: 500, overflowWrap: 'anywhere' },
  arrow: { flexShrink: 0, alignSelf: 'center', color: tokens.mutedForeground },
})

/** what a review's proposal changes in the contract, once both sides are known */
export const changesOf = (review: CandidateReview, locale: string): ContractChanges | null =>
  review.trial.state !== 'done' || review.base === undefined
    ? null
    : contractChanges(review.base, review.trial.contract, locale)

const KIND = {
  added: m.review_parameterAdded,
  removed: m.review_parameterRemoved,
  changed: m.review_parameterChanged,
} as const

export function ReviewParameters({
  review,
  onReveal,
}: {
  readonly review: CandidateReview
  /** brings a parameter's declaration in the proposed source into view */
  readonly onReveal: (key: string) => void
}) {
  const locale = useLocale()
  const trial = review.trial
  if (trial.state === 'running' || (trial.state === 'done' && review.base === undefined)) {
    return (
      <div role="status" {...stylex.props(w.verdictBlock)}>
        <Spinner aria-hidden xstyle={w.verdictSpinner} />
        <span {...stylex.props(w.verdictQuiet)}>{m.review_trying()}</span>
      </div>
    )
  }
  if (trial.state !== 'done') {
    return (
      <div {...stylex.props(w.verdictBlock)}>
        <span {...stylex.props(w.verdictQuiet)}>{m.review_parametersUnknown()}</span>
      </div>
    )
  }
  // nothing to compare with: the parameters the proposal declares, whole
  if (review.base === null || review.base === undefined) {
    return (
      <div {...stylex.props(w.panelScroll)}>
        <p {...stylex.props(w.note)}>{m.review_parametersWhole()}</p>
        <ContractTable
          inputSchema={trial.contract.inputSchema}
          outputSchema={trial.contract.outputSchema}
        />
      </div>
    )
  }
  const changes = contractChanges(review.base, trial.contract, locale)
  if (changes.parameters.length === 0 && !changes.reordered) {
    return (
      <div {...stylex.props(w.verdictBlock)} data-testid="formula-review-parameters-same">
        <span {...stylex.props(w.verdictWords)}>{m.review_parametersSame()}</span>
      </div>
    )
  }
  return (
    <div {...stylex.props(w.panelScroll)}>
      <table {...stylex.props(w.reportTable)} data-testid="formula-review-parameters">
        <thead>
          <tr>
            <th {...stylex.props(w.reportHead)}>{m.parameters_label()}</th>
            <th {...stylex.props(w.reportHead, w.fit)}>{m.review_changeColumn()}</th>
            <th {...stylex.props(w.reportHead)}>{m.review_detailColumn()}</th>
          </tr>
        </thead>
        <tbody>
          {changes.parameters.map((one) => (
            <tr
              key={one.key ?? ''}
              data-parameter={one.key ?? ''}
              data-change={one.kind}
              title={
                one.key === null || one.kind === 'removed' ? undefined : m.editor_findInSource()
              }
              onClick={() => {
                if (one.key !== null && one.kind !== 'removed') onReveal(one.key)
              }}
              {...stylex.props(one.key !== null && one.kind !== 'removed' && styles.row)}
            >
              <td {...stylex.props(w.reportCell)}>
                <span {...stylex.props(styles.name)}>
                  <span>{one.title}</span>
                  {one.key === null || one.key === one.title ? null : (
                    <span {...stylex.props(styles.key)}>{one.key}</span>
                  )}
                </span>
              </td>
              <td {...stylex.props(w.reportCell, w.fit)}>
                <span
                  {...stylex.props(
                    styles.kind,
                    one.kind === 'added' && styles.kindAdded,
                    one.kind === 'removed' && styles.kindRemoved,
                  )}
                >
                  {KIND[one.kind]()}
                </span>
              </td>
              <td {...stylex.props(w.reportCell)}>
                <span {...stylex.props(styles.lines)}>
                  {one.lines.map((line, index) => (
                    <span key={index} {...stylex.props(styles.line)}>
                      <span {...stylex.props(styles.label)}>{line.label}</span>
                      {line.before === null ? null : (
                        <span {...stylex.props(styles.was)}>{line.before}</span>
                      )}
                      {line.before === null || line.after === null ? null : (
                        <ArrowRightIcon size={11} aria-hidden {...stylex.props(styles.arrow)} />
                      )}
                      {line.after === null ? null : (
                        <span {...stylex.props(styles.now)}>{line.after}</span>
                      )}
                    </span>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {changes.reordered ? <p {...stylex.props(w.note)}>{m.review_parametersReordered()}</p> : null}
    </div>
  )
}
