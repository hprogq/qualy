'use client'
import { assertNever, useLocale } from '@qualy/web-i18n'
import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { useApi, useApiMutation, useApiQuery } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Spinner } from '@qualy/ui/spinner'
import { Textarea } from '@qualy/ui/textarea'
import { toast } from '@qualy/ui/toast'
import { CheckIcon, XIcon } from 'lucide-react'
import type {
  FormulaEditorChange,
  FormulaEditorPanelContext,
  FormulaEditorTest,
} from '@qualy/plugin-assessment-formula/surfaces'
import { assistApi } from './api.ts'
import type { formulaCandidateDetail, formulaStartPayload } from '../api.ts'
import { changeWords } from './formula-change-words.ts'
import * as m from '#messages'

// The formula assistant, beside the editor. The author says what they want
// - check this formula, change it so, write it from these rules - and gets
// back one candidate, tried: what changed in the parameters as the compiler
// read it, what becomes of each example, what the model assumed and what it
// needs the author to decide. They look at the source against their own,
// put it into the editor, and save it there; or answer and go on from it.
// Nothing here writes the formula.

export const PANEL_ID = 'assessment-assist/formula-assistant'

const styles = stylex.create({
  column: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflowY: 'auto',
    gap: 14,
    paddingBlock: 12,
    paddingInline: 14,
    fontSize: 13,
  },
  row: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  actions: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  quiet: { margin: 0, fontSize: 12, color: tokens.mutedForeground },
  text: { margin: 0, fontSize: 13, lineHeight: 1.65 },
  heading: { margin: 0, fontSize: 12.5, fontWeight: 600 },
  section: { display: 'flex', flexDirection: 'column', gap: 6 },
  list: { margin: 0, paddingInlineStart: 16, lineHeight: 1.65 },
  quote: {
    margin: 0,
    paddingInlineStart: 10,
    borderInlineStartWidth: 2,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    color: tokens.mutedForeground,
    lineHeight: 1.65,
  },
  item: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    paddingBlock: 6,
    borderTopWidth: { default: 1, ':first-child': 0 },
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  itemHead: { display: 'flex', alignItems: 'center', gap: 6 },
  name: { fontWeight: 500 },
  good: { color: tokens.success },
  bad: { color: tokens.danger },
  warn: { color: tokens.warningForeground },
  spring: { flexGrow: 1 },
  status: { display: 'flex', alignItems: 'center', gap: 6, color: tokens.mutedForeground },
  history: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 8,
    width: '100%',
    paddingBlock: 4,
    borderWidth: 0,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    color: 'inherit',
    fontSize: 12,
    textAlign: 'start',
    cursor: 'pointer',
  },
  chosen: { fontWeight: 600 },
})

type Intent = 'check' | 'change' | 'create'

const INTENT = {
  check: m.formula_intentCheck,
  change: m.formula_intentChange,
  create: m.formula_intentCreate,
} as const

const HANDLED = {
  recognition: m.formula_handledRecognition,
  aggregation: m.formula_handledAggregation,
  evidence: m.formula_handledEvidence,
  other: m.formula_handledOther,
} as const

const CHANGE = {
  keep: m.formula_caseKeep,
  migrate: m.formula_caseMigrate,
  adjust: m.formula_caseAdjust,
  new: m.formula_caseNew,
} as const

const UNAVAILABLE = {
  'tenant-disabled': m.unavailable_off,
  'needs-confirmation': m.unavailable_confirm,
  unconfigured: m.unavailable_unconfigured,
} as const

const END: Readonly<Record<string, () => string>> = {
  'end-ready': m.formula_endReady,
  'end-for-author': m.formula_endForAuthor,
  'end-budget': m.formula_endBudget,
  'end-no-progress': m.formula_endNoProgress,
  'end-infrastructure': m.formula_endInfrastructure,
}

