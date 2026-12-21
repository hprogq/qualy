'use client'
import { assertNever } from '@qualy/web-i18n'
import { useEffect, useRef, useState } from 'react'
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useQuery } from '@qualy/web-runtime/query'
import { cursorPages, useApi, useApiMutation, useApiQuery, useRunApi } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Button } from '@qualy/ui/button'
import { Portal } from '@qualy/ui/portal'
import { Spinner } from '@qualy/ui/spinner'
import { toast } from '@qualy/ui/toast'
import { CheckIcon, SparklesIcon } from 'lucide-react'
import type {
  FormulaEditorPanelContext,
  FormulaEditorProposal,
} from '@qualy/plugin-assessment-formula/surfaces'
import { assistApi } from './api.ts'
import type { formulaStartPayload } from '../api.ts'
import { FormulaAssistantComposer, type Asked } from './FormulaAssistantComposer.tsx'
import { FormulaAssistantHistory } from './FormulaAssistantHistory.tsx'
import { FormulaAssistantQuestions } from './FormulaAssistantQuestions.tsx'
import {
  PANEL_ID,
  endingOf,
  endingWords,
  holdsProposal,
  proposalOf,
  refOf,
  replyWords,
  repliesOf,
  running,
  unansweredOf,
  type Answers,
  type Detail,
} from './formula-assistant.ts'
import * as m from '#messages'

// The formula assistant, beside the editor. The author says what they want
// of the formula - in a sentence, or to have it checked, or written from
// the rule - and a candidate comes back as a proposal put up in the editor
// itself: there they read its source against their own, settle its
// examples and apply it or not. Here they read what the model says it did
// and answer what it left for them, and what they say next goes on from
// the proposal they are looking at. Nothing here writes the formula.

