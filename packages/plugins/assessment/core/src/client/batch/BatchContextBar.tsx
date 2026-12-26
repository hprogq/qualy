'use client'
import { lazy, Suspense, useState } from 'react'
import { useQuery } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import { AtWidth } from '@qualy/ui/at-width'
import { ArrowLeftIcon, ChevronRightIcon } from 'lucide-react'
import {
  LoadFailure,
  PageLink,
  SubjectAbsence,
  isRecordId,
  useApiQuery,
  usePageRouteParams,
  usePublishWorkspaceCapabilities,
} from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { Button } from '@qualy/ui/button'
import { liveStateOf, LiveMark } from '@qualy/ui/live-mark'
import { Skeleton } from '@qualy/ui/skeleton'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from '@qualy/ui/sheet'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { assessmentApi } from '../api.ts'

import { BatchZone } from './BatchZone.tsx'
import { useBatchZoneNotice } from './use-batch-zone-notice.tsx'
import { BatchProgress } from './BatchProgress.tsx'
import { batchProgressControl } from './countdown.stylex.ts'
import { BatchSwitcher } from './BatchSwitcher.tsx'
import { useBatchAbsence } from './absence.ts'
import { useBatchLive } from '../live.ts'
import { batchWorkspaceCapabilities } from './capabilities.ts'
import * as m from '#messages'

/** the whole timeline is behind a key on every page of the batch: it is fetched when somebody asks for it */
const BatchFlow = lazy(() =>
  import('./BatchFlow.tsx').then((module) => ({ default: module.BatchFlow })),
)

/** where the band stops being one line and becomes the window's own head */
const HEAD_BREAKPOINT = 768 as const

