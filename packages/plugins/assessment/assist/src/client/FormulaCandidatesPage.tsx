'use client'
import { assertNever, useLocale } from '@qualy/web-i18n'
import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import {
  PageLink,
  useApi,
  useApiMutation,
  useApiQuery,
  useLoadFailure,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { AsyncSection, Field } from '@qualy/ui/admin'
import { Card, CardEmpty, CardHead, CardHint, Screen } from '@qualy/ui/screen'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { assistApi } from './api.ts'
import { lineDiff } from './line-diff.ts'
import { FormulaProposalEditor, type Settled } from './FormulaProposalEditor.tsx'
import * as m from '#messages'

// A formula reviewed or changed for its author. The author asks, against the
// draft they last saved and the test cases saved with it; each attempt comes
// back with what the compiler said, how every case came out, what the model
// left to review or to recognition, what it assumed, and how its source
// differs from the draft. Nothing becomes the draft until the author adopts
// an attempt, and publishing it stays in the editor.

const styles = stylex.create({
  page: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    gap: { default: 20, [breakpoints.phone]: 16 },
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 16,
  },
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  actions: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  quiet: { margin: 0, fontSize: 13, color: tokens.mutedForeground },
  text: { margin: 0, fontSize: 14, lineHeight: 1.7 },
  subtitle: { margin: 0, fontSize: 13, fontWeight: 600 },
  list: { margin: 0, paddingInlineStart: 18, fontSize: 13, lineHeight: 1.7 },
  run: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    paddingInline: { default: 20, [breakpoints.phone]: 16 },
    paddingBlock: 10,
    borderWidth: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    textAlign: 'start',
    fontSize: 14,
    cursor: 'pointer',
  },
  chosen: { backgroundColor: tokens.surfaceMuted },
  round: {
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    paddingBlock: 14,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  cell: {
    paddingBlock: 4,
    paddingInline: 6,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    textAlign: 'start',
    verticalAlign: 'top',
  },
  bad: { color: tokens.danger },
  code: {
    margin: 0,
    overflowX: 'auto',
    paddingBlock: 8,
    paddingInline: 10,
    borderRadius: 6,
    backgroundColor: tokens.surfaceMuted,
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 12,
    lineHeight: 1.6,
  },
  line: { display: 'block', whiteSpace: 'pre' },
  added: { color: tokens.success },
  removed: { backgroundColor: tokens.dangerSurface, textDecorationLine: 'line-through' },
  item: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    fontSize: 13,
    lineHeight: 1.6,
  },
})

/** as much of a run read back as the polling needs */
type Detail = { readonly run: { readonly status: string } }

type CaseResult = {
  readonly passed?: boolean | undefined
  readonly expected?: string | undefined
  readonly actual?: string | undefined
  readonly problems?: unknown
  readonly refusal?: string | undefined
  readonly defect?: string | undefined
}

type Verdict = {
  readonly compiled: boolean
  readonly contractKept: boolean
  readonly regressionPassed: boolean
  readonly confirmedPassed: number
  readonly confirmedCount: number
  readonly feedback?: unknown
  readonly results: readonly CaseResult[]
}

type Round = {
  readonly id: string
  readonly generation: number
  readonly source: string
  readonly verdict: Verdict | null
  readonly evaluationError: string | null
  readonly excluded: readonly {
    readonly rule: string
    readonly handledBy: 'recognition' | 'aggregation' | 'evidence' | 'other'
    readonly reason: string
  }[]
  readonly pending: readonly {
    readonly kind: 'assumption' | 'ambiguity'
    readonly about: string
    readonly detail: string
  }[]
  readonly suggestedCases: readonly {
    readonly name: string
    readonly values: readonly { readonly parameter: string; readonly value: string }[]
    readonly expected: string
  }[]
  readonly omittedSuggestions: readonly { readonly name: string; readonly reason: string }[]
  readonly adoptable: boolean
  readonly adoption: { readonly draftRevision: number } | null
}

type Confirmed = {
  readonly name: string
  readonly input: Readonly<Record<string, unknown>>
  readonly expected: string
}

const STATUS = {
  queued: m.status_queued,
  running: m.status_running,
  succeeded: m.status_succeeded,
  failed: m.status_failed,
  cancelled: m.status_cancelled,
} as const

