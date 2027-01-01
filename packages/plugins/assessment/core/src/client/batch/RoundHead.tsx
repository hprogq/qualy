'use client'
import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useQuery } from '@qualy/web-runtime/query'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon, ChevronsUpDownIcon } from 'lucide-react'
import { useLocation } from 'react-router'
import type { WorkspaceContextForms } from '@qualy/ui-contract'
import {
  LoadFailure,
  PageLink,
  SubjectAbsence,
  isRecordId,
  useApiQuery,
  usePageRouteParams,
  usePublishWorkspaceCapabilities,
} from '@qualy/web-runtime'
import { liveStateOf, LiveMark, type LiveState } from '@qualy/ui/live-mark'
import { RailBack } from '@qualy/ui/rail'
import { Skeleton } from '@qualy/ui/skeleton'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { VisuallyHidden } from '@qualy/ui/visually-hidden'
import { assessmentApi } from '../api.ts'
import { useBatchLive } from '../live.ts'
import { LeftRing, RoundStrip } from '../times/marks.tsx'
import { closeTimes, openTimes, type TimesMode, useTimesAsked } from '../times/open.ts'
import { scaleOf } from '../times/scale.ts'
import { type Stand, useStand } from '../times/stand.ts'
import { leftFigure } from '../times/words.ts'
import { useBatchAbsence } from './absence.ts'
import { BatchZone } from './BatchZone.tsx'
import { batchWorkspaceCapabilities } from './capabilities.ts'
import { type FlowStage, stagesOf } from './flow.ts'
import { frontSays, frontSaysChanged } from './front-says.ts'
import { RoundSwitcher, StandRing } from './RoundSwitcher.tsx'
import { useBatchZoneNotice } from './use-batch-zone-notice.tsx'
import * as m from '#messages'

// Which round is open and where it is, at the head of everything about it.
//
// The shell says where it stands and in which shape it is seen
// (`WorkspaceContextForms`); this knows nothing of what is around it. It reads
// the round from the route it was mounted at, the same way the pages beside it
// do. It begins with the way out, to all of the rounds: over the name in a rail,
// and before it across a phone, whose bar at the foot has the sections of this one
// and nothing that leads out of it. Two things can be done with it besides:
// another round is opened from the name, and the whole timetable from the strip.
//
// Whether the page still hears of what happens in the round is said here too,
// once for all its pages: they hold one line between them, and the stage and
// what is left of it are what moves with it on every one of them.
//
// It is also the one that says when there is no round to be about: the shell
// folds the rail away and seats what this hands it where the page would have
// been, keeping the product's own bar as the way out.

/** behind a key on every page of the round: fetched when somebody asks for it */
const TimesWindow = lazy(() => import('../times/TimesWindow.tsx'))

/** how many pieces the round is drawn in across the rail */
const PIECES = 34

