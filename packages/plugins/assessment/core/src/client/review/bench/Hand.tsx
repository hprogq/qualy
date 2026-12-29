import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { XIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { Button } from '@qualy/ui/button'
import { Sheet, SheetContent, SheetTitle } from '@qualy/ui/sheet'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLingering } from '@qualy/ui/use-lingering'
import { UiSlot } from '@qualy/web-runtime'
import { reviewPieceSlot } from '../../../surfaces.ts'
import { BasisTab } from './BasisTab.tsx'
import { calledOf } from './called.ts'
import type { BenchProps } from './Bench.tsx'
import { ClaimFacts, HandTitle } from './ClaimHead.tsx'
import { CourseTab } from './CourseTab.tsx'
import { type Face, Faces } from './Faces.tsx'
import { FiledTable, OldFiles, Worth } from './FiledColumn.tsx'
import { VersionChoice } from './FiledHead.tsx'
import type { ShowSpots } from './HintMarks.tsx'
import { HintWalk } from './HintWalk.tsx'
import { OtherClaim, SameAgain } from './OtherClaim.tsx'
import { OthersTab } from './OthersTab.tsx'
import { PaperCard, PaperCover, PaperView } from './PaperPane.tsx'
import type { Paper } from './papers.ts'
import type { BenchRow } from './rows.ts'
import { SharedNote } from './SharedNote.tsx'
import { showPaper } from './show-paper.ts'
import type { SideFace } from './side.ts'
import type { OpenClaim } from './use-claim.ts'
import { WholeHints } from './WholeHints.tsx'
import * as m from '#messages'

// The bench in the hand: one face at a time under the claim's name, the
// papers and another claim as sheets from below that leave the page in sight,
// and the four ways it may leave always at the foot.

const styles = stylex.create({
  versions: { paddingBlock: 6, paddingInline: layout.pageGutter },
  // over what was filed, and still there when that is scrolled
  hints: {
    flexShrink: 0,
    minHeight: 46,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    justifyContent: 'flex-start',
  },
  // ---- what comes up from below ----
  sheet: {
    height: '91dvh',
    maxHeight: '91dvh',
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 5%, ${tokens.background})`,
  },
  sheetHead: {
    flexShrink: 0,
    paddingBlockStart: 8,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: tokens.background,
  },
  grab: {
    display: 'block',
    width: 36,
    height: 4,
    marginInline: 'auto',
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)`,
  },
  sheetLine: {
    display: 'flex',
    height: 46,
    alignItems: 'center',
    gap: 10,
    paddingInlineStart: 18,
    paddingInlineEnd: 4,
  },
  sheetName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
  },
  sheetAbout: { flexShrink: 0, fontSize: 13.5, color: tokens.mutedForeground },
  shut: { marginInlineStart: 'auto' },
  piece: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    overflow: 'hidden',
  },
  papers: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    paddingBlockStart: 14,
    paddingBlockEnd: 24,
    paddingInline: layout.pageGutter,
    overflow: 'auto',
    overscrollBehavior: 'contain',
    // a photograph is read closely by pinching it
    touchAction: 'pan-x pan-y pinch-zoom',
  },
  filed: {
    flexShrink: 0,
    paddingBlockStart: 10,
    paddingBlockEnd: 'max(14px, env(safe-area-inset-bottom))',
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  filedName: {
    paddingInline: layout.pageGutter,
    paddingBlockEnd: 6,
    fontSize: 13,
    color: tokens.mutedForeground,
  },
  filedList: {
    display: 'flex',
    gap: 8,
    margin: 0,
    paddingInline: layout.pageGutter,
    overflowX: 'auto',
    scrollbarWidth: 'none',
  },
  filedOne: {
    maxWidth: 200,
    flexShrink: 0,
    paddingBlock: 7,
    paddingInline: 12,
    borderRadius: 10,
    backgroundColor: tokens.surfaceMuted,
  },
  filedKey: { fontSize: 12.5, lineHeight: '17px', color: tokens.mutedForeground },
  filedSays: {
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 15,
    lineHeight: '22px',
    fontWeight: 500,
  },
})

type HandFace = 'filed' | SideFace