const UNAVAILABLE = {
  'tenant-disabled': m.unavailable_off,
  'needs-confirmation': m.unavailable_confirm,
  unconfigured: m.unavailable_unconfigured,
} as const

const HANDLED = {
  recognition: m.formula_handledRecognition,
  aggregation: m.formula_handledAggregation,
  evidence: m.formula_handledEvidence,
  other: m.formula_handledOther,
} as const

const MODE = {
  review: m.formula_modeReview,
  revise: m.formula_modeRevise,
  propose: m.formula_modePropose,
  generate: m.formula_modeGenerate,
} as const

const PROBLEM = {
  'duplicate-name': m.formula_problemDuplicateName,
  'choice-options': m.formula_problemChoiceOptions,
  'duplicate-option': m.formula_problemDuplicateOption,
  bounds: m.formula_problemBounds,
  scale: m.formula_problemScale,
} as const

const INPUT_INVALID = {
  'instruction-missing': m.formula_errorInstruction,
  'too-long': m.formula_errorTooLong,
  archived: m.formula_errorArchived,
  'too-many-cases': m.formula_errorTooManyCases,
  'no-contract': m.formula_errorNoContract,
  'contract-unwritable': m.formula_errorUnwritable,
  'rule-missing': m.formula_errorRuleMissing,
  'case-invalid': m.formula_errorCaseInvalid,
} as const