const styles = stylex.create({
  key: {
    boxSizing: 'border-box',
    display: 'block',
    width: '100%',
    borderRadius: 10,
    textAlign: 'start',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // ---- across the rail ----
  // as far from the rail's edges as over a charter or a formula: the shell keeps
  // room around what stands here, for keys that have less of their own
  outAcross: { marginBlockStart: 6, marginInline: '-12px -10px' },
  round: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 6,
    paddingBlock: 5,
    paddingInline: '12px 8px',
  },
  name: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 3,
    overflow: 'hidden',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    fontSize: 14.5,
    lineHeight: '21px',
    fontWeight: 600,
    textWrap: 'var(--q-tidy-wrap)',
    overflowWrap: 'anywhere',
  },
  swap: {
    width: 14,
    height: 14,
    flexShrink: 0,
    marginBlockStart: 4,
    color: tokens.mutedForeground,
  },
  // the key is stretched over all of it, so the mark of the line, which says
  // something of its own, can stand beside it rather than inside it
  times: {
    position: 'relative',
    borderRadius: 10,
    paddingBlock: 8,
    paddingInline: 12,
    fontSize: 13,
    lineHeight: '19px',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has([data-times-key]:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  timesKey: {
    minWidth: 52,
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontWeight: 600,
    outline: 'none',
    cursor: 'pointer',
    '::after': { content: '""', position: 'absolute', inset: 0 },
  },
  // what is left goes under the stage where the two do not fit, which is what
  // a long name of a stage or a language of longer words comes to
  line: {
    display: 'flex',
    minHeight: 19,
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 5,
    marginBlockStart: 7,
  },
  at: { display: 'inline-flex', minWidth: 0, alignItems: 'center', gap: 5 },
  mark: {
    position: 'relative',
    zIndex: 1,
    display: 'inline-flex',
    marginBlock: -5,
    marginInline: -4,
  },
  lost: { position: 'relative', zIndex: 1, marginBlockStart: 2, marginInlineStart: -6 },
  left: {
    flexShrink: 0,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
  },
  soon: { fontWeight: 600, color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  room: { minHeight: 74 },
  bones: { display: 'grid', gap: 9, paddingBlock: '9px 14px', paddingInline: 12 },
  // ---- over a folded rail ----
  outOver: { marginBlock: '4px 2px', marginInline: -8 },
  folded: { display: 'grid', justifyItems: 'center', gap: 2 },
  dial: {
    display: 'grid',
    justifyItems: 'center',
    gap: 4,
    paddingBlock: '6px 4px',
    fontSize: 11.5,
    lineHeight: '14px',
    color: tokens.surfaceMutedForeground,
  },
  dialName: {
    maxWidth: '100%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  figure: { fontSize: 13, lineHeight: 1, fontWeight: 600, color: tokens.foreground },
  figureTight: { fontSize: 11, letterSpacing: '-0.02em' },
  other: {
    display: 'flex',
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    fontSize: 11.5,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
  },
  otherGlyph: { width: 11, height: 11 },
  // ---- across a phone ----
  phone: {
    display: 'flex',
    height: 57,
    minWidth: 0,
    alignItems: 'center',
    // the arrow begins where the page does, as on the pages under this one
    paddingInlineStart: `calc(${layout.pageGutter} - 8px)`,
    paddingInlineEnd: 6,
  },
  phoneOut: {
    display: 'grid',
    flexShrink: 0,
    width: 36,
    height: 44,
    placeItems: 'center start',
    borderRadius: 10,
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  phoneOutGlyph: { width: 24, height: 24 },
  phoneTimes: {
    display: 'grid',
    flexShrink: 0,
    width: 44,
    height: 44,
    placeItems: 'center',
    borderRadius: 22,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    transitionProperty: 'width, opacity',
    transitionDuration: { default: '220ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
  },
  phoneTimesAway: { width: 6, opacity: 0, pointerEvents: 'none', overflow: 'hidden' },
  phoneRound: {
    display: 'flex',
    minWidth: 0,
    height: 44,
    flexGrow: 1,
    alignItems: 'center',
    gap: 6,
    paddingInline: 6,
    borderRadius: 10,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  phoneLines: { display: 'flex', minWidth: 0, flexDirection: 'column' },
  phoneName: { fontSize: 15.5, lineHeight: '21px', fontWeight: 600 },
  phoneWord: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  phoneSwap: { width: 15, height: 15, flexShrink: 0, color: tokens.mutedForeground },
  phoneStand: {
    display: 'flex',
    height: 17,
    gap: 9,
    overflow: 'hidden',
    fontSize: 12.5,
    lineHeight: '17px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    transitionProperty: 'height, opacity',
    transitionDuration: { default: '220ms', '@media (prefers-reduced-motion: reduce)': '0ms' },
    transitionTimingFunction: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
  },
  phoneStandAway: { height: 0, opacity: 0 },
})

interface HeadParts {
  readonly batchId: string
  /** the reader's other applications, for what opens from the name of a phone */
  readonly elsewhere: WorkspaceContextForms['elsewhere']
  readonly name: string | undefined
  readonly stages: readonly FlowStage[]
  /** null while the timetable is on its way */
  readonly stand: Stand | null
  readonly status: 'draft' | 'active' | 'archived'
  readonly live: { readonly state: LiveState; readonly beat: number } | null
}

/** what the strip says where there is no stage to speak of */
const standWord = ({
  stand,
  stages,
  status,
}: Pick<HeadParts, 'stages' | 'status'> & { stand: Stand }) =>
  status === 'draft' ? (stages.length === 0 ? m.batch_noPhases() : m.status_draft()) : stand.name

function Line({ live }: { live: NonNullable<HeadParts['live']> }) {
  return (
    <LiveMark
      state={live.state}
      beat={live.beat}
      hint={m.batch_lineHint({ state: live.state })}
      // over the page: above it stands what it is said about
      side="right"
      data-testid="live"
    >
      {m.batch_line({ state: live.state })}
    </LiveMark>
  )
}

/** where the way out leads, from before anything of the round has come */
const OUT = 'assessment/batches'

/** over its name, by the name of the page it leads to */
function Out({ xstyle }: { xstyle: stylex.StyleXStyles }) {
  return (
    <RailBack
      label={m.batch_title()}
      link={(key) => <PageLink page={OUT} unavailable={null} data-testid="to-rounds" {...key} />}
      xstyle={xstyle}
    />
  )
}

function InRail({ batchId, name, stages, stand, status, live }: HeadParts) {
  const scale = stand === null ? null : scaleOf(stages, stand.now, PIECES)
  const lost = live !== null && (live.state === 'reconnecting' || live.state === 'waiting')
  if (name === undefined || stand === null)
    return (
      <div {...stylex.props(styles.bones)}>
        <Skeleton height={14} width="92%" radius={4} />
        <Skeleton height={14} width="58%" radius={4} />
        <Skeleton height={13} width="100%" radius={3} />
        <Skeleton height={12} width="74%" radius={4} />
      </div>
    )
  return (
    <>
      <RoundSwitcher batchId={batchId} from="beside">
        <button type="button" data-testid="round-name" {...stylex.props(styles.key, styles.round)}>
          <VisuallyHidden>{m.batch_switch()}</VisuallyHidden>
          <span title={name} {...stylex.props(styles.name)}>
            {name}
          </span>
          <ChevronsUpDownIcon aria-hidden {...stylex.props(styles.swap)} />
        </button>
      </RoundSwitcher>
      <div {...stylex.props(styles.times)}>
        {scale !== null && <RoundStrip scale={scale} low={8} high={13} />}
        <div {...stylex.props(styles.line)}>
          <span {...stylex.props(styles.at)}>
            <button
              type="button"
              data-times-key=""
              data-testid="stage-key"
              aria-haspopup="dialog"
              onClick={() => openTimes()}
              {...stylex.props(styles.timesKey, stand.stage === null && styles.quiet)}
            >
              {standWord({ stand, stages, status })}
              <VisuallyHidden>{m.times_all()}</VisuallyHidden>
            </button>
            {live !== null && !lost && (
              <span {...stylex.props(styles.mark)}>
                <Line live={live} />
              </span>
            )}
          </span>
          {stand.text !== null && (
            <span
              data-testid="stage-left"
              data-loud={stand.loud}
              {...stylex.props(styles.left, stand.loud !== 'open' && styles.soon)}
            >
              {stand.text}
            </span>
          )}
        </div>
        {live !== null && lost && (
          <div {...stylex.props(styles.lost)}>
            <Line live={live} />
          </div>
        )}
      </div>
    </>
  )
}

function OverFolded({ batchId, name, stages, stand, status, live }: HeadParts) {
  const lost = live !== null && (live.state === 'reconnecting' || live.state === 'waiting')
  if (name === undefined || stand === null)
    return (
      <div {...stylex.props(styles.folded, styles.room)}>
        <Skeleton height={46} width={46} radius={23} />
      </div>
    )
  const word = standWord({ stand, stages, status })
  const gone = stand.stage?.at == null ? null : stand.now - stand.stage.at
  const figure =
    stand.left !== null ? leftFigure(stand.left) : gone === null ? null : leftFigure(gone)
  return (
    <div {...stylex.props(styles.folded)}>
      <button
        type="button"
        aria-haspopup="dialog"
        title={stand.text === null ? word : m.times_strip({ stage: word, left: stand.text })}
        onClick={() => openTimes()}
        {...stylex.props(styles.key, styles.dial)}
      >
        <LeftRing
          size={46}
          weight={6}
          pieces={24}
          full={stand.stage === null ? null : stand.full}
          due={stand.loud !== 'open'}
        >
          {figure !== null && (
            <span {...stylex.props(styles.figure, figure.length > 4 && styles.figureTight)}>
              {figure}
            </span>
          )}
        </LeftRing>
        <span {...stylex.props(styles.dialName, lost && styles.soon)}>
          {lost && live !== null ? m.batch_line({ state: live.state }) : word}
        </span>
        <VisuallyHidden>{m.times_all()}</VisuallyHidden>
      </button>
      <RoundSwitcher batchId={batchId} from="beside">
        <button type="button" title={name} {...stylex.props(styles.key, styles.other)}>
          {m.batch_rounds()}
          <ChevronsUpDownIcon aria-hidden {...stylex.props(styles.otherGlyph)} />
          <VisuallyHidden>{m.batch_switch()}</VisuallyHidden>
        </button>
      </RoundSwitcher>
    </div>
  )
}

/** at the edge of the window, for a thumb */
function OutOnPhone() {
  return (
    <PageLink
      page={OUT}
      unavailable={null}
      aria-label={m.batch_goneBack()}
      data-testid="leave-round"
      {...stylex.props(styles.phoneOut)}
    >
      <ChevronLeftIcon aria-hidden {...stylex.props(styles.phoneOutGlyph)} />
    </PageLink>
  )
}

function OnPhone({ batchId, name, stages, stand, status, live, elsewhere }: HeadParts) {
  // the front page says the stage itself, and this takes it over as that goes by
  const said = useSyncExternalStore(frontSaysChanged, frontSays, () => null)
  const atFront = useLocation().pathname.replace(/\/$/, '').endsWith(`/${batchId}`)
  const lost = live !== null && (live.state === 'reconnecting' || live.state === 'waiting')
  if (name === undefined || stand === null)
    return (
      <div {...stylex.props(styles.phone)}>
        <OutOnPhone />
        <div {...stylex.props(styles.phoneRound)}>
          <Skeleton height={15} width="78%" radius={4} />
        </div>
      </div>
    )
  const quiet = atFront && said !== false && !lost
  return (
    <div data-quiet={quiet || undefined} {...stylex.props(styles.phone)}>
      <OutOnPhone />
      <button
        type="button"
        aria-label={m.times_title()}
        aria-haspopup="dialog"
        tabIndex={quiet ? -1 : undefined}
        onClick={() => openTimes()}
        {...stylex.props(styles.phoneTimes, quiet && styles.phoneTimesAway)}
      >
        <StandRing stand={stand} over={status === 'archived'} size="head" />
      </button>
      <RoundSwitcher batchId={batchId} from="below" elsewhere={elsewhere}>
        <button type="button" {...stylex.props(styles.phoneRound)}>
          <VisuallyHidden>{m.batch_switch()}</VisuallyHidden>
          <span {...stylex.props(styles.phoneLines)}>
            <span {...stylex.props(styles.phoneWord, styles.phoneName)}>{name}</span>
            <span {...stylex.props(styles.phoneStand, quiet && styles.phoneStandAway)}>
              {lost && live !== null ? (
                <span {...stylex.props(styles.soon)}>{m.batch_line({ state: live.state })}</span>
              ) : (
                <>
                  <span {...stylex.props(styles.phoneWord)}>
                    {standWord({ stand, stages, status })}
                  </span>
                  {stand.text !== null && (
                    <span {...stylex.props(stand.loud !== 'open' && styles.soon)}>
                      {stand.text}
                    </span>
                  )}
                </>
              )}
            </span>
          </span>
          <ChevronsUpDownIcon aria-hidden {...stylex.props(styles.phoneSwap)} />
        </button>
      </RoundSwitcher>
    </div>
  )
}

/** with no shell around it to say in which shape, it stands as it does across a rail */
export default function RoundHead({ context }: { context?: WorkspaceContextForms }) {
  const { batchId } = usePageRouteParams('batchId')
  const query = useApiQuery(assessmentApi)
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
  // starts" is already worked out; the head only counts down to it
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
    <BatchZone zone={batch?.timezone}>
      <Shapes
        context={context}
        batchId={batchId}
        name={batch?.name}
        status={batch?.status ?? 'active'}
        pending={batch === undefined || plan.isPending}
        timeline={plan.data?.timeline}
        live={state === null ? null : { state, beat }}
      />
    </BatchZone>
  )
}

/** a stage that begins while somebody has the round open is told once, whatever page they are on */
function useStageTold(batchId: string, stand: Stand | null) {
  const seen = useRef<{ readonly batchId: string; readonly stage: string | null } | null>(null)
  const stage = stand?.stage ?? null
  useEffect(() => {
    if (stand === null) return
    const before = seen.current
    seen.current = { batchId, stage: stage?.id ?? null }
    if (before?.batchId !== batchId || stage === null || before.stage === stage.id) return
    toast(m.times_entered({ stage: stage.name }), {
      action: { label: m.times_title(), onClick: () => openTimes() },
    })
  }, [batchId, stand, stage])
}

const NONE: Parameters<typeof stagesOf>[0] = []
const NOWHERE: WorkspaceContextForms['elsewhere'] = []

function Shapes({
  context,
  batchId,
  name,
  status,
  pending,
  timeline = NONE,
  live,
}: Pick<HeadParts, 'batchId' | 'name' | 'status' | 'live'> & {
  context: WorkspaceContextForms | undefined
  pending: boolean
  timeline: Parameters<typeof stagesOf>[0] | undefined
}): ReactNode {
  const stages = useMemo(() => stagesOf(timeline), [timeline])
  const stand = useStand(stages, status)
  const asked = useTimesAsked()
  // each time it is asked for it opens anew; as it goes it stays what it was
  const [was, setWas] = useState<typeof asked>(null)
  const [shown, setShown] = useState<{ turn: number; mode: TimesMode | 'last' } | null>(null)
  if (asked !== was) {
    setWas(asked)
    if (asked !== null) setShown({ turn: (shown?.turn ?? 0) + 1, mode: asked })
  }
  useStageTold(batchId, pending ? null : stand)
  const parts: HeadParts = {
    batchId,
    elsewhere: context?.elsewhere ?? NOWHERE,
    name: pending ? undefined : name,
    stages,
    stand: pending ? null : stand,
    status,
    live,
  }
  return (
    <div data-testid="round-head" data-loading={pending || undefined}>
      <div className={context?.rail}>
        <Out xstyle={styles.outAcross} />
        <InRail {...parts} />
      </div>
      {context !== undefined && (
        <>
          <div className={context.folded}>
            <Out xstyle={styles.outOver} />
            <OverFolded {...parts} />
          </div>
          <div className={context.head}>
            <OnPhone {...parts} />
          </div>
        </>
      )}
      {shown !== null && !pending && (
        <Suspense fallback={null}>
          <TimesWindow
            key={shown.turn}
            open={asked !== null}
            asked={shown.mode}
            stages={stages}
            stand={stand}
            onClose={closeTimes}
          />
        </Suspense>
      )}
    </div>
  )
}