/** why a run stopped without a result to read, in words a reader can act on */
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
      return m.formula_noAnswer()
    case 'access-lost':
      return m.failure_access()
    case 'input-rejected':
      return m.failure_input()
    default:
      return m.failure_other()
  }
}

type Detail = typeof formulaCandidateDetail.Type
type Round = Detail['rounds'][number]

/** how a case's inputs show: only the fields a migration changed, with what they were */
const inputWords = (
  input: Readonly<Record<string, unknown>>,
  was?: Readonly<Record<string, unknown>>,
) =>
  Object.entries(input)
    .filter(
      ([key, value]) => was === undefined || JSON.stringify(was[key]) !== JSON.stringify(value),
    )
    .map(([key, value]) =>
      was === undefined || !(key in was)
        ? `${key}=${String(value)}`
        : `${key}: ${String(was[key])} → ${String(value)}`,
    )
    .join('，')

function RoundView({
  context,
  detail,
  round,
  onContinue,
  pending,
}: {
  context: FormulaEditorPanelContext
  detail: Detail
  round: Round
  onContinue: (input: {
    readonly instruction: string
    readonly replies: readonly { readonly about: string; readonly answer: string }[]
  }) => void
  pending: boolean
}) {
  // the changes to the examples the author takes; an expectation the model
  // changed, a case it added or one it would remove are the author's call
  const [declined, setDeclined] = useState<ReadonlySet<number>>(new Set())
  const [removals, setRemovals] = useState<ReadonlySet<number>>(new Set())
  const [replies, setReplies] = useState<Readonly<Record<string, string>>>({})
  const [more, setMore] = useState('')
  const [moved, setMoved] = useState(false)
  const locale = useLocale()
  const verdict = round.verdict
  const base = detail.request.editorBase
  const original = detail.request.cases

  /** the examples the editor gets: what the author took of the candidate's */
  const testsOf = (): FormulaEditorTest[] => {
    const tests: FormulaEditorTest[] = []
    const byFrom = new Map(
      round.cases.flatMap((one, index) => (one.from === null ? [] : [[one.from, { one, index }]])),
    )
    const removed = new Map(round.removed.map((one) => [one.from, one]))
    original.forEach((was, from) => {
      const now = byFrom.get(from)
      const taken = now !== undefined && !declined.has(now.index) ? now.one : was
      if (now === undefined && removed.has(from) && removals.has(from)) return
      tests.push({ name: taken.name, input: taken.input, expected: taken.expected ?? '' })
    })
    round.cases.forEach((one, index) => {
      if (one.from === null && !declined.has(index)) {
        tests.push({ name: one.name, input: one.input, expected: one.expected ?? '' })
      }
    })
    return tests
  }

  const apply = () => {
    if (base === null) return
    const change: FormulaEditorChange = {
      ref: `assist-round:${round.id}`,
      source: round.source,
      tests: testsOf(),
      base: { source: base.source, tests: base.tests },
    }
    setMoved(context.apply(change) === 'moved')
  }

  const toggle = (set: ReadonlySet<number>, key: number) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  }

  const answered = round.pending
    .map((one) => ({ about: one.about, answer: replies[one.about]?.trim() ?? '' }))
    .filter((one) => one.answer !== '')
  const isApplied = context.applied?.ref === `assist-round:${round.id}`

  return (
    <div {...stylex.props(styles.section)} data-testid="assistant-round">
      {round.summary === null ? null : (
        <div {...stylex.props(styles.section)}>
          <p {...stylex.props(styles.heading)}>{m.formula_summary()}</p>
          <p {...stylex.props(styles.quote)}>{round.summary}</p>
        </div>
      )}

      {round.stage === 'refused' && round.refusal !== null ? (
        <div {...stylex.props(styles.section)}>
          <p {...stylex.props(styles.heading, styles.bad)}>{m.formula_refused()}</p>
          {round.refusal.tag === 'ASSESSMENT_FORMULA_TYPECHECK_FAILED' ? (
            <ul {...stylex.props(styles.list)}>
              {round.refusal.diagnostics.slice(0, 8).map((row, index) => (
                <li key={index}>{m.formula_diagnosticLine(row)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {round.stage === 'compiled' ? (
        <div {...stylex.props(styles.section)} data-testid="assistant-contract">
          <p {...stylex.props(styles.heading)}>{m.formula_contractChanges()}</p>
          {round.contractChanges.length === 0 ? (
            <p {...stylex.props(styles.quiet)}>{m.formula_noContractChange()}</p>
          ) : (
            round.contractChanges.map((change, index) => {
              const words = changeWords(change, locale)
              return (
                <div key={index} {...stylex.props(styles.item)}>
                  <span {...stylex.props(styles.name)}>{words.heading}</span>
                  {words.lines.map((line, at) => (
                    <span key={at} {...stylex.props(styles.quiet)}>
                      {line}
                    </span>
                  ))}
                </div>
              )
            })
          )}
        </div>
      ) : null}

      {round.cases.length === 0 && round.removed.length === 0 ? null : (
        <div {...stylex.props(styles.section)} data-testid="assistant-cases">
          <p {...stylex.props(styles.heading)}>{m.formula_cases()}</p>
          {round.cases.map((one, index) => {
            const was = one.from === null ? undefined : original[one.from]
            const result = one.result
            const optional = one.change !== 'keep'
            return (
              <div key={index} {...stylex.props(styles.item)} data-change={one.change}>
                <div {...stylex.props(styles.itemHead)}>
                  {optional ? (
                    <input
                      type="checkbox"
                      aria-label={m.formula_caseAccept()}
                      checked={!declined.has(index)}
                      onChange={() => setDeclined((now) => toggle(now, index))}
                    />
                  ) : null}
                  <span {...stylex.props(styles.name)}>{one.name}</span>
                  <Badge variant="outline">{CHANGE[one.change]()}</Badge>
                  <span {...stylex.props(styles.spring)} />
                  {result?.passed === true ? (
                    <CheckIcon
                      size={14}
                      aria-label={m.formula_casePass()}
                      {...stylex.props(styles.good)}
                    />
                  ) : result?.passed === false ? (
                    <XIcon
                      size={14}
                      aria-label={m.formula_caseFail()}
                      {...stylex.props(styles.bad)}
                    />
                  ) : null}
                </div>
                {one.change === 'migrate' || one.change === 'new' ? (
                  <span {...stylex.props(styles.quiet)}>{inputWords(one.input, was?.input)}</span>
                ) : null}
                <span {...stylex.props(styles.quiet)}>
                  {one.change === 'adjust' && was !== undefined
                    ? m.formula_caseExpectedChange({
                        before: was.expected ?? m.formula_caseNoExpected(),
                        after: one.expected ?? m.formula_caseNoExpected(),
                      })
                    : one.expected === null
                      ? m.formula_caseNoExpected()
                      : m.formula_caseExpected({ expected: one.expected })}
                  {result?.actual === undefined
                    ? result?.problems === undefined
                      ? ''
                      : ` · ${m.formula_caseProblem()}`
                    : ` · ${m.formula_caseGot({ actual: result.actual })}`}
                </span>
                {one.reason === null ? null : (
                  <span {...stylex.props(styles.quiet)}>{one.reason}</span>
                )}
              </div>
            )
          })}
          {round.removed.length === 0 ? null : (
            <div {...stylex.props(styles.section)}>
              <p {...stylex.props(styles.heading)}>{m.formula_removed()}</p>
              {round.removed.map((one) => (
                <label key={one.from} {...stylex.props(styles.itemHead)}>
                  <input
                    type="checkbox"
                    checked={removals.has(one.from)}
                    onChange={() => setRemovals((now) => toggle(now, one.from))}
                  />
                  <span {...stylex.props(styles.name)}>{one.name}</span>
                  <span {...stylex.props(styles.quiet)}>
                    {m.formula_removeAgree()} · {one.reason}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      )}

      {verdict === null ? null : (
        <>
          {verdict.authorFailures.length === 0 ? null : (
            <p {...stylex.props(styles.text, styles.bad)}>
              {m.formula_authorFailures({
                names: verdict.authorFailures.map((one) => one.name).join('、'),
              })}
            </p>
          )}
          {verdict.modelDisagreements.length === 0 ? null : (
            <p {...stylex.props(styles.text, styles.warn)} data-testid="assistant-disagree">
              {m.formula_disagree({
                names: verdict.modelDisagreements.map((one) => one.name).join('、'),
              })}
            </p>
          )}
          {verdict.unfitCases.length === 0 ? null : (
            <p {...stylex.props(styles.text, styles.warn)}>
              {m.formula_unfit({ names: verdict.unfitCases.join('、') })}
            </p>
          )}
        </>
      )}

      {round.pending.length === 0 ? null : (
        <div {...stylex.props(styles.section)} data-testid="assistant-pending">
          <p {...stylex.props(styles.heading)}>{m.formula_pending()}</p>
          {round.pending.map((one) => (
            <div key={one.about} {...stylex.props(styles.item)}>
              <div {...stylex.props(styles.itemHead)}>
                <Badge variant="outline">
                  {one.kind === 'assumption' ? m.formula_assumption() : m.formula_ambiguity()}
                </Badge>
                <span {...stylex.props(styles.name)}>{one.about}</span>
              </div>
              <span {...stylex.props(styles.quiet)}>{one.detail}</span>
              <Textarea
                aria-label={`${m.formula_replyPlaceholder()}：${one.about}`}
                placeholder={m.formula_replyPlaceholder()}
                rows={1}
                value={replies[one.about] ?? ''}
                onChange={(event) => {
                  const answer = event.currentTarget.value
                  setReplies((now) => ({ ...now, [one.about]: answer }))
                }}
              />
            </div>
          ))}
        </div>
      )}

      {round.excluded.length === 0 ? null : (
        <details>
          <summary {...stylex.props(styles.quiet)}>{m.formula_excluded()}</summary>
          <ul {...stylex.props(styles.list)}>
            {round.excluded.map((one, index) => (
              <li key={index}>
                {HANDLED[one.handledBy]()}：{one.rule}
                <span {...stylex.props(styles.quiet)}> · {one.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {moved ? <p {...stylex.props(styles.text, styles.warn)}>{m.formula_moved()}</p> : null}
      {isApplied ? <p {...stylex.props(styles.text, styles.good)}>{m.formula_applied()}</p> : null}
      <div {...stylex.props(styles.actions)}>
        <Button
          size="sm"
          variant="outline"
          disabled={round.stage === 'unavailable'}
          onClick={() =>
            context.previewing === round.source
              ? context.preview(null)
              : context.preview(round.source)
          }
        >
          {context.previewing === round.source ? m.formula_hideChanges() : m.formula_viewChanges()}
        </Button>
        {isApplied ? (
          <Button size="sm" variant="outline" onClick={context.undo}>
            {m.formula_undo()}
          </Button>
        ) : (
          <Button
            size="sm"
            data-testid="assistant-apply"
            disabled={round.stage !== 'compiled' || base === null || context.archived}
            onClick={apply}
          >
            {m.formula_apply()}
          </Button>
        )}
      </div>
      <Textarea
        aria-label={m.formula_continuePlaceholder()}
        placeholder={m.formula_continuePlaceholder()}
        rows={2}
        value={more}
        onChange={(event) => setMore(event.currentTarget.value)}
      />
      <div {...stylex.props(styles.actions)}>
        <Button
          size="sm"
          variant="outline"
          data-testid="assistant-continue"
          disabled={pending || (more.trim() === '' && answered.length === 0)}
          onClick={() => onContinue({ instruction: more, replies: answered })}
        >
          {m.formula_continue()}
        </Button>
      </div>
    </div>
  )
}

function Assistant({ context }: { context: FormulaEditorPanelContext }) {
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const locale = useLocale()
  const queryClient = useQueryClient()
  const [instruction, setInstruction] = useState('')
  const [rule, setRule] = useState('')
  const [withRule, setWithRule] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const functionId = context.functionId

  const list = useQuery(
    query.assist.listFormulaCandidates.queryOptions({
      params: { functionId },
      query: { limit: '10' },
    }),
  )
  const runs = list.data?.items ?? []
  const runId = chosen ?? runs[0]?.id ?? null
  const detail = useQuery({
    ...query.assist.getFormulaCandidate.queryOptions({ params: { runId: runId ?? '' } }),
    enabled: runId !== null,
    // read back while the run is still out, and not after
    refetchInterval: (state) => {
      const status = state.state.data?.run.status
      return status === 'queued' || status === 'running' ? 2000 : false
    },
  })
  const refresh = () => queryClient.invalidateQueries({ queryKey: query.assist.key() })
  const time = new Intl.DateTimeFormat(locale, {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  const start = useApiMutation({
    mutationFn: (payload: typeof formulaStartPayload.Type) =>
      api.assist.startFormulaCandidate({ params: { functionId }, payload }),
    onSuccess: (run) => {
      setChosen(run.id)
      setInstruction('')
    },
    onError: (error) => {
      switch (error._tag) {
        case 'ASSIST_UNAVAILABLE':
          toast.error(m.failure_switch())
          return
        case 'ASSIST_FORMULA_INPUT_INVALID':
          toast.error(
            {
              'instruction-missing': m.formula_errorInstruction,
              'rule-missing': m.formula_errorRule,
              'too-long': m.formula_errorTooLong,
              archived: m.formula_errorArchived,
              'too-many-cases': m.formula_errorTooManyCases,
              'examples-invalid': m.formula_errorGone,
            }[error.reason](),
          )
          return
        case 'ASSIST_FORMULA_ROUND_NOT_FOUND':
        case 'ASSESSMENT_FORMULA_FUNCTION_NOT_FOUND':
          toast.error(m.formula_errorGone())
          return
        case 'ASSESSMENT_FORMULA_AUTHORING_BUSY':
        case 'ASSESSMENT_FORMULA_COMPILE_UNAVAILABLE':
          toast.error(m.formula_errorBusy())
          return
        default:
          assertNever(error)
      }
    },
    onSettled: () => void refresh(),
  })

  const ask = (chosenIntent: Intent) => {
    start.mutate({
      intent: chosenIntent,
      ...(instruction.trim() === '' ? {} : { instruction }),
      ...(withRule && rule.trim() !== '' ? { rule } : {}),
      base: {
        kind: 'editor',
        source: context.current.source,
        tests: context.current.tests.map((test) => ({ ...test, input: { ...test.input } })),
        draftRevision: context.draftRevision,
      },
    })
  }

  const availability = list.data?.availability
  if (availability !== undefined && availability.state !== 'ready') {
    return (
      <div {...stylex.props(styles.column)}>
        <p {...stylex.props(styles.text)}>{UNAVAILABLE[availability.state]()}</p>
      </div>
    )
  }

  const data = detail.data
  const run = data?.run
  const round = data?.rounds.at(-1)
  const generating = run?.steps.filter((step) => step.code === 'generate').length ?? 0
  const ended = run?.steps.findLast((step) => step.code in END)?.code

  return (
    <div {...stylex.props(styles.column)} data-testid="formula-assistant">
      <div {...stylex.props(styles.section)}>
        <Textarea
          aria-label={m.formula_panel()}
          placeholder={m.formula_askPlaceholder()}
          rows={3}
          maxLength={2_000}
          value={instruction}
          disabled={context.archived}
          onChange={(event) => setInstruction(event.currentTarget.value)}
        />
        {withRule ? (
          <Textarea
            aria-label={m.formula_ruleLabel()}
            placeholder={m.formula_rulePlaceholder()}
            rows={4}
            maxLength={20_000}
            value={rule}
            onChange={(event) => setRule(event.currentTarget.value)}
          />
        ) : null}
        <div {...stylex.props(styles.row)}>
          <Button size="xs" variant="ghost" onClick={() => setWithRule((now) => !now)}>
            {m.formula_ruleToggle()}
          </Button>
          <span {...stylex.props(styles.spring)} />
          {(['check', 'create'] as const).map((one) => (
            <Button
              key={one}
              size="sm"
              variant="outline"
              disabled={start.isPending || context.archived}
              onClick={() => ask(one)}
            >
              {INTENT[one]()}
            </Button>
          ))}
          <Button
            size="sm"
            data-testid="assistant-send"
            disabled={start.isPending || context.archived || instruction.trim() === ''}
            onClick={() => ask('change')}
          >
            {m.formula_ask()}
          </Button>
        </div>
        <p {...stylex.props(styles.quiet)}>{m.formula_askHint()}</p>
        {context.current.unreadable === 0 ? null : (
          <p {...stylex.props(styles.quiet, styles.warn)}>
            {m.formula_unreadable({ count: context.current.unreadable })}
          </p>
        )}
      </div>

      {run === undefined ? null : (
        <div {...stylex.props(styles.section)}>
          <div {...stylex.props(styles.row)}>
            <Badge variant="outline">{INTENT[run.intent]()}</Badge>
            {run.instruction === null ? null : (
              <span {...stylex.props(styles.quiet)}>{run.instruction}</span>
            )}
          </div>
          {run.status === 'queued' || run.status === 'running' ? (
            <p {...stylex.props(styles.status)} role="status">
              <Spinner />
              {run.status === 'queued'
                ? m.formula_queued()
                : m.formula_working({ number: Math.max(1, generating) })}
            </p>
          ) : ended !== undefined ? (
            <p {...stylex.props(styles.text)} data-testid="assistant-end">
              {END[ended]?.()}
            </p>
          ) : run.errorCode !== null ? (
            <p {...stylex.props(styles.text, styles.bad)}>{failureOf(run.errorCode)}</p>
          ) : null}
          {data !== undefined && round !== undefined ? (
            <RoundView
              key={round.id}
              context={context}
              detail={data}
              round={round}
              pending={start.isPending}
              onContinue={({ instruction: words, replies }) =>
                start.mutate({
                  intent: run.intent === 'check' ? 'change' : run.intent,
                  ...(words.trim() === '' ? {} : { instruction: words }),
                  ...(replies.length === 0 ? {} : { replies }),
                  ...(data.request.rule === null ? {} : { rule: data.request.rule }),
                  base: { kind: 'round', roundId: round.id },
                })
              }
            />
          ) : null}
        </div>
      )}

      {runs.length <= 1 ? null : (
        <details>
          <summary {...stylex.props(styles.quiet)}>{m.formula_history()}</summary>
          {runs.map((one) => (
            <button
              key={one.id}
              type="button"
              {...stylex.props(styles.history, one.id === runId && styles.chosen)}
              onClick={() => setChosen(one.id)}
            >
              <span>
                {INTENT[one.intent]()}
                {one.instruction === null ? '' : ` · ${one.instruction}`}
              </span>
              <span>{time.format(new Date(one.createdAt))}</span>
            </button>
          ))}
        </details>
      )}
    </div>
  )
}

export default function FormulaAssistantPanel({ context }: { context: FormulaEditorPanelContext }) {
  if (context.panel !== PANEL_ID) return null
  return <Assistant context={context} />
}