/** what the start of a run can answer instead, as a reader is told it */
const startFailure = (
  error:
    | { readonly _tag: 'ASSIST_UNAVAILABLE' }
    | { readonly _tag: 'ASSIST_FORMULA_INPUT_INVALID'; readonly reason: keyof typeof INPUT_INVALID }
    | {
        readonly _tag: 'ASSIST_FORMULA_CONTRACT_INVALID'
        readonly problems: readonly {
          readonly parameter: string
          readonly reason: keyof typeof PROBLEM | 'refused'
        }[]
      }
    | { readonly _tag: 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND' }
    | { readonly _tag: 'ASSESSMENT_FORMULA_AUTHORING_BUSY' }
    | { readonly _tag: 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE' },
): string => {
  switch (error._tag) {
    case 'ASSIST_UNAVAILABLE':
      return m.failure_switch()
    case 'ASSIST_FORMULA_INPUT_INVALID':
      return INPUT_INVALID[error.reason]()
    case 'ASSIST_FORMULA_CONTRACT_INVALID':
      return m.formula_errorContract({
        problems: error.problems
          .map((problem) =>
            problem.reason === 'refused'
              ? m.formula_problemRefused()
              : PROBLEM[problem.reason]({ parameter: problem.parameter }),
          )
          .join('；'),
      })
    case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
      return m.formula_errorGone()
    case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
    case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
      return m.formula_errorBusy()
    default:
      return assertNever(error)
  }
}

const END = {
  'end-passed': m.formula_endPassed,
  'end-budget': m.formula_endBudget,
  'end-nothing-to-say': m.formula_endNothing,
  'end-no-progress': m.formula_endNoProgress,
  'end-infrastructure': m.formula_endInfrastructure,
  'end-proposed': m.formula_proposalHint,
} as const

/** why a run ended without attempts, or stopped asking, in words a reader can act on */
const failureOf = (code: string | null): string => {
  switch (code) {
    case 'tenant-disabled':
    case 'superseded':
    case 'needs-confirmation':
    case 'discarded':
      return m.failure_switch()
    case 'busy':
    case 'rate-limited':
      return m.failure_busy()
    case 'call-budget':
    case 'run-budget':
    case 'tenant-budget':
      return m.failure_budget()
    case 'output-invalid':
      return m.formula_failureNoAnswer()
    case 'access-lost':
      return m.failure_access()
    case 'input-rejected':
      return m.failure_input()
    default:
      return m.failure_other()
  }
}

/** what a round came to, in one line */
const verdictWords = (round: Round): string => {
  const verdict = round.verdict
  if (verdict === null) return m.formula_roundUnavailable()
  if (!verdict.compiled) return m.formula_roundNotCompiled()
  if (!verdict.contractKept) return m.formula_roundContractChanged()
  if (verdict.confirmedCount === 0) return m.formula_roundNoCases()
  return verdict.regressionPassed
    ? m.formula_roundPassed()
    : m.formula_roundFailed({ passed: verdict.confirmedPassed, count: verdict.confirmedCount })
}

/** the compiler's rows, when the round was refused */
function Refusal({ feedback }: { feedback: unknown }) {
  const refused = feedback as
    | {
        readonly kind?: string
        readonly refusal?: {
          readonly tag: string
          readonly diagnostics?: readonly {
            line: number
            column: number
            code: string
            message: string
          }[]
          readonly reason?: string
        }
      }
    | undefined
  if (refused?.kind !== 'refused' || refused.refusal === undefined) return null
  const { refusal } = refused
  return (
    <div>
      <p {...stylex.props(styles.subtitle)}>{m.formula_diagnostics()}</p>
      {refusal.diagnostics !== undefined ? (
        <ul {...stylex.props(styles.list)}>
          {refusal.diagnostics.map((row, index) => (
            <li key={index}>{m.formula_diagnosticLine(row)}</li>
          ))}
        </ul>
      ) : (
        <p {...stylex.props(styles.text)}>
          {refusal.reason === undefined
            ? m.formula_refusedOther()
            : m.formula_refusedSource({ reason: refusal.reason })}
        </p>
      )}
    </div>
  )
}

const outcomeOf = (result: CaseResult | undefined) =>
  result === undefined
    ? { words: m.formula_caseOmitted(), bad: false }
    : result.actual !== undefined
      ? {
          words: result.actual,
          bad: result.passed === false,
        }
      : { words: result.refusal ?? result.defect ?? m.formula_caseProblem(), bad: true }

const passWords = (result: CaseResult | undefined) =>
  result?.passed === true
    ? m.formula_casePassed()
    : result?.passed === false
      ? m.formula_caseFailed()
      : m.formula_caseUnchecked()

function Cases({ round, confirmed }: { round: Round; confirmed: readonly Confirmed[] }) {
  const verdict = round.verdict
  if (verdict === null || !verdict.compiled) return null
  // the suggestions that ran follow the confirmed cases' results, in order
  const left = [...round.omittedSuggestions.map((one) => one.name)]
  let next = verdict.confirmedCount
  const suggested = round.suggestedCases.map((one) => {
    const at = left.indexOf(one.name)
    if (at >= 0) {
      left.splice(at, 1)
      return { one, result: undefined }
    }
    return { one, result: verdict.results[next++] }
  })
  const rows = [
    ...confirmed.map((one, index) => ({
      key: `c${index}`,
      group: m.formula_caseConfirmed(),
      name: one.name,
      expected: one.expected,
      result: verdict.results[index],
    })),
    ...suggested.map(({ one, result }, index) => ({
      key: `s${index}`,
      group: m.formula_caseSuggested(),
      name: one.name,
      expected: one.expected,
      result,
    })),
  ]
  if (rows.length === 0) return null
  return (
    <div>
      <p {...stylex.props(styles.subtitle)}>{m.formula_cases()}</p>
      <table {...stylex.props(styles.table)} data-testid="formula-round-cases">
        <thead>
          <tr>
            <th {...stylex.props(styles.cell)}>{m.formula_caseName()}</th>
            <th {...stylex.props(styles.cell)}>{m.formula_caseExpected()}</th>
            <th {...stylex.props(styles.cell)}>{m.formula_caseActual()}</th>
            <th {...stylex.props(styles.cell)} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const outcome = outcomeOf(row.result)
            return (
              <tr key={row.key} data-passed={row.result?.passed === true ? 'yes' : 'no'}>
                <td {...stylex.props(styles.cell)}>
                  {row.name}
                  <span {...stylex.props(styles.quiet)}> · {row.group}</span>
                </td>
                <td {...stylex.props(styles.cell)}>{row.expected}</td>
                <td {...stylex.props(styles.cell, outcome.bad && styles.bad)}>{outcome.words}</td>
                <td {...stylex.props(styles.cell, row.result?.passed === false && styles.bad)}>
                  {passWords(row.result)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function SourceDiff({ before, after }: { before: string; after: string }) {
  const lines = lineDiff(before, after)
  if (lines !== null && lines.every((line) => line.kind === 'same')) {
    return <p {...stylex.props(styles.quiet)}>{m.formula_diffUnchanged()}</p>
  }
  return (
    <div>
      <p {...stylex.props(styles.subtitle)}>{m.formula_diff()}</p>
      {lines === null ? <p {...stylex.props(styles.quiet)}>{m.formula_diffTooLong()}</p> : null}
      <pre {...stylex.props(styles.code)} data-testid="formula-round-diff">
        {(lines ?? after.split('\n').map((text) => ({ kind: 'same' as const, text }))).map(
          (line, index) => (
            <span
              key={index}
              data-kind={line.kind}
              {...stylex.props(
                styles.line,
                line.kind === 'added' && styles.added,
                line.kind === 'removed' && styles.removed,
              )}
            >
              {line.kind === 'added' ? '+ ' : line.kind === 'removed' ? '- ' : '  '}
              {line.text}
            </span>
          ),
        )}
      </pre>
    </div>
  )
}

function RoundCard({
  functionId,
  round,
  baseSource,
  confirmed,
  onRevise,
  onChanged,
}: {
  functionId: string
  round: Round
  baseSource: string
  confirmed: readonly Confirmed[]
  onRevise: (instruction: string) => void
  onChanged: () => void
}) {
  const api = useApi(assistApi)
  // one key per attempt to adopt, kept across retries so a lost answer is
  // asked for again rather than saved twice
  const key = useRef<string | null>(null)
  const adopt = useApiMutation({
    mutationFn: () => {
      key.current ??= crypto.randomUUID()
      return api.assist.adoptFormulaRound({
        params: { roundId: round.id },
        payload: { idempotencyKey: key.current },
      })
    },
    onSuccess: () => {
      key.current = null
      toast.success(m.formula_adoptDone())
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSIST_FORMULA_DRAFT_MOVED':
          key.current = null
          toast.error(m.formula_errorDraftMoved())
          return
        case 'ASSIST_FORMULA_ROUND_NOT_ADOPTABLE':
          key.current = null
          toast.error(m.formula_errorNotAdoptable())
          return
        case 'ASSIST_FORMULA_ROUND_NOT_FOUND':
          toast.error(m.formula_errorGone())
          return
        case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
          toast.error(m.formula_errorBusy())
          return
        case 'ASSESSMENT_FORMULA_SOURCE_TOO_LARGE':
        case 'ASSESSMENT_FORMULA_TESTS_TOO_LARGE':
          key.current = null
          toast.error(m.formula_errorTooLarge())
          return
        case 'ASSESSMENT_FORMULA_DETAILS_CONFLICT':
          key.current = null
          toast.error(m.formula_errorDraftMoved())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: onChanged,
  })

  return (
    <div {...stylex.props(styles.round)} data-testid="formula-round">
      <div {...stylex.props(styles.row)}>
        <p {...stylex.props(styles.subtitle)}>{m.formula_round({ number: round.generation })}</p>
        <Badge variant={round.verdict?.regressionPassed === true ? 'default' : 'outline'}>
          {verdictWords(round)}
        </Badge>
      </div>
      {round.verdict === null ? null : <Refusal feedback={round.verdict.feedback} />}
      <Cases round={round} confirmed={confirmed} />
      {round.pending.length === 0 ? null : (
        <div data-testid="formula-round-pending">
          <p {...stylex.props(styles.subtitle)}>{m.formula_pending()}</p>
          {round.pending.map((item, index) => (
            <div key={index} {...stylex.props(styles.item)}>
              <span>
                <Badge variant="outline">
                  {item.kind === 'assumption'
                    ? m.formula_pendingAssumption()
                    : m.formula_pendingAmbiguity()}
                </Badge>{' '}
                {item.about}：{item.detail}
              </span>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onRevise(`${item.about}：${item.detail}`)}
              >
                {m.formula_pendingRevise()}
              </Button>
            </div>
          ))}
        </div>
      )}
      {round.excluded.length === 0 ? null : (
        <div>
          <p {...stylex.props(styles.subtitle)}>{m.formula_excluded()}</p>
          <ul {...stylex.props(styles.list)}>
            {round.excluded.map((one, index) => (
              <li key={index}>
                {HANDLED[one.handledBy]()}：{one.rule}
                <span {...stylex.props(styles.quiet)}> · {one.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <SourceDiff before={baseSource} after={round.source} />
      <div {...stylex.props(styles.actions)}>
        {round.adoption !== null ? (
          <>
            <Badge variant="outline">{m.formula_adopted()}</Badge>
            <PageLink page="assessment-formula/editor" params={{ functionId }}>
              {m.formula_adoptedOpen()}
            </PageLink>
          </>
        ) : (
          <Button
            data-testid="formula-round-adopt"
            disabled={!round.adoptable || adopt.isPending}
            onClick={() => adopt.mutate()}
          >
            {m.formula_adopt()}
          </Button>
        )}
      </div>
    </div>
  )
}

export default function FormulaCandidatesPage() {
  const { functionId } = usePageRouteParams('functionId')
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const failures = useLoadFailure()
  const locale = useLocale()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'review' | 'revise' | 'propose'>('review')
  const [instruction, setInstruction] = useState('')
  const [rule, setRule] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const form = useRef<HTMLDivElement>(null)

  const list = useQuery(
    query.assist.listFormulaCandidates.queryOptions({ params: { functionId }, query: {} }),
  )
  const runs = list.data?.items ?? []
  const chosen = selected ?? runs[0]?.id ?? null
  const detail = useQuery({
    ...query.assist.getFormulaCandidate.queryOptions({ params: { runId: chosen ?? '' } }),
    enabled: chosen !== null,
    // read back while the run is still out, and not after
    refetchInterval: (state) => {
      const status = (state.state.data as Detail | undefined)?.run.status
      return status === 'queued' || status === 'running' ? 2000 : false
    },
  })
  const date = new Intl.DateTimeFormat(locale, {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assist.key() })

  const start = useApiMutation({
    mutationFn: () =>
      api.assist.startFormulaCandidate({
        params: { functionId },
        payload: {
          mode,
          ...(mode === 'review' || instruction.trim() === '' ? {} : { instruction }),
          ...(rule.trim() === '' ? {} : { rule }),
        },
      }),
    onSuccess: (run) => {
      setSelected(run.id)
      setInstruction('')
    },
    onError: (error) => toast.error(startFailure(error)),
    onSettled: () => void refresh(),
  })

  // the generation a settled proposal asks for, under the rule the proposal read
  const generate = useApiMutation({
    mutationFn: (input: { readonly settled: Settled; readonly rule: string | null }) =>
      api.assist.startFormulaCandidate({
        params: { functionId },
        payload: {
          mode: 'generate',
          ...(input.settled.scope.trim() === '' ? {} : { instruction: input.settled.scope }),
          ...(input.rule === null ? {} : { rule: input.rule }),
          contract: input.settled.contract,
          cases: input.settled.cases,
        },
      }),
    onSuccess: (run) => setSelected(run.id),
    onError: (error) => toast.error(startFailure(error)),
    onSettled: () => void refresh(),
  })

  const availability = list.data?.availability
  const ready = availability?.state === 'ready'
  const run = detail.data?.run
  const ended = run?.steps.findLast((step) => step.code in END)?.code as
    | keyof typeof END
    | undefined

  return (
    <Screen title={m.formula_pageTitle()} description={m.formula_pageHint()}>
      <div {...stylex.props(styles.page)} data-testid="formula-candidates-page">
        <div {...stylex.props(styles.row)}>
          <PageLink page="assessment-formula/editor" params={{ functionId }}>
            {m.formula_back()}
          </PageLink>
        </div>
        <AsyncSection
          pending={list.isPending}
          error={list.isError ? failures.of(list.error) : null}
          framed
          loadingLabel={m.page_loading()}
          retryLabel={m.page_retry()}
          onRetry={() => void list.refetch()}
        >
          {availability !== undefined && availability.state !== 'ready' ? (
            <Card>
              <CardEmpty>{UNAVAILABLE[availability.state]()}</CardEmpty>
            </Card>
          ) : (
            <Card>
              <CardHead title={m.formula_startTitle()} />
              <CardHint>{m.formula_startHint()}</CardHint>
              <div {...stylex.props(styles.body)} ref={form}>
                <div {...stylex.props(styles.row)}>
                  <Button
                    size="sm"
                    variant={mode === 'review' ? 'default' : 'outline'}
                    onClick={() => setMode('review')}
                  >
                    {m.formula_modeReview()}
                  </Button>
                  <Button
                    size="sm"
                    variant={mode === 'revise' ? 'default' : 'outline'}
                    onClick={() => setMode('revise')}
                  >
                    {m.formula_modeRevise()}
                  </Button>
                  <Button
                    size="sm"
                    variant={mode === 'propose' ? 'default' : 'outline'}
                    onClick={() => setMode('propose')}
                  >
                    {m.formula_modePropose()}
                  </Button>
                </div>
                {mode === 'propose' ? (
                  <Field label={m.formula_scope()}>
                    {(id) => (
                      <Textarea
                        id={id}
                        value={instruction}
                        rows={2}
                        maxLength={2_000}
                        placeholder={m.formula_scopePlaceholder()}
                        onChange={(event) => setInstruction(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                ) : null}
                {mode === 'revise' ? (
                  <Field label={m.formula_instruction()}>
                    {(id) => (
                      <Textarea
                        id={id}
                        value={instruction}
                        rows={3}
                        maxLength={2_000}
                        placeholder={m.formula_instructionPlaceholder()}
                        onChange={(event) => setInstruction(event.currentTarget.value)}
                      />
                    )}
                  </Field>
                ) : null}
                <Field label={mode === 'propose' ? m.formula_ruleRequired() : m.formula_rule()}>
                  {(id) => (
                    <Textarea
                      id={id}
                      value={rule}
                      rows={6}
                      maxLength={20_000}
                      placeholder={m.formula_rulePlaceholder()}
                      onChange={(event) => setRule(event.currentTarget.value)}
                    />
                  )}
                </Field>
                <div {...stylex.props(styles.actions)}>
                  <Button
                    data-testid="formula-candidate-start"
                    disabled={
                      start.isPending ||
                      (mode === 'revise' && instruction.trim() === '') ||
                      (mode === 'propose' && rule.trim() === '')
                    }
                    onClick={() => start.mutate()}
                  >
                    {m.formula_start()}
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </AsyncSection>

        {ready && (
          <Card>
            <CardHead title={m.formula_runsTitle()} />
            {runs.length === 0 ? (
              <CardEmpty>{m.formula_runsEmpty()}</CardEmpty>
            ) : (
              runs.map((one) => (
                <button
                  key={one.id}
                  type="button"
                  {...stylex.props(styles.run, one.id === chosen && styles.chosen)}
                  onClick={() => setSelected(one.id)}
                >
                  <span>
                    {date.format(new Date(one.createdAt))} · {MODE[one.mode]()}
                  </span>
                  <span>{STATUS[one.status]()}</span>
                </button>
              ))
            )}
          </Card>
        )}

        {ready && chosen !== null && detail.data !== undefined && run !== undefined && (
          <Card>
            <CardHead title={m.formula_detailTitle()} note={STATUS[run.status]()} />
            <div {...stylex.props(styles.body)}>
              {detail.data.request.instruction === null ? null : (
                <p {...stylex.props(styles.text)}>
                  {m.formula_instruction()}：{detail.data.request.instruction}
                </p>
              )}
              {ended === undefined ? null : (
                <p {...stylex.props(styles.quiet)} data-testid="formula-run-end">
                  {END[ended]()}
                </p>
              )}
              {run.errorCode === null ? null : (
                <p {...stylex.props(styles.text)}>{failureOf(run.errorCode)}</p>
              )}
              {run.mode === 'generate' && detail.data.request.confirmed.length === 0 ? (
                <p {...stylex.props(styles.text)}>{m.formula_generatedNoCases()}</p>
              ) : null}
              {detail.data.proposal === null ? null : (
                <FormulaProposalEditor
                  key={run.id}
                  proposal={detail.data.proposal}
                  pending={generate.isPending}
                  onGenerate={(settled) =>
                    generate.mutate({ settled, rule: detail.data.request.rule })
                  }
                />
              )}
              {detail.data.rounds.map((round) => (
                <RoundCard
                  key={round.id}
                  functionId={functionId}
                  round={round}
                  baseSource={detail.data.request.baseSource}
                  confirmed={detail.data.request.confirmed}
                  onRevise={(words) => {
                    setMode('revise')
                    setInstruction(words)
                    form.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                  }}
                  onChanged={() => void refresh()}
                />
              ))}
            </div>
          </Card>
        )}
      </div>
    </Screen>
  )
}
