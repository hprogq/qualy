'use client'

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { type QueryKey, useQueryClient } from '@tanstack/react-query'
import {
  isRecordId,
  LoadFailure,
  ScreenFill,
  ScreenFoot,
  useApi,
  useApiQuery,
  useLoadFailure,
  usePageNavigate,
  usePageQueryState,
  useRunApi,
  usePageRouteParams,
  useSlotsAhead,
} from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AtWidth } from '@qualy/ui/at-width'
import { Appear } from '@qualy/ui/reveal'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useLingering } from '@qualy/ui/use-lingering'
import { assessmentApi } from '../api.ts'
import { BatchScreen } from '../batch/BatchScreen.tsx'
import { useNow } from '../batch/use-now.ts'
import { titleOf } from '../claims/words.ts'
import { useBatchLive } from '../live.ts'
import type { BatchDto } from '../phase/model.ts'
import type { WordedSupplement } from './bench/AskWindow.tsx'
import { Bench, type BenchHeading, type BenchSide } from './bench/Bench.tsx'
import { BenchHead } from './bench/BenchHead.tsx'
import { BenchSkeleton, BenchTitleOutline } from './bench/BenchSkeleton.tsx'
import { EndScreen } from './bench/EndScreen.tsx'
import { HandHead } from './bench/HandHead.tsx'
import { LostNotice } from './bench/LostNotice.tsx'
import { QueueList } from './bench/QueueList.tsx'
import { UndoPill } from './bench/UndoPill.tsx'
import { usePathOf } from './bench/use-path.ts'
import { useRun } from './bench/use-run.ts'
import { usePaperLook } from './bench/use-paper-look.ts'
import { useSpot } from './bench/use-spot.ts'
import { askedKey, openingValues, previewKey } from './decide/opening.ts'
import type { WordedDecision } from './decide/worded.ts'
import { reviewPieceSlot } from '../../surfaces.ts'
import type { ReviewDto } from './dto.ts'
import { listOf } from './desk/run.ts'
import { useDeskRefresh } from './desk/use-desk.ts'
import { useTimetable } from './desk/window.ts'
import type { SessionEntry } from './sitting.ts'
import { type DraftReceipt, useDraftSweep } from './use-draft.ts'
import { useLostTurn } from './use-lost-turn.ts'
import { useSitting } from './use-sitting.ts'
import { useTakeBack } from './use-take-back.tsx'
import type { StagedDecision } from './useDeferredDecision.ts'
import * as m from '#messages'

// Judging a claim, one after another through the run that was begun.
//
// The page has the window to itself: a claim, its papers and what it is read
// against fill it (bench/Bench.tsx). A letter opens the window a decision is
// said in, ⌘↵ in that window decides, and for five seconds after that it can
// be taken back, while the next claim is already on the bench.

const styles = stylex.create({
  desk: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    // the parts go by the room the bench has, which the assistant may share
    containerType: 'inline-size',
    containerName: 'bench',
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    color: tokens.foreground,
    backgroundColor: tokens.surface,
  },
  // over the foot, in the middle; the claim under it stays readable and in reach
  undo: {
    position: 'absolute',
    zIndex: 7,
    insetInline: { default: 16, [breakpoints.phone]: layout.pageGutter },
    insetBlockEnd: { default: 78, [breakpoints.phone]: 130 },
    display: 'flex',
    justifyContent: 'center',
    pointerEvents: 'none',
  },
  undoSeat: { maxWidth: '100%', pointerEvents: 'auto' },
})

export default function ReviewInstancePage() {
  return (
    <>
      {/* a screenful at every width: its parts scroll, never the page */}
      <ScreenFill />
      <BatchScreen title={m.review_detailTab()} chrome="none" requires="review">
        {(batch) => <Desk batch={batch} />}
      </BatchScreen>
    </>
  )
}

/** what happened while the page was open that the reader did not do */
const useMoved = (seat: string, instanceId: string, deciding: boolean) => {
  const was = useRef({ seat, instanceId, deciding })
  useEffect(() => {
    const before = was.current
    was.current = { seat, instanceId, deciding }
    if (before.instanceId === instanceId && before.seat !== '' && before.seat !== seat)
      if (before.deciding && deciding) toast.info(m.bench_moved())
  }, [seat, instanceId, deciding])
}