/** a sheet from below with a head to pull it down by */
function Below({
  open,
  name,
  about,
  testId,
  onShut,
  children,
}: {
  open: boolean
  name: string
  about?: string
  testId: string
  onShut: () => void
  children: ReactNode
}) {
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onShut()}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        restfulFocus
        data-testid={testId}
        xstyle={styles.sheet}
      >
        <div data-sheet-grab {...stylex.props(styles.sheetHead)}>
          <span aria-hidden {...stylex.props(styles.grab)} />
          <div {...stylex.props(styles.sheetLine)}>
            <SheetTitle {...stylex.props(styles.sheetName)}>{name}</SheetTitle>
            {about !== undefined && <span {...stylex.props(styles.sheetAbout)}>{about}</span>}
            <Button
              variant="ghost"
              size="icon-lg"
              aria-label={commonMessages.action_close()}
              onClick={onShut}
              className={stylex.props(styles.shut).className}
            >
              <XIcon aria-hidden />
            </Button>
          </div>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  )
}

/** the answers that fit under a photograph held up against them */
function FiledStrip({ rows }: { rows: readonly BenchRow[] }) {
  const said = rows.filter((row) => row.papers === null && !row.reviewersOwn && row.says !== '')
  if (said.length === 0) return null
  return (
    <div {...stylex.props(styles.filed)}>
      <div {...stylex.props(styles.filedName)}>{m.review_payloadTitle()}</div>
      <dl {...stylex.props(styles.filedList)}>
        {said.map((row) => (
          <div key={row.key} {...stylex.props(styles.filedOne)}>
            <dt {...stylex.props(styles.filedKey)}>{row.name}</dt>
            <dd {...stylex.props(styles.filedSays)}>{row.says}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function Hand({
  claim,
  foot,
  act,
  ...props
}: { claim: OpenClaim; foot: ReactNode; act: ReactNode } & BenchProps) {
  const { batch, review, shut, window, now, notice, head, basisChanges } = props
  const { papers, others, passing } = claim
  const [face, setFace] = useState<HandFace>('filed')
  const [papersOpen, setPapersOpen] = useState(false)
  // a sheet keeps what it shows while it goes down
  const other = useLingering(claim.other)
  const otherOpen = claim.other !== null && claim.reading === 'other'
  const front = claim.pieces.find(({ key }) => key === claim.front) ?? null
  const piece = useLingering(front)
  const pieceOpen = front !== null
  const showPapers = (paper?: Paper) => {
    setPapersOpen(true)
    // once the sheet is there to scroll
    if (paper !== undefined) setTimeout(() => showPaper(paper.n), 60)
  }
  /** the sheet of the papers comes up first, and the place is gone to in it */
  const show: ShowSpots = (key, spots, tone) => {
    setPapersOpen(true)
    setTimeout(() => claim.point(key, spots, tone), 60)
  }
  const sharedNote = (row: BenchRow) => {
    const entries = claim.sharedWith(row)
    return entries.length === 0 ? null : (
      <SharedNote entries={entries} onOpen={claim.openOther} onAll={() => setFace('others')} />
    )
  }
  const first = papers[0]
  const decides = !shut && review.capabilities.canDecide
  const walk = claim.hints !== null && (
    <HintWalk
      hints={claim.hints}
      doubts={claim.doubts}
      at={claim.at}
      onWalk={(by) => {
        const next = claim.walk(by)
        if (next !== undefined) setFace(next.at === 'basis' ? 'basis' : 'filed')
      }}
      xstyle={styles.hints}
    />
  )
  /** whoever walks from one thing to look at to the next is led on from here as well */
  const walking = claim.doubts.some(({ key, at }) => at === 'basis' && key === claim.at)
  const filed: Face<HandFace> = {
    face: 'filed',
    name: m.review_payloadTitle(),
    bare: true,
    over: walk,
    holds: (
      <>
        {claim.comparison !== null && (
          <div {...stylex.props(styles.versions)}>
            <VersionChoice comparison={claim.comparison} />
          </div>
        )}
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
          onShow={show}
          paperOf={(paper) => (
            <PaperCard key={paper.id} id={paper.id} onPick={() => showPapers(paper)} />
          )}
          oldFiles={(ids) => <OldFiles ids={ids} />}
          sharedNote={sharedNote}
          crops
        />
        {claim.hints !== null && (
          <WholeHints
            hints={claim.hints}
            whole={claim.whole}
            at={claim.at}
            onGo={(hint) => {
              if (hint.entryId === undefined) show(hint.key, hint.spots, 'odd')
              else claim.openOther(hint.entryId)
            }}
          />
        )}
      </>
    ),
  }
  const course: Face<HandFace> = {
    face: 'course',
    name: m.bench_course(),
    holds: (
      <>
        <ClaimFacts review={review} history={claim.history} window={window} now={now} />
        {claim.history !== undefined && (
          <CourseTab review={review} history={claim.history} hints={claim.hints} onShow={show} />
        )}
      </>
    ),
  }
  // the surroundings are not everybody's to be told
  const faces: readonly Face<HandFace>[] =
    review.context === null
      ? [filed, course]
      : [
          filed,
          {
            face: 'basis',
            name: m.bench_basis(),
            over: walking && walk,
            holds: (
              <BasisTab
                review={review}
                hints={claim.hints}
                at={claim.at}
                onShow={show}
                onPlace={claim.placed}
                changes={basisChanges}
                opened={claim.front}
                onOpen={claim.openPiece}
              />
            ),
          },
          course,
          {
            face: 'others',
            name: m.bench_others(),
            ...(claim.again && { dot: m.bench_again() }),
            holds: (
              <OthersTab
                others={others}
                hints={claim.hints}
                itemId={review.itemId}
                openId={null}
                onOpen={claim.openOther}
              />
            ),
          },
        ]
  return (
    <>
      {head(null)}
      <HandTitle review={review} round={batch.name}>
        {first !== undefined && (
          <PaperCover id={first.id} many={papers.length} onPick={() => showPapers()} />
        )}
      </HandTitle>
      <Faces
        hand
        faces={faces}
        face={face}
        onFace={setFace}
        label={m.bench_faces()}
        notice={notice}
      />
      {decides && <Worth review={review} passing={passing} />}
      {foot}
      <Below
        open={papersOpen}
        name={m.bench_papers()}
        about={m.bench_files({ count: papers.length })}
        testId="papers-sheet"
        onShut={() => setPapersOpen(false)}
      >
        <div data-papers="" {...stylex.props(styles.papers)}>
          {papers.map((paper) => (
            <PaperView
              key={paper.id}
              id={paper.id}
              n={paper.n}
              numbered={papers.length > 1}
              of={paper.of}
              added={paper.added}
              lit={claim.lit.get(paper.id) ?? []}
            />
          ))}
        </div>
        <FiledStrip rows={claim.rows} />
      </Below>
      <Below
        open={otherOpen}
        name={other?.name ?? ''}
        testId="other-sheet"
        onShut={claim.shutOther}
      >
        {other !== null && (
          <>
            <div {...stylex.props(styles.piece)}>
              <OtherClaim
                {...other}
                review={review}
                batchName={batch.name}
                worth={passing.worth.tone === 'figure' ? passing.worth.says : ''}
                papers={papers}
                onOwnPaper={(n) => {
                  claim.shutOther()
                  showPapers(papers.find((paper) => paper.n === n))
                }}
              />
            </div>
            {!shut && claim.refuseAsDuplicate !== undefined && (
              <SameAgain
                onRefuse={() => {
                  claim.shutOther()
                  claim.refuseAsDuplicate?.()
                }}
              />
            )}
          </>
        )}
      </Below>
      <Below
        open={pieceOpen}
        name={piece?.name ?? ''}
        testId="piece-sheet"
        onShut={() => piece !== null && claim.shutPiece(piece.key)}
      >
        {piece !== null && (
          <div data-testid="bench-piece" {...stylex.props(styles.piece)}>
            <UiSlot
              token={reviewPieceSlot}
              context={{
                instanceId: review.id,
                batchId: review.batchId,
                itemId: review.itemId,
                called: calledOf(review),
                piece: piece.key,
              }}
            />
          </div>
        )}
      </Below>
      {act}
    </>
  )
}