const styles = stylex.create({
  // Three bounded columns from a tablet up; on a phone two rows, because
  // there the band is the window's own head and has the head's work to do -
  // the way back, what is open and the account across the top, where the
  // stage and its clock cannot also fit without one of them being cut.
  bar: {
    display: {
      default: 'grid',
      [breakpoints.phone]: 'flex',
    },
    flexDirection: {
      default: null,
      [breakpoints.phone]: 'column',
    },
    gridTemplateColumns: {
      default: null,
      [breakpoints.tablet]: 'minmax(7rem, 1fr) minmax(0, max-content) minmax(10rem, 1fr)',
      [breakpoints.desktop]: 'minmax(7rem, 1fr) minmax(0, max-content) minmax(10rem, 1fr)',
    },
    minWidth: 0,
    alignItems: {
      default: 'center',
      [breakpoints.phone]: 'stretch',
    },
    gap: {
      default: 12,
      [breakpoints.phone]: 0,
    },
  },
  // On a desk the three columns are the bar's own, so this wrapper is not
  // there at all; on a phone it is the first row, and it keeps the head's
  // height whether or not the name has arrived.
  head: {
    // Across a desk the three columns are the bar's own, so this wrapper is
    // not there at all. On a phone it is the head's first row, and three
    // columns of its own: the way back, the name, and the corner the shell
    // keeps for its keys, the account and one beside it. The outer two are
    // equal while there is room, so what is open is centred on the screen
    // rather than on whatever is left of it.
    display: {
      default: 'contents',
      [breakpoints.phone]: 'grid',
    },
    gridTemplateColumns: {
      default: null,
      // the middle may shrink to nothing before it takes either side's
      // room: `auto` floors a track at its content, so a long name grew the
      // middle track until it ran under the way back and the account
      [breakpoints.phone]: 'minmax(52px, 1fr) minmax(0, auto) minmax(76px, 1fr)',
    },
    backgroundColor: { default: null, [breakpoints.phone]: tokens.surface },
    // the same height the product's own bar keeps at this width: on a phone
    // this band takes that bar's place, and a head one size short of the one
    // it replaced reads as a page that has lost its top
    minHeight: {
      default: null,
      [breakpoints.phone]: 48,
    },
    minWidth: 0,
    alignItems: 'center',
    gap: 4,
    paddingInline: {
      default: null,
      [breakpoints.phone]: 16,
    },
  },
  start: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'center',
    justifySelf: { default: null, [breakpoints.phone]: 'start' },
  },
  backButton: {
    // the glyph's own edge, not the control's: a ghost button's inset would
    // start the arrow a third of an inch inside the margin every other line
    // of the head keeps. Less is pulled back where the button carries words,
    // since there the word is what should line up.
    marginInlineStart: {
      default: -4,
      [breakpoints.phone]: -12,
    },
    flexShrink: 0,
    color: tokens.mutedForeground,
  },
  // the door reads as one on a desk and as a way back on a phone, where a
  // head has no room for words beside a name this long; it keeps its name
  // for whoever is listening rather than looking
  backWord: {
    display: {
      default: 'inline',
      [breakpoints.phone]: 'none',
    },
  },
  // A short title takes only the width it needs. A long one can use the
  // middle track, but not the room the clock needs on the right.
  middle: {
    display: 'flex',
    minWidth: 0,
    // On a phone the head is the name's row and nothing else competes for
    // it, so the ceiling only has to keep the account's corner clear - which
    // the row's own end already does.
    maxWidth: {
      default: '40rem',
      [breakpoints.phone]: '100%',
    },
    flexGrow: {
      default: 0,
      [breakpoints.phone]: 1,
    },
    flexShrink: {
      default: 0,
      [breakpoints.phone]: 1,
    },
    flexBasis: {
      default: 'auto',
      [breakpoints.phone]: '0%',
    },
    justifyContent: 'center',
    justifySelf: { default: null, [breakpoints.phone]: 'center' },
  },
  nameSkeleton: {
    height: 24,
    width: { default: 224, [breakpoints.phone]: '70%' },
  },
  // the strip's own outline: it has a rule and a ground of its own, so an
  // empty one is a band of nothing rather than a strip on its way
  emptyStrip: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: tokens.mutedForeground,
  },
  stripBone: { height: { default: 12, [breakpoints.phone]: 32 }, width: '7rem' },
  stripBoneEnd: { height: { default: 12, [breakpoints.phone]: 32 }, width: '4.5rem' },
  // On a phone the plan button gets its own seat; the stage and clock
  // respond to the space left over, not to the full window width.
  tail: {
    display: 'flex',
    minWidth: 0,
    flexShrink: 0,
    containerType: 'inline-size',
    containerName: 'batch-progress',
    alignItems: 'center',
    justifyContent: {
      default: 'flex-end',
      [breakpoints.phone]: 'space-between',
    },
    gap: 8,
    borderTopWidth: { default: null, [breakpoints.phone]: 1 },
    borderTopStyle: { default: null, [breakpoints.phone]: 'solid' },
    borderTopColor: { default: null, [breakpoints.phone]: tokens.divider },
    // the ground the page below keeps, so the strip reads as the top of the
    // work rather than as a third bar of chrome
    backgroundColor: { default: null, [breakpoints.phone]: tokens.background },
    paddingInline: { default: null, [breakpoints.phone]: 16 },
    paddingBlock: { default: null, [breakpoints.phone]: 7 },
    height: { default: null, [breakpoints.phone]: 47 },
  },
  // that the line holds is worth no room the stage and its clock need; that it
  // is down is
  line: { display: 'contents' },
  lineHolds: {
    display: {
      default: 'contents',
      '@container batch-progress (max-width: 359.98px)': 'none',
      [breakpoints.phone]: 'none',
    },
  },
  // A row of its own, centred like the key beside it: as a block, the
  // stage line sat on its text baseline with a line's descent left under it,
  // and read higher than the words across from it.
  mobileProgress: {
    display: 'flex',
    alignItems: 'center',
    minWidth: 0,
    flex: '1 1 0%',
    containerType: 'inline-size',
    containerName: 'batch-progress',
  },
  // At a desk the stage and its clock are themselves the way to the whole
  // plan: pointed at, they answer like a control; pressed, the plan opens
  // at the side. Keep the entire hit target inside its column.
  stageKey: {
    display: 'flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: {
      default: tokens.background,
      ':hover': tokens.surfaceMuted,
      ':focus-visible': tokens.surfaceMuted,
    },
    paddingInline: 8,
    paddingBlock: 4,
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    transitionProperty: 'background-color',
    transitionDuration: '120ms',
  },
  flowPanel: {
    maxWidth: { default: null, [breakpoints.tablet]: '24rem', [breakpoints.desktop]: '24rem' },
  },
  progressText: {
    // one size across the strip: the stage and its clock are one line, and
    // a name a pixel larger than the time beside it reads as a heading
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    minWidth: 0,
    maxWidth: '100%',
    flexShrink: 1,
  },
  // the label's own end, not the control's: a ghost button's inset would
  // leave the word short of the margin every other line on the strip keeps
  flowButton: {
    marginInlineEnd: -12,
    flexShrink: 0,
    fontSize: 13,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
})