function Desk({ batch }: { batch: BatchDto }) {
  const { instanceId } = usePageRouteParams('instanceId')
  const [said] = usePageQueryState('run')
  const query = useApiQuery(assessmentApi)
  const queryClient = useQueryClient()
  const api = useApi(assessmentApi)
  const runApi = useRunApi()
  const navigate = usePageNavigate()
  const now = useNow()

  const [basisChanges, setBasisChanges] = useState(0)
  // The channel carries wake-ups and never data: on each, whatever it names
  // is read again. While it is down the same reads go by the clock.
  const stands = useDeskRefresh(batch.id)
  const refresh = (stale: (key: QueryKey) => void) => {
    stale(query.assessment.getReviewInstance.key({ params: { instanceId } }))
    stale(query.assessment.listOtherClaims.key({ params: { instanceId }, query: {} }))
    if (review !== undefined)
      stale(query.assessment.getEntryHistory.key({ params: { entryId: review.entryId } }))
    stands(stale)
  }
  const { live } = useBatchLive(batch.id, ({ kinds, stale }) => {
    const round = ['sync', 'phase-changed', 'review-instance-changed'] as const
    if (round.some((kind) => kinds.has(kind))) refresh(stale)
    else if (kinds.has('review-inbox-changed')) stands(stale)
    if (kinds.has('sync') || kinds.has('advice-changed'))
      stale(query.assessment.getReviewAdvice.key({ params: { instanceId } }))
    // whoever keeps it is told, and reads its own again
    if (kinds.has('sync') || kinds.has('basis-changed')) setBasisChanges((many) => many + 1)
  })

  // an address that cannot name a round is not asked about: the client would
  // refuse to send it, and say so as if the reading had failed
  const addressable = isRecordId(instanceId)
  const detail = useQuery({
    ...query.assessment.getReviewInstance.queryOptions({ params: { instanceId } }),
    enabled: addressable,
    // never without a poll: `live` proves the hop from here to the server,
    // not the one behind it, and a wake-up lost between them must decay into
    // a late look rather than a page that stands still
    refetchInterval: live ? 60_000 : 15_000,
  })
  const review = detail.data?.review
  const again = () => void queryClient.invalidateQueries({ queryKey: query.assessment.key() })
  const sitting = useSitting(again)
  const run = useRun({ batchId: batch.id, said, instanceId, sitting, live })
  const began = useRef(Date.now())
  const timetable = useTimetable(batch.id)
  const takeBack = useTakeBack(again)
  const path = usePathOf(batch.id, review?.itemId)
  const atStart = useSpot('start')
  const atEnd = useSpot('end')
  const { look, setLook, zoom } = usePaperLook()
  const [listed, setListed] = useState<'queue' | 'keys' | null>(null)
  useDraftSweep()
  useSlotsAhead(reviewPieceSlot)

  const goTo = useCallback(
    (id: string) =>
      navigate('assessment/review-instance', {
        params: { batchId: batch.id, instanceId: id },
        search: said === '' ? {} : { run: said },
      }),
    [navigate, batch.id, said],
  )
  /** out of the run, to the list as it was left */
  const goBack = useCallback(
    (search: Record<string, string> = listOf(said)) =>
      navigate('assessment/batch-reviews', { params: { batchId: batch.id }, search }),
    [navigate, batch.id, said],
  )

  // The claim after this one is read while this one is judged, and is there
  // the moment it is its turn.
  const { onwards } = run
  const ready = review !== undefined
  useEffect(() => {
    if (!ready || onwards === null) return
    const timer = setTimeout(() => {
      const params = { instanceId: onwards }
      const claim = query.assessment.getReviewInstance.queryOptions({ params })
      void queryClient.prefetchQuery({ ...claim, staleTime: 30_000 }).then(() => {
        const next = queryClient.getQueryData<{ readonly review: ReviewDto }>(
          claim.queryKey,
        )?.review
        const values = next?.capabilities.canDecide === true ? openingValues(next) : null
        if (values === null) return
        // and what it comes to, which stands there with it
        void queryClient.prefetchQuery({
          queryKey: previewKey(onwards, askedKey(values)),
          queryFn: () =>
            runApi(api.assessment.previewDetermination({ params, payload: { values } })),
          staleTime: 60_000,
        })
        void queryClient.prefetchQuery({
          ...query.assessment.getReviewRule.queryOptions({ params }),
          staleTime: 60_000,
        })
        // with its hints, so that they stand there and do not come after it
        void queryClient.prefetchQuery({
          ...query.assessment.getReviewAdvice.queryOptions({ params }),
          staleTime: 10_000,
        })
      })
    }, 400)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, onwards])

  // A claim this sitting has dealt with has nothing more to do here. Where it
  // was the last of the run and something else has come since, the run goes on
  // to that - only from such a claim, or one opened from elsewhere would be
  // taken from under its reader.
  const settledHere = sitting.decided.has(instanceId)
  const turn = useLostTurn({ instanceId, review, error: detail.error, sitting })
  useEffect(() => {
    if (settledHere && onwards !== null) goTo(onwards)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settledHere, onwards])

  const deciding = review?.capabilities.canDecide === true
  // Everything written about a claim is about the step it stands at: at
  // another step, or before a sitting that has settled its text, it begins
  // again.
  const seat =
    review === undefined
      ? ''
      : [
          review.id,
          review.chain.route,
          review.chain.stageId,
          review.recognitionForm?.locked?.hash ?? '',
        ].join(':')
  useMoved(seat, instanceId, deciding)

  // whoever hears the page is taken to the next claim's name
  const first = useRef(true)
  useEffect(() => {
    if (seat === '') return
    if (first.current) {
      first.current = false
      return
    }
    const names = [...document.querySelectorAll<HTMLElement>('[data-testid="bench-title"]')]
    names.find((name) => name.offsetParent !== null)?.focus({ preventScroll: true })
  }, [seat])

  /** the claim leaves the desk, whichever way it does, and the next is put on it */
  const send = (
    staged: StagedDecision,
    decision: SessionEntry['decision'],
    receipt?: Promise<DraftReceipt | null>,
  ) => {
    if (review === undefined || turn.lost || sitting.isStaged(instanceId)) return
    sitting.letGo(instanceId)
    sitting.stage(staged, { decision, itemTitle: review.itemTitle }, receipt)
    if (onwards !== null) goTo(onwards)
  }
  const decide = (
    decision: 'approve' | 'reject' | 'escalate',
    worded: WordedDecision,
    receipt?: Promise<DraftReceipt | null>,
  ) => {
    if (review === undefined) return
    send(
      {
        kind: 'decision',
        instanceId,
        decision,
        participantName: review.participantName,
        payload: {
          decision,
          expectedStage: { route: review.chain.route, stageId: review.chain.stageId },
          ...(worded.reasonId === undefined ? {} : { reasonId: worded.reasonId }),
          // a word with an approval is optional, and an empty box means none
          ...(worded.comment === '' ? {} : { comment: worded.comment }),
          ...(worded.suggestedPayload === undefined
            ? {}
            : { suggestedPayload: worded.suggestedPayload }),
          ...(worded.recognition === undefined ? {} : { recognition: worded.recognition }),
        },
      },
      decision,
      receipt,
    )
  }
  const ask = (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => {
    if (review === undefined) return
    send(
      {
        kind: 'supplement',
        instanceId,
        participantName: review.participantName,
        payload: {
          ...worded,
          expectedStage: { route: review.chain.route, stageId: review.chain.stageId },
        },
      },
      'supplement',
      receipt,
    )
  }
  const undo = () => {
    const taken = sitting.takeBack()
    if (taken !== null) goTo(taken.instanceId)
    return taken !== null
  }
  const way = useRef<1 | -1>(1)
  const move = (step: 1 | -1) => {
    const next = step === 1 ? run.after : run.before
    if (next === null) return
    way.current = step
    goTo(next)
  }

  // the pill keeps its words while it goes
  const staged = useLingering(sitting.pending)
  const ended = useRef<number | null>(null)
  if (!run.done) ended.current = null
  else ended.current ??= Date.now()

  // The round the address names is not there, not this reader's, or could not
  // be read: said in the room the bench would have taken, with the shell
  // around it again. One this sitting decided stops being its reader's to
  // read, and one lost mid-thought keeps its bench: neither failed.
  const failed = useLoadFailure()
  const absence = {
    missing: ['ASSESSMENT_REVIEW_NOT_FOUND'],
    copy: { missing: { title: m.review_missingTitle(), description: m.review_missingHint() } },
  }
  const failure = !addressable
    ? failed.missing(absence)
    : settledHere || turn.lost || run.done
      ? null
      : failed.subject(detail, absence)
  if (failure !== null)
    return (
      <div data-testid="review-failure" data-state={failure.kind} {...stylex.props(styles.desk)}>
        <LoadFailure
          size="section"
          failure={failure}
          retrying={detail.isFetching}
          onRetry={() => void detail.refetch()}
          back={{
            page: 'assessment/batch-reviews',
            params: { batchId: batch.id },
            search: listOf(said),
            label: m.bench_endBack(),
          }}
        />
      </div>
    )

  const decisions = sitting.handled.map((one) => one.decision)
  const handHead = (
    <HandHead
      run={run.done ? null : run.place}
      handled={decisions}
      onBack={() => goBack()}
      onMove={move}
    />
  )
  const deskHead = (side: BenchSide | undefined, claim?: BenchHeading) => (
    <BenchHead
      claim={claim?.title ?? <BenchTitleOutline />}
      waits={claim?.waits}
      run={run.done ? null : run.place}
      handled={decisions}
      side={side}
      listed={listed}
      queue={
        <QueueList
          rows={run.rows}
          currentId={instanceId}
          left={run.left}
          now={now}
          onOpen={(id) => {
            setListed(null)
            goTo(id)
          }}
        />
      }
      onListed={setListed}
      onBack={() => goBack()}
      onMove={move}
    />
  )
  const bothHeads = (
    <>
      <AtWidth from={768}>{deskHead(undefined)}</AtWidth>
      <AtWidth below={768}>{handHead}</AtWidth>
    </>
  )
  const notice: ReactNode = turn.lost ? (
    <LostNotice
      outcome={review?.outcome ?? null}
      because={turn.because()}
      onNext={onwards === null ? undefined : () => goTo(onwards)}
      onBack={() => goBack()}
    />
  ) : null
  return (
    <section
      data-bench=""
      data-testid="bench"
      aria-label={m.review_detailTab()}
      {...stylex.props(styles.desk)}
    >
      <ScreenFill cover />
      <ScreenFoot holding />
      {run.done ? (
        <>
          {bothHeads}
          <EndScreen
            batchId={batch.id}
            log={sitting.handled}
            spent={(ended.current ?? Date.now()) - began.current}
            onRecord={() => goBack({ view: 'done', when: 'today' })}
            onBack={() => goBack()}
          />
        </>
      ) : review === undefined ? (
        <>
          {bothHeads}
          <BenchSkeleton />
        </>
      ) : (
        <Bench
          key={seat}
          batch={batch}
          review={review}
          window={timetable.window}
          resubmits={timetable.takes(review.itemId)}
          now={now}
          basisChanges={basisChanges}
          live={live}
          handled={decisions}
          sitting={sitting}
          way={way.current}
          look={look}
          onLook={setLook}
          zoom={zoom}
          spots={{ start: atStart, end: atEnd }}
          shut={settledHere || turn.lost}
          notice={notice}
          listed={listed}
          onListed={setListed}
          onMove={move}
          onUndo={undo}
          onWithdraw={(requestId) =>
            takeBack.ask({
              requestId,
              participantName: review.participantName,
              called: titleOf(review.name, review.itemTitle),
            })
          }
          onDecide={decide}
          onAsk={ask}
          path={path}
          head={(side, claim) => (side === null ? handHead : deskHead(side, claim))}
        />
      )}
      <div {...stylex.props(styles.undo)}>
        <Appear show={sitting.pending !== null} className={stylex.props(styles.undoSeat).className}>
          {staged !== null && (
            <UndoPill staged={staged} deadline={sitting.deadline} onUndo={() => void undo()} />
          )}
        </Appear>
      </div>
      {takeBack.dialog}
    </section>
  )
}
