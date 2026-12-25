'use client'

import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AsyncSection } from '@qualy/ui/admin'
import { Appear, Drill } from '@qualy/ui/reveal'
import { useLingering } from '@qualy/ui/use-lingering'
import * as commonMessages from '@qualy/web-i18n/messages'
import {
  isRecordId,
  LoadFailure,
  ScreenFill,
  ScreenFoot,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  usePageRouteParams,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import * as m from '#messages'
import { ReviewFiles } from '../../attachment/contexts.ts'
import { assessmentApi } from '../api.ts'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { AttachmentScope } from '../entry/AttachmentScope.tsx'
import { EntryHistory } from '../entry/EntryHistory.tsx'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import { BenchSkeleton } from './BenchSkeleton.tsx'
import { ContextRail } from './ContextRail.tsx'
import { DecisionBar } from './DecisionBar.tsx'
import { DecisionCaution } from './DecisionCaution.tsx'
import { type DeskAct, DeskDialogs } from './DeskDialogs.tsx'
import { AwaitingFoot, LostTurnNotice, OutcomeFoot, ReadOnlyNotice } from './DeskNotices.tsx'
import { DoneScreen } from './DoneScreen.tsx'
import { FilingColumn } from './FilingColumn.tsx'
import { FlowColumn } from './FlowColumn.tsx'
import { KeysPanel } from './KeysPanel.tsx'
import type { WorkbenchPart } from './Pane.tsx'
import { QueueRail } from './QueueRail.tsx'
import { SiblingSheet } from './SiblingSheet.tsx'
import type { WordedSupplement } from './SupplementDialog.tsx'
import { UndoPill } from './UndoPill.tsx'
import { PartStrip, PersonStrip } from './WorkbenchStrips.tsx'
import { useBenchColumns } from './bench-columns.tsx'
import type { WordedDecision } from './decide/worded.ts'
import { VersionPicker } from './history.tsx'
import { readRunScope } from './model.ts'
import { useBeside } from './pointer.ts'
import { queuePlaceOf } from './queue-place.ts'
import { useQueueRefresh, useReviewQueueQuery } from './queue.ts'
import { runQueryOf } from './run-scope.ts'
import type { SessionEntry } from './sitting.ts'
import { useDeskKeys } from './use-desk-keys.ts'
import { type DraftReceipt, useDraftSweep } from './use-draft.ts'
import { useFaces } from './use-faces.ts'
import { useLostTurn } from './use-lost-turn.ts'
import { useSitting } from './use-sitting.ts'
import { useWithdrawAsk } from './use-withdraw-ask.tsx'
import type { StagedDecision } from './useDeferredDecision.ts'
import { benchLayout } from './workbench.stylex.ts'

// The workbench: one submission a screen, walked in a run.
//
// Everything said before this round sits on top so it needs no scrolling,
// the filing and its materials follow, and what the question is worth stands
// beside them. Letters choose a decision, ⌘↵ stages it, and for five seconds
// it can be taken back; then it is submitted and the next one is already on
// screen. Sending back and escalating each carry a word, so they open their
// dialog instead of arming silently.

const lg = '@media (min-width: 1024px)'

const styles = stylex.create({
  fill: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  bench: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // Flex, not a two-track grid: with the rail display:none below its width,
  // the content fell into the grid's auto track and the 1fr track sat empty
  // beside it. The rail owns and animates its width as a shrink-0 flex
  // child just as well.
  benchRow: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  benchColumn: {
    display: 'flex',
    minHeight: 0,
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    // No rule of its own along either edge it shares with the shell: the
    // context bar above ends in one, and so does the rail beside it, and a
    // second line against either drew a two-pixel band.
  },
  drillSeat: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  // The same three faces at every width: below lg a snap pager - one whole
  // face per screen - and beside, a three-column grid. Each face keeps its
  // own vertical scroll either way.
  pager: {
    display: {
      default: 'flex',
      [lg]: 'grid',
    },
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    scrollSnapType: {
      default: 'x mandatory',
      [lg]: 'none',
    },
    overflowX: 'auto',
    overflowY: 'hidden',
    overscrollBehaviorX: 'contain',
    scrollbarWidth: 'none',
    // the column handles stand on it
    position: 'relative',
    gridTemplateColumns: {
      default: null,
      // one template with the outline the bench stands in (BenchSkeleton)
      [lg]: benchLayout.columns,
    },
    gridTemplateRows: {
      default: null,
      [lg]: 'minmax(0, 1fr)',
    },
  },
  // centred across the workbench by a row that spans it; the row ignores
  // the pointer so the filing under it stays readable
  undoRow: {
    pointerEvents: 'none',
    position: 'absolute',
    insetInline: 0,
    bottom: {
      default: 144,
      [lg]: 80,
    },
    zIndex: 10,
    display: 'flex',
    justifyContent: 'center',
  },
  undoSeat: {
    pointerEvents: 'auto',
  },
})

export default function ReviewInstancePage() {
  return (
    <>
      {/* a screenful at every width: the parts scroll inside it, never the page */}
      <ScreenFill />
      <BatchScreen title={m.review_detailTab()} size="full" chrome="none" fill>
        {(batch) => <Workbench batch={batch} />}
      </BatchScreen>
    </>
  )
}

function Workbench({ batch }: { batch: BatchDto }) {
  const { instanceId } = usePageRouteParams('instanceId')
  const [runRaw] = usePageQueryState('run')
  const scope = readRunScope(runRaw)
  const query = useApiQuery(assessmentApi)
  const navigate = usePageNavigate()
  const queryClient = useQueryClient()

  // The live channel carries wake-ups, never data: on each one the screen
  // re-reads whichever authorized query the wake-up names. While the channel
  // is down the same queries poll instead - later, but not blind.
  // the list and the rail's count move together, whichever wake-up says so
  const refreshQueue = useQueueRefresh(batch.id)
  const { live } = useBatchLive(batch.id, ({ kinds, stale }) => {
    const round =
      kinds.has('sync') || kinds.has('phase-changed') || kinds.has('review-instance-changed')
    if (round) stale(query.assessment.getReviewInstance.key({ params: { instanceId } }))
    if (round || kinds.has('review-inbox-changed')) refreshQueue(stale)
  })

  // an address that cannot name a round is not asked about at all: the
  // client would refuse to send it, and say so as if the reading had failed
  const addressable = isRecordId(instanceId)
  const detail = useQuery({
    ...query.assessment.getReviewInstance.queryOptions({ params: { instanceId } }),
    enabled: addressable,
    // never zero: `live` proves the browser-to-server hop, not the
    // server-to-database one, and a wake-up lost between them must decay
    // into a late poll rather than a blind screen
    refetchInterval: live ? 60_000 : 15_000,
  })
  const review = detail.data?.review

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  }
  const sitting = useSitting(refresh)
  const startedAt = useRef(Date.now())

  const scopedRequest = {
    ...runQueryOf(scope),
    // Include recent completed acts too, so a previously cached page cannot flash them back.
    exclude: sitting.log.slice(-100).map((entry) => entry.instanceId),
  }
  const inbox = useQuery({
    ...useReviewQueueQuery(batch.id, { ...scopedRequest, focus: instanceId, limit: '20' }),
    refetchInterval: live ? 60_000 : 30_000,
  })
  const remaining = (inbox.data?.items ?? []).filter((row) => !sitting.decided.has(row.instanceId))
  const remainingCount = inbox.data?.total ?? 0
  const total = sitting.handled.length + remainingCount
  const currentIndex = remaining.findIndex((row) => row.instanceId === instanceId)
  const advanceId = inbox.data?.firstId === instanceId ? inbox.data.nextId : inbox.data?.firstId

  const goTo = useCallback(
    (id: string) =>
      navigate('assessment/review-instance', {
        params: { batchId: batch.id, instanceId: id },
        search: runRaw === '' ? {} : { run: runRaw },
      }),
    [navigate, batch.id, runRaw],
  )
  /** out of the run, to the queue as it was left: the same view, question and page */
  const backToQueue = useCallback(
    () =>
      navigate('assessment/batch-reviews', {
        params: { batchId: batch.id },
        search: queuePlaceOf(batch.id),
      }),
    [navigate, batch.id],
  )
  const openTrail = useCallback(() => setTrailOpen(true), [])
  const openVersions = useCallback(() => setVersionsOpen(true), [])

  // Nothing more to do here, and something else waiting.
  //
  // Two ways to end up looking at a filing this sitting already dealt with:
  // deciding the last one in the run, and then work arriving while the done
  // screen was up. Either way the rail no longer holds it, so the screen was
  // showing one filing and the list beside it another. Narrow on purpose -
  // only filings THIS sitting decided - or opening a paused round from the
  // queue's other half would bounce the reader somewhere they did not ask
  // for.
  const settledHere = sitting.decided.has(instanceId)
  const turn = useLostTurn({ instanceId, review, error: detail.error, sitting })
  useEffect(() => {
    if (!settledHere) return
    if (inbox.data?.firstId != null) goTo(inbox.data.firstId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledHere, inbox.data?.firstId])

  // The queue is furniture, not a layer: it stays where it was left, and a
  // reload finds it there, but pressing back should never be about it.
  // who else is waiting comes out from the side when asked for
  const [queueOpen, setQueueOpen] = useState(false)

  // Every decision is an act with its own panel; nothing arms silently.
  const [act, setAct] = useState<DeskAct | null>(null)
  const actionStage = useRef<{ route: 'normal' | 'escalation'; stageId: string } | null>(null)
  const openAct = (next: DeskAct) => {
    if (review === undefined || sitting.isStaged(instanceId)) return
    actionStage.current = { route: review.chain.route, stageId: review.chain.stageId }
    setAct(next)
  }
  const [keysOpen, setKeysOpen] = useState(false)
  const [openSibling, setOpenSibling] = useState<string | null>(null)
  const lingeringSibling = useLingering(openSibling)
  // the pill has to keep its words while it animates out
  const lingeringStaged = useLingering(sitting.pending)
  const [trailOpen, setTrailOpen] = useState(false)
  const withdrawal = useWithdrawAsk(refresh)
  const [versionsOpen, setVersionsOpen] = useState(false)
  // The stacked scroller, held as state rather than a ref: the strip that
  // spies on it mounts in the same commit, and a ref would still be null
  // when its effect first looked.
  const [stack, setStack] = useState<HTMLDivElement | null>(null)
  useDraftSweep()
  const columns = useBenchColumns(stack, {
    flow: m.review_resizeFlow(),
    about: m.review_resizeAbout(),
  })
  const beside = useBeside()
  const faces = useFaces(instanceId, review)
  // beside each other on a desk, none of them is out of sight
  const unseen = beside ? [] : [...faces.unread]
  useEffect(() => setOpenSibling(null), [instanceId])
  useEffect(() => {
    if (
      openSibling !== null &&
      review !== undefined &&
      !(review.context?.siblings ?? []).some((one) => one.entryId === openSibling)
    )
      setOpenSibling(null)
  }, [openSibling, review])
  const partGo = useRef<((part: WorkbenchPart) => void) | null>(null)
  // Which earlier version the filing is read against; null is not comparing.
  // On by default: a resubmission is read for what changed in it, and having
  // to ask for that every time made the question "did they fix it" cost a
  // keystroke on every filing in the run.
  const [comparing, setComparing] = useState<string | null>('previous')
  // whether something over the workbench owns the keyboard (use-desk-keys.ts)
  const overlaid = useRef(false)
  overlaid.current = act !== null || trailOpen || versionsOpen || openSibling !== null || queueOpen

  /**
   * Log what was just staged and put the next filing on screen.
   *
   * Every disposition ends the reviewer's turn on this one - a decision, and
   * asking for material just as much - so every one of them moves on. Leaving
   * the ask on screen meant walking back to the queue to find the next.
   */
  const stageAndAdvance = (
    staged: StagedDecision,
    decision: SessionEntry['decision'],
    itemTitle: string,
    receipt?: Promise<DraftReceipt | null>,
  ) => {
    if (sitting.isStaged(instanceId)) return
    sitting.stage(staged, { decision, itemTitle }, receipt)
    setAct(null)
    if (advanceId != null) goTo(advanceId)
  }

  /** asking for more material, through the same window everything else uses */
  const stageSupplement = (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => {
    if (review === undefined || turn.lost || actionStage.current === null) return
    sitting.letGo(instanceId)
    stageAndAdvance(
      {
        kind: 'supplement',
        instanceId,
        participantName: review.participantName,
        payload: { ...worded, expectedStage: actionStage.current },
      },
      'supplement',
      review.itemTitle,
      receipt,
    )
  }

  /** stage a round-moving decision, log it, and put the next one on screen */
  const stageDecision = (
    decision: 'approve' | 'reject' | 'escalate',
    worded?: WordedDecision,
    receipt?: Promise<DraftReceipt | null>,
  ) => {
    if (review === undefined || turn.lost || actionStage.current === null) return
    sitting.letGo(instanceId)
    const staged: StagedDecision = {
      kind: 'decision',
      instanceId,
      decision,
      participantName: review.participantName,
      payload: {
        decision,
        expectedStage: actionStage.current,
        ...(worded?.reasonId !== undefined ? { reasonId: worded.reasonId } : {}),
        // an approval's opinion is optional, and an empty box means none
        ...(worded !== undefined && worded.comment !== '' ? { comment: worded.comment } : {}),
        ...(worded?.suggestedPayload !== undefined
          ? { suggestedPayload: worded.suggestedPayload }
          : {}),
        ...(worded?.recognition !== undefined ? { recognition: worded.recognition } : {}),
      },
    }
    stageAndAdvance(staged, decision, review.itemTitle, receipt)
  }

  const may = (one: DeskAct) =>
    !settledHere && !turn.lost && review?.actions[one].state === 'available'

  const undoStaged = () => {
    const staged = sitting.takeBack()
    if (staged !== null) goTo(staged.instanceId)
  }

  const move = (step: 1 | -1) => {
    const next = step === 1 ? inbox.data?.nextId : inbox.data?.previousId
    if (next != null) goTo(next)
  }

  useDeskKeys({
    overlaid,
    undo: undoStaged,
    act: (one) => {
      if (may(one)) openAct(one)
    },
    sibling: (nth) => {
      const other = (review?.context?.siblings ?? [])[nth - 1]
      if (other !== undefined) setOpenSibling(other.entryId)
    },
    move,
    queue: () => setQueueOpen(true),
    compare: () => setComparing((current) => (current === null ? 'previous' : null)),
    versions: openVersions,
    trail: openTrail,
    keys: (what) => setKeysOpen((open) => what === 'toggle' && !open),
  })

  // over only when this sitting decided something: an already-closed round
  // opened from elsewhere is a page to read, not a run to finish
  const done = inbox.data?.total === 0 && sitting.log.length > 0 && !inbox.isPending
  const bar =
    !done && !settledHere && !turn.lost && review !== undefined && review.capabilities.canDecide
  // The bar at the bottom is where this screen is acted on, so the shell's
  // own floating control stands down for as long as it is up. The way back
  // to the queue is the key at the left of the header instead - and where
  // there is no bar (a round already closed, the screen that ends a run),
  // the foot goes back to the shell rather than leaving a phone with
  // neither.
  //
  // Hold the shell's mobile foot while the review is still resolving. An
  // actionable review replaces it with the decision bar; waiting for the
  // response before claiming made the shell control flash for one frame.
  // Said in the html, so the shell's own bar is stood down from the first
  // frame of a page a server drew.
  const footClaimed = bar || (addressable && review === undefined && detail.isPending)

  // The round the address names is not there, not this reader's, or could
  // not be read before anything was shown: said in the room the workbench
  // would have taken, with the way back to the queue as it was left. A
  // round this sitting decided stops being this reviewer's to read the
  // moment the decision lands, and one lost mid-thought keeps its
  // workbench; neither is a failure to show here.
  const failed = useLoadFailure()
  const reviewAbsence = {
    missing: ['ASSESSMENT_REVIEW_NOT_FOUND'],
    copy: {
      missing: { title: m.review_missingTitle(), description: m.review_missingHint() },
    },
  }
  const failure = !addressable
    ? failed.missing(reviewAbsence)
    : settledHere || turn.lost
      ? null
      : failed.subject(detail, reviewAbsence)
  if (failure !== null) {
    return (
      <div data-testid="review-failure" data-state={failure.kind} {...stylex.props(styles.fill)}>
        <LoadFailure
          size="section"
          failure={failure}
          retrying={detail.isFetching}
          onRetry={() => void detail.refetch()}
          back={{
            page: 'assessment/batch-reviews',
            params: { batchId: batch.id },
            search: queuePlaceOf(batch.id),
            label: m.review_backToQueue(),
          }}
        />
      </div>
    )
  }

  return (
    <AttachmentScope
      files={review?.files}
      context={review === undefined ? undefined : ReviewFiles.at({ instanceId: review.id })}
    >
      <>
        <ScreenFoot holding={footClaimed} />
        <AsyncSection
          pending={inbox.isPending && detail.isPending}
          loadingLabel={commonMessages.state_loading()}
          retryLabel={commonMessages.action_retry()}
          onRetry={() => {
            void inbox.refetch()
            void detail.refetch()
          }}
          skeleton={<BenchSkeleton />}
          xstyle={styles.fill}
        >
          {/* Given its height by the shell rather than measuring the window for
          one. Measuring was wrong in both directions: taken while the pane
          was scrolled it read too tall, and the workbench grew the scrollbar
          it is built not to need; taken before the bands above it settled it
          read too short, and left a screenful of nothing under the decision
          bar. Every ancestor up to the shell's main is a flex column, so
          filling what is left needs no arithmetic and nothing to keep in
          step.

          A screenful at every width, narrow included: the parts stack into
          one scroller between the header and the bar, rather than the page
          growing and the decision going off the bottom of it. On a phone
          that is the whole point - what is being decided scrolls, and what
          decides it stays under the thumb. */}
          <div {...stylex.props(styles.bench)}>
            {/* Flex, not a two-track grid: with the rail display:none below its
            width, the content fell into the grid's `auto` track and the 1fr
            track sat empty beside it - the whole workbench at half width,
            found as a left-leaning done screen. The rail owns and animates
            its width as a shrink-0 flex child just as well. */}
            <div {...stylex.props(styles.benchRow)}>
              <QueueRail
                batchId={batch.id}
                request={scopedRequest}
                rows={remaining}
                currentId={instanceId}
                remainingCount={remainingCount}
                open={queueOpen}
                onToggle={() => setQueueOpen(false)}
                onOpen={goTo}
                onBack={backToQueue}
              />
              <div
                data-review-route={review?.chain.route ?? 'normal'}
                {...stylex.props(styles.benchColumn)}
              >
                {done ? (
                  <DoneScreen
                    batchId={batch.id}
                    onBack={backToQueue}
                    log={sitting.handled}
                    startedAt={startedAt.current}
                    exclude={scopedRequest.exclude}
                    filters={scope.filters}
                  />
                ) : review === undefined ? (
                  <BenchSkeleton />
                ) : (
                  <>
                    <PersonStrip
                      review={review}
                      // which of the whole sitting this is, the ones already
                      // dealt with counted in; a round opened from outside the
                      // run is no place in it
                      run={
                        currentIndex === -1
                          ? null
                          : {
                              at:
                                sitting.handled.length +
                                ((inbox.data?.page ?? 1) - 1) * (inbox.data?.pageSize ?? 20) +
                                currentIndex +
                                1,
                              total,
                              done: sitting.handled.length,
                            }
                      }
                      canPrev={inbox.data?.previousId != null}
                      canNext={inbox.data?.nextId != null}
                      onMove={move}
                      onBack={backToQueue}
                      onQueue={() => setQueueOpen(true)}
                      onKeys={() => setKeysOpen((open) => !open)}
                    />
                    {!turn.lost && <ReadOnlyNotice review={review} />}
                    {turn.lost && (
                      <LostTurnNotice
                        outcome={review.outcome}
                        because={turn.because()}
                        onNext={advanceId == null ? undefined : () => goTo(advanceId)}
                        onQueue={backToQueue}
                      />
                    )}
                    {/* Three columns on a wide screen: what has been said, what
                    was filed, and the terms it is judged under. The filing is
                    the widest and the only one that scrolls far; the other
                    two are meant to be taken in at a glance while working
                    down it. Stacked below that, in the same reading order. */}
                    <PartStrip
                      pager={stack}
                      round={review.roundNo}
                      revision={review.revision.revisionNo}
                      drillKey={instanceId}
                      attention={faces.unread}
                      onReading={faces.see}
                      bind={(go) => {
                        partGo.current = go
                      }}
                    />
                    <Drill
                      move="next"
                      drillKey={instanceId}
                      className={stylex.props(styles.drillSeat).className}
                    >
                      {/* The same three faces at every width. Beside each other
                      on a desk; below lg a snap pager - one whole face per
                      screen, the filing in the middle and first - because
                      three long blocks in one vertical scroller had no
                      focal point at all. Each face keeps its own vertical
                      scroll either way, so leaving and returning finds a
                      reading where it was left. */}
                      <div ref={setStack} {...stylex.props(styles.pager)} style={columns.vars}>
                        <FlowColumn review={review} onTrail={openTrail} lifted={!beside} />
                        <FilingColumn
                          review={review}
                          comparing={comparing}
                          onCompare={setComparing}
                          onVersions={openVersions}
                          onPart={(part) => partGo.current?.(part)}
                        />
                        <ContextRail review={review} onOpenSibling={setOpenSibling} />
                        {columns.handles}
                      </div>
                    </Drill>
                    {bar && <DecisionBar review={review} onDialog={openAct} />}
                    {review.state === 'awaiting_supplement' && (
                      <AwaitingFoot
                        review={review}
                        withdrawing={withdrawal.pending}
                        onWithdraw={withdrawal.ask}
                      />
                    )}
                    {review.state === 'completed' && review.outcome !== null && (
                      <OutcomeFoot outcome={review.outcome} />
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Centred across the workbench, by a row that spans it rather than
            by a transform: the pill's own entrance animates one, and an
            inline transform beats a class every time. It used to be pushed
            off the queue rail by a hard-coded 16rem, which put it wherever
            that rail happened to be - and off the screen when it was not
            there at all. The row ignores the pointer so the filing under it
            stays readable. */}
            <div {...stylex.props(styles.undoRow)}>
              <Appear
                show={sitting.pending !== null}
                className={stylex.props(styles.undoSeat).className}
              >
                {lingeringStaged !== null && (
                  <UndoPill
                    staged={lingeringStaged}
                    deadline={sitting.deadline}
                    onUndo={undoStaged}
                  />
                )}
              </Appear>
            </div>
            {keysOpen && <KeysPanel onClose={() => setKeysOpen(false)} />}
            {review !== undefined && (
              <SiblingSheet
                open={openSibling !== null}
                instanceId={instanceId}
                itemTitle={review.itemTitle}
                entryId={
                  (review.context?.siblings ?? []).some((one) => one.entryId === lingeringSibling)
                    ? lingeringSibling
                    : null
                }
                onClose={() => setOpenSibling(null)}
              />
            )}
            {review !== undefined && (
              <>
                {/* the same account the person who filed reads, told the same
                way: one claim has one story, and a reviewer reading a
                different rendering of it is reading a different thing */}
                <EntryHistory
                  open={trailOpen}
                  entryId={review.entryId}
                  itemTitle={review.itemTitle}
                  subject={review.participantName}
                  onClose={() => setTrailOpen(false)}
                />
                <VersionPicker
                  open={versionsOpen}
                  entryId={review.entryId}
                  judgedRevisionNo={review.revision.revisionNo}
                  comparingId={comparing}
                  participantName={review.participantName}
                  itemTitle={review.itemTitle}
                  onPick={(revisionId) => {
                    setComparing(revisionId)
                    setVersionsOpen(false)
                  }}
                  onClose={() => setVersionsOpen(false)}
                />
              </>
            )}

            {review !== undefined && (
              <DeskDialogs
                act={act}
                review={review}
                stage={actionStage.current}
                reasons={batch.reviewReasons}
                response={batch.response}
                sitting={sitting}
                caution={
                  unseen.length === 0 ? undefined : (
                    <DecisionCaution
                      faces={unseen}
                      onGo={(face) => {
                        setAct(null)
                        partGo.current?.(face)
                      }}
                    />
                  )
                }
                onClose={() => setAct(null)}
                onDecide={stageDecision}
                onAsk={stageSupplement}
              />
            )}
            {withdrawal.dialog}
          </div>
        </AsyncSection>
      </>
    </AttachmentScope>
  )
}