// Which batch is open and where it stands.
//
// The shell renders this above the rail without knowing what a batch is, and
// this renders without knowing what the shell put around it: it reads the
// batch from the route it was mounted at, the same way the pages beside it
// do. What may happen to the batch as a whole is not here - archiving and
// deleting ask twice and happen once, and a row of them across the top of
// every section made each section look like the smaller subject.
//
// Whether the page still hears of what happens in the batch is said here too,
// once for all its pages: they hold one line between them, and the stage and
// the clock beside it are what moves with it on every one of them.
//
// It is also the one that says when there is no batch to be about: the
// shell folds the rail and the band away and seats what this hands it where
// the page would have been, keeping the product's own bar as the way out.
export default function BatchContextBar() {
  const { batchId } = usePageRouteParams('batchId')
  const query = useApiQuery(assessmentApi)

  const head = useIsBelow(HEAD_BREAKPOINT)
  const [flowOpen, setFlowOpen] = useState(false)
  // an address that cannot name a batch is not asked about
  const shaped = isRecordId(batchId)

  const detail = useQuery({
    ...query.assessment.getBatch.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
    enabled: shaped,
  })
  const batch = detail.data?.batch
  const absent = useBatchAbsence(batchId, detail)
  useBatchZoneNotice(batchId, absent === null && batch?.id === batchId ? batch.timezone : undefined)
  // the workspace speaks for itself: who this reader is in the open batch,
  // straight from the server's projection, withdrawn while a batch loads so
  // gated rail entries never flash before the answer arrives
  usePublishWorkspaceCapabilities(
    batch === undefined ? null : new Set(batchWorkspaceCapabilities(batch.capabilities)),
  )
  // the derived timeline, which is where "the stage ends when the next one
  // starts" is already worked out; the bar only counts the clock down to it
  const plan = useQuery({
    ...query.assessment.getTimeline.queryOptions({ params: { batchId } }),
    staleTime: 30_000,
    enabled: shaped,
  })
  const [beat, setBeat] = useState(0)
  const line = useBatchLive(batchId, ({ kinds }) => {
    // caught up after a gap is not something that happened
    if ([...kinds].some((kind) => kind !== 'sync')) setBeat((now) => now + 1)
  })
  const state = batch?.status === 'active' ? liveStateOf(line) : null
  const stages = plan.data?.timeline ?? []
  // Whether the strip has a stage and a clock to show at all. A round whose
  // stages are all behind it has neither - and the strip was left holding
  // one door and nothing to say beside it.
  const running = stages.some(
    (stage) => stage.status === 'current' || stage.entry.kind === 'planned',
  )

  if (absent !== null) {
    return (
      <SubjectAbsence>
        <LoadFailure
          failure={absent}
          back={{ page: 'assessment/batches', label: m.batch_goneBack() }}
          onRetry={() => void detail.refetch()}
          retrying={detail.isFetching}
        />
      </SubjectAbsence>
    )
  }

  return (
    <div
      data-testid="batch-context-bar"
      data-loading={batch === undefined || plan.isPending || undefined}
      {...stylex.props(styles.bar)}
    >
      <div {...stylex.props(styles.head)}>
        <div data-bar-start {...stylex.props(styles.start)}>
          {/* A named destination on a desk, where there is room to say where
              the door leads; a phone head has room for the arrow alone, and
              the name goes to whoever is listening instead of looking. */}
          <Button
            size="sm"
            variant="ghost"
            className={stylex.props(styles.backButton).className}
            asChild
          >
            <PageLink page="assessment/batches" aria-label={m.batch_back()}>
              <ArrowLeftIcon />
              <span {...stylex.props(styles.backWord)}>{m.batch_back()}</span>
            </PageLink>
          </Button>
        </div>

        <div {...stylex.props(styles.middle)}>
          {batch === undefined ? (
            <Skeleton className={stylex.props(styles.nameSkeleton).className} />
          ) : (
            <BatchSwitcher
              batchId={batchId}
              name={batch.name}
              status={batch.status}
              currentPhaseId={batch.currentPhaseId}
            />
          )}
        </div>
      </div>

      <div {...stylex.props(styles.tail)}>
        {state !== null && (
          <span
            {...stylex.props(
              styles.line,
              (state === 'live' || state === 'connecting') && styles.lineHolds,
            )}
          >
            <LiveMark
              state={state}
              beat={beat}
              hint={m.batch_lineHint({ state })}
              data-testid="live"
            >
              {m.batch_line({ state })}
            </LiveMark>
          </span>
        )}
        {batch === undefined || plan.isPending ? (
          // only where the strip is a band of its own: across a desk this
          // column is the end of a line, and a line does not need an outline
          <AtWidth below={HEAD_BREAKPOINT}>
            <Skeleton className={stylex.props(styles.stripBone).className} />
            <Skeleton className={stylex.props(styles.stripBoneEnd).className} />
          </AtWidth>
        ) : stages.length === 0 || !running ? (
          // A round with no stages has no clock and no flow to open, and the
          // strip was left holding one door to an empty room. It says the
          // fact instead - the strip keeps its place, so the head does not
          // change height from one round to the next, and whoever arranges
          // the stages learns here that nobody has.
          <span {...stylex.props(styles.emptyStrip)}>
            {(stages.length === 0 ? m.batch_noPhases : m.batch_phasesOver)()}
          </span>
        ) : (
          <>
            <AtWidth below={HEAD_BREAKPOINT}>
              <BatchZone zone={batch.timezone}>
                <div {...stylex.props(styles.mobileProgress)}>
                  <BatchProgress
                    context="flow-strip"
                    timeline={stages}
                    xstyle={styles.progressText}
                  />
                </div>
              </BatchZone>
            </AtWidth>
            <AtWidth from={HEAD_BREAKPOINT}>
              <button
                type="button"
                data-testid="stage-key"
                aria-haspopup="dialog"
                title={m.flow_view()}
                onClick={() => setFlowOpen(true)}
                {...stylex.props(styles.stageKey, batchProgressControl)}
              >
                <BatchZone zone={batch.timezone}>
                  <BatchProgress context="bar" timeline={stages} xstyle={styles.progressText} />
                </BatchZone>
                {/* heard after the stage it opens the plan of */}
                <VisuallyHidden>{m.flow_view()}</VisuallyHidden>
              </button>
            </AtWidth>
            {/* the whole plan, one press away rather than repeated above
                every section: a reader who wants it asks for it */}
            <AtWidth below={HEAD_BREAKPOINT}>
              <Button
                variant="ghost"
                size="sm"
                className={stylex.props(styles.flowButton).className}
                onClick={() => setFlowOpen(true)}
              >
                {m.flow_full()}
                <ChevronRightIcon aria-hidden />
              </Button>
            </AtWidth>
          </>
        )}
      </div>

      <Sheet open={flowOpen} onOpenChange={setFlowOpen}>
        {/* from the side at a desk, where the stage was pressed; from the
            bottom on a phone, where the thumb is */}
        <SheetContent side={head ? 'bottom' : 'right'} xstyle={styles.flowPanel}>
          <SheetHeader>
            <SheetTitle>{m.flow_title()}</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <BatchZone zone={batch?.timezone}>
              <Suspense fallback={<Skeleton height={220} />}>
                <BatchFlow timeline={stages} />
              </Suspense>
            </BatchZone>
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  )
}
