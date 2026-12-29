import { type ReactNode, useEffect, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { Button } from '@qualy/ui/button'
import { ColumnHandle } from '@qualy/ui/column-handle'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { EntryFiles, ReviewFiles } from '../../../attachment/contexts.ts'
import { titleOf } from '../../claims/words.ts'
import { calledOf } from './called.ts'
import { responseRuleOf } from '../../deadline/rule.ts'
import { AttachmentScope } from '../../entry/AttachmentScope.tsx'
import type { BatchDto } from '../../phase/model.ts'
import type { WordedDecision } from '../decide/worded.ts'
import type { ReviewDto } from '../dto.ts'
import type { ReviewWindow } from '../review-window.ts'
import type { Sitting } from '../use-sitting.ts'
import type { DraftReceipt } from '../use-draft.ts'
import { END_OF, whyNot } from './acts.ts'
import { AskWindow, type WordedSupplement } from './AskWindow.tsx'
import { BasisTab } from './BasisTab.tsx'
import { ActFoot, SaidFoot } from './BenchFoot.tsx'
import type { Decided } from './decided.ts'
import { ClaimTitle, ClaimWaits } from './ClaimHead.tsx'
import { CourseTab } from './CourseTab.tsx'
import { FiledTable, OldFiles, Worth } from './FiledColumn.tsx'
import { FiledHead } from './FiledHead.tsx'
import { Hand } from './Hand.tsx'
import { HintWalk } from './HintWalk.tsx'
import { type PaperLook, Middle } from './Middle.tsx'
import type { PaperZoom } from './paper-zoom.ts'
import { OthersTab } from './OthersTab.tsx'
import { PaperKey } from './PaperPane.tsx'
import { PassWindow } from './PassWindow.tsx'
import { quotesOf } from './hint-words.ts'
import { RaiseWindow } from './RaiseWindow.tsx'
import { RefuseWindow } from './RefuseWindow.tsx'
import { scrollPapers, showPaper } from './show-paper.ts'
import { SIDE_FACES } from './side.ts'
import { SideColumn } from './SideColumn.tsx'
import { useArrival } from './use-arrival.ts'
import { type OpenClaim, useClaim } from './use-claim.ts'
import { useBenchKeys } from './use-bench-keys.ts'
import { useStandingWords } from './use-standing.ts'
import { WholeHints } from './WholeHints.tsx'
import type { WindowEnd, WindowSpot } from './use-spot.ts'
import type { BenchRow } from './rows.ts'
import { bench, columns } from './widths.stylex.ts'
import * as m from '#messages'

// The bench itself, with one claim on it: what was filed and what it is
// determined as on the left, its papers in the middle, what it is read
// against on the right, and the four ways it may leave at the foot. In the
// hand the same things take turns (Hand.tsx).

const styles = stylex.create({
  body: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  filed: {
    boxSizing: 'border-box',
    width: columns.filed,
    minWidth: 320,
    maxWidth: {
      default: `calc(100% - ${columns.side} - ${columns.papers})`,
      [bench.narrow]: `calc(100% - ${columns.papers})`,
    },
    display: 'flex',
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    containerType: 'inline-size',
    containerName: 'filed',
  },
  fields: {
    boxSizing: 'border-box',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowY: 'auto',
    // what stands over it stays where it is: nothing in here bounces
    overscrollBehavior: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    // reached by a press, for the arrows to scroll it, and by no key
    outline: 'none',
  },
  // nothing came with it: the claim has the room of its papers as well
  filedAlone: { width: 'auto', maxWidth: 'none', flexGrow: 1, flexShrink: 1, flexBasis: '0%' },
  measure: { maxWidth: 780 },
  // the rules lie over the papers there, at a width of their own
  beside: { display: { default: 'block', [bench.narrow]: 'none' } },
  shared: {
    display: 'block',
    marginBlockStart: 2,
    padding: 0,
    fontSize: 12.5,
    lineHeight: '18px',
    textAlign: 'start',
    color: tokens.warningForeground,
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.warningForeground} 35%, transparent)`,
    textUnderlineOffset: 3,
    cursor: 'pointer',
  },
})

/** the key that brings the rules out where they have no place of their own */
export interface BenchSide {
  readonly name: string
  readonly open: boolean
  readonly turn: () => void
}

/** which claim it is, as the bar over it says it */
export interface BenchHeading {
  readonly title: ReactNode
  readonly waits: ReactNode
}

/** the way through the run the claim stands in */
export interface BenchRun {
  readonly at: number
  readonly total: number
  readonly before: boolean
  readonly after: boolean
}

export interface BenchProps {
  readonly batch: BatchDto
  readonly review: ReviewDto
  readonly window: ReviewWindow
  /** what is not passed can be put right and handed in again now */
  readonly resubmits: boolean
  readonly now: number
  /** another number each time what the round is judged by was changed */
  readonly basisChanges: number
  /** the page is woken when something changes, and need not ask */
  readonly live: boolean
  /** what was decided in this sitting, in the order it was */
  readonly handled: readonly Decided[]
  readonly sitting: Sitting
  /** which way it came along the run */
  readonly way: 1 | -1
  readonly look: PaperLook
  readonly onLook: (look: PaperLook) => void
  readonly zoom: PaperZoom
  readonly spots: Readonly<Record<WindowEnd, WindowSpot>>
  /** nothing may be decided any more: it was dealt with here, or was lost */
  readonly shut: boolean
  /** what stands over the claim while something has happened to it */
  readonly notice: ReactNode
  /** which list of the head hangs open, and the claims of the run in it */
  readonly listed: 'queue' | 'keys' | null
  readonly onListed: (listed: 'queue' | 'keys' | null) => void
  readonly onMove: (step: 1 | -1) => void
  readonly onUndo: () => boolean
  readonly onWithdraw: (requestId: string) => void
  readonly onDecide: (
    decision: 'approve' | 'reject' | 'escalate',
    worded: WordedDecision,
    receipt?: Promise<DraftReceipt | null>,
  ) => void
  readonly onAsk: (worded: WordedSupplement, receipt?: Promise<DraftReceipt | null>) => void
  /** the groups its question stands in, and the question */
  readonly path: string
  /** draws the bar over the claim; without a side it is the one for the hand */
  readonly head: (side: BenchSide | null, claim?: BenchHeading) => ReactNode
}

/** the window of the act that is open */
function ActWindow({ claim, ...props }: { claim: OpenClaim } & BenchProps) {
  const { batch, review, sitting, spots, resubmits, onDecide, onAsk } = props
  const { reject, escalate } = batch.reviewReasons
  const quotes = quotesOf(claim.hints, claim.rows)
  const shared = {
    review,
    spot: spots[claim.act === null ? 'end' : END_OF[claim.act]],
    about: m.bench_about({
      who: review.participantName,
      title: titleOf(review.name, review.itemTitle),
    }),
    onClose: () => claim.openAct(null),
  }
  switch (claim.act) {
    case 'approve':
      return (
        <PassWindow
          {...shared}
          passing={claim.passing}
          onConfirm={() => {
            const { decision, receipt } = claim.passing.worded()
            onDecide('approve', decision, receipt)
          }}
        />
      )
    case 'reject':
      return (
        <RefuseWindow
          key={claim.refusal === null ? 'own' : 'filled'}
          {...shared}
          reasons={reject}
          held={claim.refusal ?? sitting.heldDecision(review.id, 'reject')}
          resubmits={resubmits}
          quotes={quotes}
          onConfirm={(decision, receipt) => onDecide('reject', decision, receipt)}
        />
      )
    case 'escalate':
      return (
        <RaiseWindow
          {...shared}
          reasons={escalate}
          held={sitting.heldDecision(review.id, 'escalate')}
          quotes={quotes}
          onConfirm={(decision) => onDecide('escalate', decision)}
        />
      )
    case 'supplement':
      return (
        <AskWindow
          {...shared}
          rule={responseRuleOf(batch)}
          held={sitting.heldAsk(review.id)}
          quotes={quotes}
          onConfirm={onAsk}
        />
      )
    default:
      return null
  }
}

/** the foot: the four ways it may go, or why none of them is the reader's */
function Foot({ claim, ...props }: { claim: OpenClaim } & BenchProps) {
  const { review, window, shut, onWithdraw } = props
  const standing = useStandingWords(review, window)
  if (!shut && review.capabilities.canDecide)
    return (
      <ActFoot review={review} owes={claim.passing.owes} open={claim.act} onAct={claim.toggleAct} />
    )
  const open = review.supplements.find((ask) => ask.status === 'open')
  return (
    <SaidFoot says={standing}>
      {review.capabilities.canCancelSupplement && open !== undefined && !shut ? (
        <Button variant="outline" onClick={() => onWithdraw(open.id)}>
          {m.supplement_withdraw()}
        </Button>
      ) : undefined}
    </SaidFoot>
  )
}

function Desk({ claim, ...props }: { claim: OpenClaim } & BenchProps) {
  const { batch, review, shut, look, onLook, zoom, head, window, now, notice } = props
  const { papers, others, passing } = claim
  /** the rules brought out over the papers, where they have no place of their own */
  const [out, setOut] = useState(false)
  /** the paper that lies before the reader, marked where its field stands */
  const [read, setRead] = useState<number | null>(1)
  const tabs = SIDE_FACES.filter((face) => review.context !== null || face === 'course').map(
    (face) => ({
      face,
      ...(face === 'basis'
        ? { name: m.bench_basis() }
        : face === 'course'
          ? {
              name: m.bench_course(),
              ...(review.roundNo > 1 ? { many: m.bench_rounds({ count: review.roundNo }) } : {}),
            }
          : {
              name: m.bench_others(),
              ...(others.all === 0 ? {} : { many: String(others.all) }),
              ...(others.shared.size === 0 ? {} : { dot: m.bench_sameFile() }),
            }),
    }),
  )
  const middle = papers.length > 0 || claim.other !== null || claim.pieces.length > 0
  const decides = !shut && review.capabilities.canDecide
  const openOther = (entryId: string) => {
    claim.openOther(entryId)
    setOut(false)
  }
  useBenchKeys({
    listed: props.listed,
    undo: props.onUndo,
    act: (act) => {
      if (shut || !review.capabilities.canDecide) return
      const why = whyNot(review, act)
      if (why === undefined) claim.toggleAct(act)
      else toast.info(why)
    },
    move: props.onMove,
    queue: () => props.onListed(props.listed === 'queue' ? null : 'queue'),
    keys: () => props.onListed(props.listed === 'keys' ? null : 'keys'),
    paper: (n) => {
      if (n > papers.length) return
      claim.setReading('papers')
      showPaper(n)
    },
    wide: () => middle && onLook({ ...look, wide: !look.wide }),
    size: (step) => middle && zoom.step(step),
    scroll: scrollPapers,
    turn: () => {
      const at = tabs.findIndex((tab) => tab.face === claim.face)
      claim.setFace(tabs[(at + 1) % tabs.length]!.face)
      setOut(true)
    },
    compare: claim.compare,
    walk: claim.walk,
    close: () => {
      if (claim.act !== null) claim.openAct(null)
      else if (out) setOut(false)
      else if (look.wide && middle) onLook({ ...look, wide: false })
      else if (claim.reading !== 'papers') claim.setReading('papers')
      else return false
      return true
    },
  })
  const paperOf = (paper: (typeof papers)[number]) => (
    <PaperKey
      key={paper.id}
      id={paper.id}
      n={paper.n}
      numbered={papers.length > 1}
      on={papers.length > 1 && paper.n === read}
      onPick={() => {
        claim.setReading('papers')
        showPaper(paper.n)
      }}
    />
  )
  const sharedNote = (row: BenchRow) => {
    const entryId = claim.sharedWith(row)
    return entryId === undefined ? null : (
      <button type="button" onClick={() => openOther(entryId)} {...stylex.props(styles.shared)}>
        {m.bench_fileUsed()}
      </button>
    )
  }
  const side = tabs.find((tab) => tab.face === claim.face)
  return (
    <>
      {head(
        { name: side?.name ?? '', open: out, turn: () => setOut(!out) },
        {
          title: <ClaimTitle review={review} round={batch.name} path={props.path} />,
          waits: <ClaimWaits review={review} history={claim.history} window={window} now={now} />,
        },
      )}
      {notice}
      <div data-arrives="" {...stylex.props(styles.body)}>
        <div {...stylex.props(styles.filed, !middle && styles.filedAlone)}>
          <FiledHead comparison={claim.comparison}>
            {claim.hints !== null && (
              <HintWalk
                hints={claim.hints}
                doubts={claim.doubts}
                at={claim.at}
                onWalk={claim.walk}
              />
            )}
          </FiledHead>
          <div
            role="region"
            aria-label={m.review_payloadTitle()}
            data-filed=""
            tabIndex={-1}
            {...stylex.props(styles.fields)}
          >
            <div {...stylex.props(!middle && styles.measure)}>
              <FiledTable
                review={review}
                rows={claim.rows}
                why={claim.why}
                asked={claim.asked}
                versus={claim.comparison?.versus ?? null}
                passing={passing}
                decides={decides}
                hints={claim.hints}
                at={claim.at}
                onShow={claim.point}
                paperOf={paperOf}
                oldFiles={(ids) => <OldFiles ids={ids} />}
                sharedNote={sharedNote}
              />
            </div>
          </div>
          {claim.hints !== null && (
            <WholeHints
              hints={claim.hints}
              whole={claim.whole}
              at={claim.at}
              onGo={(hint) => {
                claim.goTo(hint)
                if (hint.entryId !== undefined) openOther(hint.entryId)
              }}
            />
          )}
          {decides && <Worth review={review} passing={passing} />}
        </div>
        {middle && (
          <ColumnHandle
            preference="lead-column-width"
            column="before"
            label={m.bench_filedWidth()}
            title={m.bench_moveColumn()}
          />
        )}
        {middle && (
          <Middle
            papers={papers}
            lit={claim.lit}
            other={
              claim.other === null
                ? null
                : { entryId: claim.other.claim.entryId, name: claim.other.name }
            }
            pieces={claim.pieces}
            showing={claim.reading}
            look={look}
            zoom={zoom}
            instanceId={review.id}
            itemId={review.itemId}
            called={calledOf(review)}
            batch={batch}
            onShow={claim.setReading}
            onShut={claim.shutOther}
            onShutPiece={claim.shutPiece}
            onLook={onLook}
            onRead={setRead}
            onSameAgain={shut ? undefined : claim.refuseAsDuplicate}
          />
        )}
        <ColumnHandle
          preference="side-column-width"
          column="after"
          label={m.bench_sideWidth()}
          title={m.bench_moveColumn()}
          xstyle={styles.beside}
        />
        <SideColumn tabs={tabs} face={claim.face} out={out} onFace={claim.setFace}>
          {claim.face === 'basis' ? (
            <BasisTab
              review={review}
              hints={claim.hints}
              at={claim.at}
              onShow={claim.point}
              onPlace={claim.placed}
              changes={props.basisChanges}
              opened={claim.front}
              onOpen={(piece) => {
                claim.openPiece(piece)
                setOut(false)
              }}
            />
          ) : claim.face === 'others' ? (
            <OthersTab
              others={others}
              openId={claim.reading === 'other' ? (claim.other?.claim.entryId ?? null) : null}
              onOpen={openOther}
            />
          ) : (
            claim.history !== undefined && (
              <CourseTab
                review={review}
                history={claim.history}
                hints={claim.hints}
                onShow={claim.point}
              />
            )
          )}
        </SideColumn>
      </div>
      <Foot claim={claim} {...props} />
      <ActWindow claim={claim} {...props} />
    </>
  )
}

export function Bench(props: BenchProps) {
  const { batch, review, sitting, shut, way } = props
  useArrival(way)
  const claim = useClaim({
    review,
    batchName: batch.name,
    held: sitting.heldDecision(review.id, 'approve'),
    offersDuplicate: batch.reviewReasons.reject.some((reason) => reason.id === 'duplicate'),
    live: props.live,
  })
  // once it is no longer the reader's to decide, no window may say otherwise
  const { openAct } = claim
  const deciding = !shut && review.capabilities.canDecide
  useEffect(() => {
    if (!deciding) openAct(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deciding])
  return (
    // what came with it before is opened by its story, what is judged by the round
    <AttachmentScope
      files={claim.history?.files}
      context={EntryFiles.at({ entryId: review.entryId })}
    >
      <AttachmentScope files={review.files} context={ReviewFiles.at({ instanceId: review.id })}>
        <AtWidth from={768}>
          <Desk claim={claim} {...props} />
        </AtWidth>
        <AtWidth below={768}>
          <Hand
            claim={claim}
            {...props}
            foot={<Foot claim={claim} {...props} />}
            act={<ActWindow claim={claim} {...props} />}
          />
        </AtWidth>
      </AttachmentScope>
    </AttachmentScope>
  )
}