const styles = stylex.create({
  column: { display: 'flex', minHeight: 0, flexGrow: 1, flexDirection: 'column' },
  scroll: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 14,
    overflowY: 'auto',
    paddingBlock: 14,
    paddingInline: 14,
    fontSize: 13,
  },
  inlineHead: { display: 'flex', justifyContent: 'flex-end' },
  // nothing asked yet: what this is for, in the middle of the column
  empty: {
    display: 'flex',
    flexGrow: 1,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingInline: 16,
    textAlign: 'center',
  },
  emptyGlyph: { color: tokens.mutedForeground },
  emptyTitle: { margin: 0, fontSize: 14, fontWeight: 600 },
  emptyHint: { margin: 0, fontSize: 12.5, lineHeight: 1.6, color: tokens.mutedForeground },
  // what the author asked, as they said it
  asked: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    alignSelf: 'flex-end',
    maxWidth: '92%',
    paddingBlock: 8,
    paddingInline: 12,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    lineHeight: 1.55,
    overflowWrap: 'anywhere',
  },
  askedNote: { fontSize: 11.5, color: tokens.mutedForeground },
  answer: { display: 'flex', flexDirection: 'column', gap: 10 },
  who: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    fontSize: 12,
    fontWeight: 600,
    color: tokens.surfaceMutedForeground,
  },
  status: { display: 'flex', alignItems: 'center', gap: 8, margin: 0, lineHeight: 1.55 },
  quiet: { color: tokens.mutedForeground },
  bad: { color: tokens.danger },
  spinner: { width: 13, height: 13, flexShrink: 0 },
  summary: { margin: 0, lineHeight: 1.65, overflowWrap: 'anywhere' },
  // what the model says it did is for reading: a few lines of it, and the rest on request
  summaryShort: {
    display: '-webkit-box',
    overflow: 'hidden',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
  },
  more: {
    alignSelf: 'flex-start',
    marginTop: -6,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    color: tokens.mutedForeground,
    fontFamily: 'inherit',
    fontSize: 12,
    textDecorationLine: 'underline',
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
  // where the proposal stands in the editor, and the one step that is this panel's
  standing: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingBlock: 8,
    paddingInline: 10,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.divider}`,
    fontSize: 12.5,
    lineHeight: 1.5,
  },
  standingWords: { minWidth: 0, flexGrow: 1 },
  good: { flexShrink: 0, color: tokens.success },
  // what the program found that the model's words do not say: plain, beside them
  notes: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    margin: 0,
    paddingInlineStart: 16,
    fontSize: 12.5,
    lineHeight: 1.6,
    color: tokens.surfaceMutedForeground,
  },
  excluded: { fontSize: 12.5 },
  excludedHead: { cursor: 'pointer', color: tokens.mutedForeground },
  excludedList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    margin: 0,
    marginTop: 8,
    padding: 0,
    listStyleType: 'none',
  },
  // one rule the formula does not compute: the rule, and under it who settles it and why
  excludedRule: { display: 'flex', flexDirection: 'column', gap: 2, lineHeight: 1.55 },
  excludedWhy: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 6,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  excludedBy: {
    flexShrink: 0,
    paddingInline: 5,
    borderRadius: 4,
    backgroundColor: tokens.surfaceMuted,
    fontSize: 11,
    lineHeight: '18px',
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
})

const HANDLED = {
  recognition: m.formula_handledRecognition,
  aggregation: m.formula_handledAggregation,
  evidence: m.formula_handledEvidence,
  other: m.formula_handledOther,
} as const

const UNAVAILABLE = {
  'tenant-disabled': m.unavailable_off,
  'needs-confirmation': m.unavailable_confirm,
  unconfigured: m.unavailable_unconfigured,
} as const

type Start = typeof formulaStartPayload.Type

/** what the model says it did: a few lines of it, and the rest when asked for */
function Summary({ words }: { readonly words: string }) {
  const [whole, setWhole] = useState(false)
  // whether the few lines leave any of it out, at the width the column has now
  const [cut, setCut] = useState(false)
  const lines = useRef<HTMLParagraphElement | null>(null)
  useEffect(() => {
    const node = lines.current
    if (node === null || whole) return
    const measure = () => setCut(node.scrollHeight > node.clientHeight + 1)
    measure()
    const watching = new ResizeObserver(measure)
    watching.observe(node)
    return () => watching.disconnect()
  }, [whole])
  return (
    <>
      <p
        ref={lines}
        data-testid="assistant-summary"
        {...stylex.props(styles.summary, !whole && styles.summaryShort)}
      >
        {words}
      </p>
      {cut || whole ? (
        <button
          type="button"
          onClick={() => setWhole((now) => !now)}
          {...stylex.props(styles.more)}
        >
          {(whole ? m.formula_summaryLess : m.formula_summaryMore)()}
        </button>
      ) : null}
    </>
  )
}

/**
 * What the program found of a round that the model's words do not say: the
 * author's examples a check still gets wrong while proposing another
 * expectation, and the examples it added past what one evaluation runs.
 */
function RoundNotes({ round }: { readonly round: Detail['rounds'][number] }) {
  const disputed = round.verdict?.disputed ?? []
  if (disputed.length === 0 && round.dropped.length === 0) return null
  return (
    <ul {...stylex.props(styles.notes)} data-testid="assistant-notes">
      {disputed.length === 0 ? null : (
        <li data-note="disputed">
          {m.formula_noteDisputed({
            names: disputed.map((one) => `「${one.name}」`).join('、'),
          })}
        </li>
      )}
      {round.dropped.length === 0 ? null : (
        <li data-note="dropped">{m.formula_noteDropped({ count: round.dropped.length })}</li>
      )}
    </ul>
  )
}

function Assistant({ context }: { context: FormulaEditorPanelContext }) {
  const query = useApiQuery(assistApi)
  const api = useApi(assistApi)
  const run = useRunApi()
  const queryClient = useQueryClient()
  const { functionId } = context
  // the run on show: the one just asked for or picked, else the newest
  const [chosen, setChosen] = useState<string | null>(null)
  // the run whose candidate goes up for review once there is one
  const [opening, setOpening] = useState<string | null>(null)
  // The proposal this panel last put up, as it is without what is said
  // about it here, and the run it came from: what the author is told
  // before it goes in is that run's, whichever run is on show.
  const [put, setPut] = useState<{
    readonly proposal: FormulaEditorProposal
    readonly from: Detail
  } | null>(null)
  // what the author said of each question, by the candidate that asked it
  const [answered, setAnswered] = useState<Readonly<Record<string, Answers>>>({})

  const list = useInfiniteQuery({
    queryKey: [
      ...query.assist.listFormulaCandidates.key({ params: { functionId }, query: {} }),
      'infinite',
    ],
    queryFn: ({ pageParam }) =>
      run(
        api.assist.listFormulaCandidates({
          params: { functionId },
          query: { limit: '10', ...(pageParam === undefined ? {} : { cursor: pageParam }) },
        }),
      ),
    ...cursorPages,
  })
  const availability = list.data?.pages[0]?.availability
  const runs = list.data?.pages.flatMap((page) => page.items) ?? []
  const runId = chosen ?? runs[0]?.id ?? null
  const detail = useQuery({
    ...query.assist.getFormulaCandidate.queryOptions({ params: { runId: runId ?? '' } }),
    enabled: runId !== null,
    // read back while the run is still out, and not after
    refetchInterval: (state) => (running(state.state.data?.run) ? 2000 : false),
    placeholderData: keepPreviousData,
  })
  // The run read back for the run asked about, and the run on show. While
  // another is being read the one on show stays, readable, and nothing
  // that acts on it is taken until the other is there: the words beside
  // the workbench, the proposal up in it and what is said before it goes
  // in are always one run's.
  const live: Detail | undefined =
    detail.data !== undefined && !detail.isPlaceholderData && detail.data.run.id === runId
      ? detail.data
      : undefined
  const [shown, setShown] = useState<Detail | undefined>(undefined)
  useEffect(() => {
    if (live !== undefined) setShown(live)
  }, [live])
  const data: Detail | undefined = live ?? shown
  const switching = runId !== null && live === undefined && shown !== undefined
  // the run picked could not be read: the one on show stays, and says so
  const lost = detail.isError && runId !== null && live === undefined
  useEffect(() => {
    if (!lost || shown === undefined) return
    setChosen(shown.run.id)
    setOpening(null)
    toast.error(m.formula_errorGone())
  }, [lost, shown])
  const round = data?.rounds.at(-1)
  const ref = round === undefined ? null : refOf(round.id)
  const reviewing = ref !== null && context.reviewing?.ref === ref
  // in the editor once it was put there, or where the editor holds all of it, examples too
  const shownProposal = data === undefined || round === undefined ? null : proposalOf(data, round)
  const inEditor =
    round !== undefined &&
    (context.applied?.ref === ref ||
      (!reviewing && shownProposal !== null && holdsProposal(shownProposal, context.current)))
  const answers = (round === undefined ? undefined : answered[round.id]) ?? {}

  // the panel has something to offer where the institution can use a model
  // for this, or could once whoever administers it confirms again
  const offered =
    availability === undefined
      ? undefined
      : availability.state === 'ready' || availability.state === 'needs-confirmation'
  const offer = useRef(context.offer)
  offer.current = context.offer
  useEffect(() => {
    if (offered !== undefined) offer.current(offered)
  }, [offered])

  const review = useRef(context.review)
  review.current = context.review

  const start = useApiMutation({
    mutationFn: (payload: Start) =>
      api.assist.startFormulaCandidate({ params: { functionId }, payload }),
    onSuccess: (started) => {
      setChosen(started.id)
      setOpening(started.id)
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
              archived: m.formula_archived,
              'too-many-cases': m.formula_errorTooManyCases,
              'examples-invalid': m.formula_errorExamples,
              'reply-invalid': m.formula_errorReply,
              'conversation-too-long': m.formula_errorConversationLong,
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
    onSettled: () =>
      void queryClient.invalidateQueries({ queryKey: query.assist.listFormulaCandidates.key() }),
  })

  // A candidate being made again from the proposal that is up: the review
  // stays, takes no choice meanwhile, and gives way to the new one.
  const following =
    put !== null &&
    (start.isPending ||
      (live !== undefined &&
        running(live.run) &&
        live.run.from !== null &&
        put.proposal.ref === refOf(live.run.from)))
  // What the author is told before the proposal goes in, about the run it
  // came from: questions they have said nothing about, and a check that
  // changed the parameters.
  const putRound = put?.from.rounds.at(-1)
  const putAnswers = (putRound === undefined ? undefined : answered[putRound.id]) ?? {}
  const cautions =
    put === null || putRound === undefined
      ? []
      : [
          ...(put.from.run.intent === 'check' && putRound.contractKept === false
            ? [m.formula_cautionCheck()]
            : []),
          // nothing to hold its parameters to: the author is the one to look
          ...(put.from.run.intent === 'check' &&
          putRound.stage === 'compiled' &&
          putRound.contractKept === null
            ? [m.formula_cautionUnknown()]
            : []),
          ...(unansweredOf(putRound.pending, putAnswers) === 0
            ? []
            : [m.formula_cautionOpen({ count: unansweredOf(putRound.pending, putAnswers) })]),
        ]
  const dressed = (proposal: FormulaEditorProposal): FormulaEditorProposal => ({
    ...proposal,
    ...(cautions.length === 0 ? {} : { cautions }),
    ...(switching
      ? { busy: m.formula_switching() }
      : following
        ? { busy: m.formula_updating() }
        : {}),
  })
  // what is said about a proposal here follows it while it is up
  const said = JSON.stringify([cautions, following, switching])
  const up = put !== null && context.reviewing?.ref === put.proposal.ref
  useEffect(() => {
    if (put !== null && up) review.current(dressed(put.proposal))
    // `dressed` reads exactly what `said` is made of
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [said, put, up])

  /** puts a run's candidate up for review in the editor, in place of whichever was */
  const show = (of: Detail) => {
    const last = of.rounds.at(-1)
    const proposal = last === undefined ? null : proposalOf(of, last)
    setPut(proposal === null ? null : { proposal, from: of })
    review.current(proposal)
  }
  /** takes down what this panel put up */
  const takeDown = () => {
    if (put === null) return
    setPut(null)
    if (context.reviewing?.ref === put.proposal.ref) review.current(null)
  }
  // a run found still out - asked for before the page was opened - is followed like one asked for now
  const out = live !== undefined && running(live.run) ? live.run.id : null
  useEffect(() => {
    if (out !== null) setOpening(out)
  }, [out])
  // Another run on show than the one whose proposal is up, and not one made
  // from it: the proposal goes down with the words that were beside it.
  const onShow = live?.run.id
  useEffect(() => {
    if (live === undefined || put === null) return
    const mine = put.from.run.id === live.run.id
    const onward = live.run.from !== null && put.proposal.ref === refOf(live.run.from)
    if (!mine && !onward) takeDown()
    // only another run on show takes it down
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onShow])
  // the run asked for, or picked: its candidate goes up once it has ended
  useEffect(() => {
    if (opening === null || live === undefined || live.run.id !== opening || running(live.run))
      return
    setOpening(null)
    // the list read it while it was out
    void queryClient.invalidateQueries({ queryKey: query.assist.listFormulaCandidates.key() })
    const last = live.rounds.at(-1)
    const proposal = last === undefined ? null : proposalOf(live, last)
    // Nothing came of a run made from the proposal up: that proposal stays,
    // and the run says why there is no newer one. Anything else with
    // nothing to put up - nothing came of it, or nothing in it the editor
    // does not hold - takes down whatever was up.
    if (last === undefined && put !== null && live.run.from !== null) {
      if (put.proposal.ref === refOf(live.run.from)) return
    }
    if (proposal === null || holdsProposal(proposal, context.current)) {
      takeDown()
      return
    }
    show(live)
    // only a run's ending opens it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opening, live])

  const fresh = (
    intent: Start['intent'],
    asked: Asked,
    replies: Start['replies'] = [],
    conversation?: string,
  ) =>
    start.mutate({
      intent,
      ...(asked.instruction.trim() === '' ? {} : { instruction: asked.instruction }),
      ...(asked.rule.trim() === '' ? {} : { rule: asked.rule }),
      ...(replies.length === 0 ? {} : { replies }),
      ...(conversation === undefined ? {} : { conversation }),
      base: {
        kind: 'editor',
        source: context.current.source,
        tests: context.current.tests.map((test) => ({ ...test, input: { ...test.input } })),
        draftRevision: context.draftRevision,
      },
    })
  /** goes on from the candidate on show, with its examples as the author settled them */
  const onward = (instruction: string, replies: NonNullable<Start['replies']>) => {
    if (round === undefined) return
    start.mutate({
      intent: 'change',
      ...(instruction.trim() === '' ? {} : { instruction }),
      ...(replies.length === 0 ? {} : { replies }),
      base: {
        kind: 'round',
        roundId: round.id,
        ...(reviewing && context.reviewing !== null
          ? {
              examples: context.reviewing.examples.map((one) => ({
                ...one,
                input: { ...one.input },
              })),
            }
          : {}),
      },
    })
  }
  /** what the author answered: onto the proposal while it is up, onto the editor once it is in it */
  const answer = () => {
    if (round === undefined) return
    const replies = repliesOf(round.id, round.pending, answers)
    if (reviewing) onward('', replies)
    else fresh('change', { instruction: '', rule: '' }, replies, data?.run.conversation)
  }

  const head = (
    <FormulaAssistantHistory
      runs={runs}
      chosen={runId}
      more={
        list.hasNextPage
          ? { loading: list.isFetchingNextPage, load: () => void list.fetchNextPage() }
          : null
      }
      onPick={(id) => {
        setChosen(id)
        setOpening(id)
      }}
    />
  )

  if (availability !== undefined && availability.state !== 'ready') {
    return (
      <div {...stylex.props(styles.column)}>
        <div {...stylex.props(styles.empty)} data-testid="assistant-unavailable">
          <p {...stylex.props(styles.emptyHint)}>{UNAVAILABLE[availability.state]()}</p>
        </div>
      </div>
    )
  }

  const busy = start.isPending || running(data?.run) || switching
  const ending = data === undefined ? null : endingOf(data)
  const generation = data?.run.steps.filter((step) => step.code === 'generate').length ?? 0
  const proposal = shownProposal
  // The proposal up was made from what the editor no longer holds: it
  // cannot go in, and nothing made from it in turn could either.
  const moved = reviewing && context.reviewing?.moved === true
  const off = context.archived
    ? m.formula_archived()
    : moved
      ? m.formula_moved()
      : // an example nobody can read would be left behind by whatever came back
        !reviewing && context.current.unreadable > 0
        ? m.formula_unreadable({ count: context.current.unreadable })
        : // nor is one half typed over what the author sees
          !reviewing && context.current.unfinished > 0
          ? m.formula_unfinished({ count: context.current.unfinished })
          : null

  return (
    <div {...stylex.props(styles.column)} data-testid="formula-assistant">
      {/* the head of the column is the workbench's; the way to earlier runs is this panel's */}
      <Portal into={context.head as HTMLElement | null}>{head}</Portal>
      <div {...stylex.props(styles.scroll)}>
        {context.head === null ? <div {...stylex.props(styles.inlineHead)}>{head}</div> : null}
        {data === undefined ? (
          lost ? (
            <div {...stylex.props(styles.empty)} data-testid="assistant-lost">
              <p {...stylex.props(styles.emptyHint)}>{m.formula_errorGone()}</p>
            </div>
          ) : runId !== null ? (
            // the first run read back: where it will be, until it is
            <div {...stylex.props(styles.empty)} data-testid="assistant-loading">
              <Spinner aria-hidden xstyle={styles.spinner} />
            </div>
          ) : (
            <div {...stylex.props(styles.empty)} data-testid="assistant-empty">
              <SparklesIcon size={22} aria-hidden {...stylex.props(styles.emptyGlyph)} />
              <p {...stylex.props(styles.emptyTitle)}>{m.formula_emptyTitle()}</p>
              <p {...stylex.props(styles.emptyHint)}>{m.formula_emptyHint()}</p>
            </div>
          )
        ) : (
          <>
            <div {...stylex.props(styles.asked)} data-testid="assistant-asked">
              <span>
                {data.request.instruction ??
                  (data.run.intent === 'check'
                    ? m.formula_askedCheck()
                    : data.run.intent === 'create'
                      ? m.formula_askedCreate()
                      : m.formula_askedOnward())}
              </span>
              {data.request.replies.map((one, index) => (
                <span key={index} {...stylex.props(styles.askedNote)}>
                  {m.formula_askedReply({ about: one.about, answer: replyWords(one) })}
                </span>
              ))}
              {data.request.rule === null ? null : (
                <span {...stylex.props(styles.askedNote)}>{m.formula_askedRule()}</span>
              )}
            </div>

            <div {...stylex.props(styles.answer)} data-testid="assistant-answered">
              <span {...stylex.props(styles.who)}>
                <SparklesIcon size={13} aria-hidden />
                {m.formula_panel()}
              </span>
              {ending === null ? (
                <p role="status" {...stylex.props(styles.status, styles.quiet)}>
                  <Spinner aria-hidden xstyle={styles.spinner} />
                  {data.run.status === 'queued'
                    ? m.formula_queued()
                    : m.formula_working({ number: Math.max(1, generation) })}
                </p>
              ) : (
                <p
                  data-testid="assistant-end"
                  data-ending={ending}
                  {...stylex.props(
                    styles.status,
                    ending === 'failed' || ending === 'infrastructure' ? styles.bad : styles.quiet,
                  )}
                >
                  {endingWords(ending, data.run.errorCode)}
                </p>
              )}
              {round === undefined || round.summary === null ? null : (
                <Summary key={round.id} words={round.summary} />
              )}
              {round === undefined ? null : <RoundNotes round={round} />}
              {/* while the candidate is up, the workbench itself says so */}
              {round === undefined ||
              ending === null ||
              ending === 'unchanged' ||
              reviewing ? null : (
                <div
                  data-testid="assistant-standing"
                  data-standing={inEditor ? 'in-editor' : proposal === null ? 'none' : 'idle'}
                  {...stylex.props(styles.standing)}
                >
                  {inEditor ? (
                    <CheckIcon size={14} aria-hidden {...stylex.props(styles.good)} />
                  ) : null}
                  <span {...stylex.props(styles.standingWords)}>
                    {inEditor
                      ? context.applied?.ref === ref
                        ? m.formula_applied()
                        : m.formula_inEditor()
                      : proposal === null
                        ? m.formula_notReviewable()
                        : round.stage === 'refused'
                          ? m.formula_refused()
                          : m.formula_idle()}
                  </span>
                  {inEditor || proposal === null ? null : (
                    <Button
                      size="xs"
                      variant="outline"
                      data-testid="assistant-view"
                      disabled={switching}
                      onClick={() => show(data)}
                    >
                      {m.formula_view()}
                    </Button>
                  )}
                </div>
              )}
              {round === undefined || ending === null ? null : (
                <FormulaAssistantQuestions
                  questions={round.pending}
                  answers={answers}
                  // answered about what is in front of the author: the proposal up, or the editor holding it
                  held={
                    moved
                      ? m.formula_moved()
                      : reviewing || inEditor
                        ? null
                        : m.formula_questionsHeld()
                  }
                  sending={busy}
                  onAnswer={(index, next) =>
                    setAnswered((now) => ({
                      ...now,
                      [round.id]: { ...now[round.id], [index]: next },
                    }))
                  }
                  onSend={answer}
                />
              )}
              {round === undefined || round.excluded.length === 0 ? null : (
                <details {...stylex.props(styles.excluded)}>
                  <summary {...stylex.props(styles.excludedHead)}>
                    {m.formula_excluded({ count: round.excluded.length })}
                  </summary>
                  <ul {...stylex.props(styles.excludedList)}>
                    {round.excluded.map((one, index) => (
                      <li key={index} {...stylex.props(styles.excludedRule)}>
                        <span>{one.rule}</span>
                        <span {...stylex.props(styles.excludedWhy)}>
                          <span {...stylex.props(styles.excludedBy)}>
                            {HANDLED[one.handledBy]()}
                          </span>
                          {one.reason}
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </>
        )}
      </div>
      <FormulaAssistantComposer
        onward={reviewing}
        off={off}
        working={switching ? m.formula_switching() : busy ? m.formula_busy() : null}
        onSend={(asked) => (reviewing ? onward(asked.instruction, []) : fresh('change', asked))}
        onCheck={(asked) => fresh('check', asked)}
        onCreate={(asked) => fresh('create', asked)}
      />
    </div>
  )
}

export default function FormulaAssistantPanel({ context }: { context: FormulaEditorPanelContext }) {
  if (context.panel !== PANEL_ID) return null
  return <Assistant context={context} />
}
