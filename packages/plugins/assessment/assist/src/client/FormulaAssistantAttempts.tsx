'use client'
import { useLocale } from '@qualy/web-i18n'
import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { failureWords, type Detail, type Ending, type Round } from './formula-assistant.ts'
import * as m from '#messages'

const styles = stylex.create({
  log: { fontSize: 12.5, lineHeight: 1.55 },
  toggle: { color: tokens.mutedForeground, cursor: 'pointer' },
  failed: { color: tokens.danger },
  list: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    marginBlock: 8,
    marginInlineStart: 6,
    paddingInlineStart: 12,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    listStyleType: 'none',
  },
  entry: { display: 'flex', flexDirection: 'column', gap: 3 },
  explanation: { margin: 0, color: tokens.mutedForeground },
})

// Use the checks the worker actually asked the model to address. Older
// records may have different shapes. Never render the raw repair prompt.
function checks(round: Round) {
  if (round.stage === 'refused') {
    return [
      round.refusal?.tag === 'ASSESSMENT_FORMULA_CONTRACT_INVALID'
        ? m.formula_attemptParameters()
        : m.formula_attemptCompile(),
    ]
  }
  if (round.stage === 'unavailable') return [m.formula_endInfrastructure()]
  return round.problems.flatMap((problem) => {
    if (!problem || typeof problem !== 'object' || !('kind' in problem)) return []
    switch (problem.kind) {
      case 'contract-changed':
        return [m.formula_attemptContract()]
      case 'unchanged':
        return [m.formula_attemptUnchanged()]
      case 'examples-unchanged':
        return [m.formula_attemptSameExamples()]
      case 'cases-invalid':
        return [m.formula_attemptInput()]
      case 'author-cases-failed':
        return [m.formula_attemptExpected()]
      case 'model-cases-disagree':
        return [m.formula_attemptSuggested()]
      default:
        return []
    }
  })
}

function InputChecks({ round }: { readonly round: Round }) {
  const locale = useLocale()
  return round.verdict?.inputChecks?.map(
    ({ parameter, value, valid, accepted, passed, display }, index) => {
      const field = round.contractChanges.find(
        (one) => 'parameter' in one && one.parameter === parameter,
      )
      const title = field && 'titles' in field ? (field.titles[locale] ?? field.title) : null
      const words = display?.[locale] ?? display?.['default']
      const labels = {
        name: words?.name ?? title ?? parameter,
        value: words?.value ?? value,
        expected: (valid ? m.formula_attemptAccept : m.formula_attemptReject)(),
      }
      return (
        <span
          key={index}
          data-testid="assistant-input-check"
          data-passed={passed}
          {...stylex.props(!passed && styles.failed)}
        >
          {accepted === null
            ? m.formula_attemptMissingParameter(labels)
            : m.formula_attemptCheck({
                ...labels,
                actual: (accepted ? m.formula_attemptAccept : m.formula_attemptReject)(),
              })}
        </span>
      )
    },
  )
}

/** One author's message can lead to several model calls. Only complete
 * replies get a version number, so count calls separately from versions. */
export function FormulaAssistantAttempts({
  data,
  ending,
}: {
  readonly data: Detail
  readonly ending: Ending
}) {
  const { run, rounds } = data
  const calls = run.steps.filter((step) => step.code === 'generate').length
  const count = Math.max(calls, rounds.length)
  const last = rounds.at(-1)
  const inputs = last?.verdict?.inputChecks ?? []
  const failures = inputs.filter((check) => !check.passed).length
  if (count < 2 && inputs.length === 0) return null
  const retry = run.steps.findIndex((step) => step.code === 'retry-full')
  const retried =
    retry < 0 ? 0 : run.steps.slice(0, retry).filter((step) => step.code === 'generate').length
  const missing = calls - rounds.length - (retried > 0 ? 1 : 0)
  return (
    <details data-testid="assistant-attempts" open={failures > 0} {...stylex.props(styles.log)}>
      <summary {...stylex.props(styles.toggle, failures > 0 && styles.failed)}>
        {count > 1
          ? m.formula_attempts({ count })
          : m.formula_attemptInputs({ count: inputs.length })}
        {failures > 0 ? m.formula_attemptFailures({ count: failures }) : null}
      </summary>
      <ol {...stylex.props(styles.list)}>
        {rounds.map((round) => (
          <li key={round.id} {...stylex.props(styles.entry)}>
            {count < 2 ? null : (
              <strong>
                {(round === last ? m.formula_attemptShown : m.formula_attemptVersion)({
                  number: round.generation,
                })}
              </strong>
            )}
            {count < 2 ? null : checks(round).map((reason) => <span key={reason}>{reason}</span>)}
            <InputChecks round={round} />
            {round === last || !round.summary ? null : (
              <p {...stylex.props(styles.explanation)}>{round.summary}</p>
            )}
          </li>
        ))}
        {missing > 0 ? (
          <li {...stylex.props(styles.entry)}>
            <strong>{m.formula_attemptMissing({ count: missing })}</strong>
            {ending === 'interrupted' || ending === 'failed' ? failureWords(run.errorCode) : null}
          </li>
        ) : null}
        {retried > 0 ? (
          <li {...stylex.props(styles.explanation)}>
            {m.formula_attemptRetry({ number: retried })}
          </li>
        ) : null}
      </ol>
    </details>
  )
}
