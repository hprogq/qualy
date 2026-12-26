import { useLayoutEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { action_close } from '@qualy/web-i18n/messages'
import { useList } from '@qualy/web-i18n'
import { FilterIcon, XIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@qualy/ui/dialog'
import {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@qualy/ui/sheet'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsBelow } from '@qualy/ui/use-mobile'
import { BatchLocalTime, ZoneNote } from '../batch/BatchZone.tsx'
import type { FlowStage } from '../batch/flow.ts'
import { useWhen } from '../batch/when.ts'
import { scopeOf } from '../desk/stages.ts'
import { OPERATION_ORDER, PERMISSION_WORDS } from '../phase/operation-words.ts'
import { useWidthOf } from '../use-width-of.ts'
import { actsOf } from './acts.ts'
import { useStageLeft } from './use-stage-left.ts'
import { ActList } from './Lists.tsx'
import { ActStrip, RoundStrip } from './marks.tsx'
import { useKeptMode } from './use-kept-mode.ts'
import { Modes } from './Modes.tsx'
import type { TimesMode } from './open.ts'
import { codesOf, useActSaid } from './said.ts'
import { placed, type Scale, scaleOf } from './scale.ts'
import type { Stand } from './stand.ts'
import * as m from '#messages'

// Everything there is to know of the times of a round, with the room it takes.
//
// Stage by stage it is a table that is read: when each runs, what was written
// about it, whom and what it is for and what may be done in it. Act by act it
// is one row for each, over the same days, with what is now and what comes. A
// stage opens each act on its own, so either is only half of the answer.

const DAY = 86_400_000
/** how many pieces the round is drawn in across the window */
const PIECES = 84

const styles = stylex.create({
  window: {
    height: 'min(860px, calc(100dvh - 72px))',
    maxHeight: 'none',
    padding: 0,
    gap: 0,
    overflow: 'hidden',
  },
  // as tall as it needs, and never so tall that the page it came from is gone
  hand: { height: '82dvh', padding: 0, borderStartStartRadius: 20, borderStartEndRadius: 20 },
  grip: {
    width: 36,
    height: 4,
    marginInline: 'auto',
    marginBlockEnd: 2,
    borderRadius: 2,
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 30%, transparent)`,
  },
  head: {
    display: 'grid',
    flexShrink: 0,
    gridTemplateColumns: 'minmax(0, 1fr) auto minmax(0, 1fr)',
    alignItems: 'center',
    paddingBlock: '18px 16px',
    paddingInline: 32,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  headHand: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 10,
    paddingBlock: '10px 14px',
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  headLine: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  names: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'baseline',
    columnGap: 14,
  },
  title: { fontSize: 20, lineHeight: '30px', fontWeight: 600, letterSpacing: '-0.015em' },
  about: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  shut: { justifySelf: 'end', marginInlineEnd: -8 },
  shutHand: { width: 44, height: 44, marginInlineEnd: -10 },
  body: {
    position: 'relative',
    minHeight: 0,
    flexGrow: 1,
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    padding: 0,
  },
  foot: { paddingBlock: '14px 24px', paddingInline: { default: 32, [breakpoints.phone]: 20 } },
  // ---- stage by stage ----
  table: { margin: 0, padding: 0, listStyle: 'none' },
  row: {
    display: 'grid',
    columnGap: 28,
    rowGap: 9,
    gridTemplateColumns: {
      default: 'minmax(0, 1.2fr) minmax(0, 1.9fr) minmax(0, 2.6fr) minmax(0, 2fr)',
      [breakpoints.phone]: 'minmax(0, 1fr)',
      [breakpoints.tablet]: 'minmax(0, 1fr)',
    },
    paddingBlock: { default: '18px 19px', [breakpoints.phone]: '16px 18px' },
    paddingInline: { default: 32, [breakpoints.phone]: 20 },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  rowHere: { backgroundColor: tokens.surfaceInset },
  heads: {
    display: { default: 'grid', [breakpoints.phone]: 'none', [breakpoints.tablet]: 'none' },
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    paddingBlock: 9,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 600,
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.surfaceInset,
  },
  stage: {
    display: { default: 'grid', [breakpoints.phone]: 'flex', [breakpoints.tablet]: 'flex' },
    alignContent: 'start',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: { default: 1, [breakpoints.phone]: 12, [breakpoints.tablet]: 12 },
  },
  stageName: {
    margin: 0,
    fontSize: { default: 15, [breakpoints.phone]: 17 },
    lineHeight: '23px',
    fontWeight: 600,
    overflowWrap: 'anywhere',
  },
  left: {
    display: 'flex',
    flexWrap: 'wrap',
    columnGap: 10,
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  hereWord: { fontWeight: 500, color: tokens.foreground },
  soon: { fontWeight: 600, color: tokens.warningForeground },
  time: {
    display: { default: 'grid', [breakpoints.phone]: 'flex', [breakpoints.tablet]: 'flex' },
    flexWrap: 'wrap',
    alignContent: 'start',
    alignItems: 'center',
    columnGap: 16,
    rowGap: { default: 8, [breakpoints.phone]: 4, [breakpoints.tablet]: 4 },
    marginBlockStart: { default: 1, [breakpoints.phone]: -6, [breakpoints.tablet]: -6 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '21px',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  days: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    fontSize: 12.5,
    lineHeight: '14px',
    color: tokens.mutedForeground,
    whiteSpace: 'nowrap',
  },
  dayRow: { display: 'flex', gap: 2 },
  dayMark: { width: 7, height: 8, borderRadius: 1.5, backgroundColor: marks.ahead },
  dayPast: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 32%, transparent)` },
  dayHere: { backgroundColor: tokens.foreground },
  daySoon: { backgroundColor: marks.due },
  dayLater: { backgroundColor: `color-mix(in oklab, ${tokens.foreground} 20%, transparent)` },
  says: {
    display: 'grid',
    alignContent: 'start',
    gap: 7,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '22px', [breakpoints.phone]: '23px' },
    color: tokens.surfaceMutedForeground,
    overflowWrap: 'anywhere',
  },
  paragraph: { margin: 0, whiteSpace: 'pre-line' },
  scope: {
    display: 'flex',
    gap: 6,
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
    fontWeight: 500,
    color: tokens.foreground,
  },
  scopeGlyph: {
    width: 13,
    height: 13,
    flexShrink: 0,
    marginBlockStart: 4,
    color: tokens.mutedForeground,
  },
  opens: {
    display: 'flex',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: 6,
    margin: 0,
    padding: 0,
    listStyle: 'none',
  },
  act: {
    height: { default: 26, [breakpoints.phone]: 30 },
    paddingInline: 9,
    borderRadius: 7,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: { default: '26px', [breakpoints.phone]: '30px' },
    whiteSpace: 'nowrap',
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  actHere: { color: tokens.primaryForeground, backgroundColor: tokens.primary, boxShadow: 'none' },
  over: { color: tokens.mutedForeground },
  none: { margin: 0, fontSize: 13, lineHeight: '24px', color: tokens.mutedForeground },
  // ---- act by act ----
  acts: {
    display: 'grid',
    gridTemplateColumns: '180px minmax(0, 1fr) 168px 196px',
    columnGap: 26,
    margin: 0,
    paddingBlockStart: 20,
    paddingInline: 32,
  },
  corner: { alignSelf: 'end', fontSize: 13, lineHeight: '18px', color: tokens.mutedForeground },
  axis: { position: 'relative', paddingBlockStart: 22 },
  axisNames: {
    position: 'absolute',
    insetBlockStart: 0,
    insetInline: 0,
    height: 18,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  axisDays: {
    position: 'relative',
    height: 18,
    marginBlockStart: 10,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  word: { position: 'absolute', whiteSpace: 'nowrap' },
  wordHere: { fontWeight: 600, color: tokens.foreground },
  today: { fontWeight: 500, color: tokens.foreground, transform: 'translateX(-50%)' },
  actRow: {
    display: 'grid',
    gridColumn: '1 / -1',
    gridTemplateColumns: 'subgrid',
    alignItems: 'center',
    minHeight: 62,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  actFirst: { marginBlockStart: 14 },
  actNames: { display: 'grid', minWidth: 0 },
  actName: { fontSize: 14, lineHeight: '21px', fontWeight: 500 },
  small: { fontSize: 12.5, lineHeight: '18px', color: tokens.mutedForeground },
  stand: { display: 'grid', fontSize: 13, lineHeight: '20px', fontVariantNumeric: 'tabular-nums' },
  standNow: { fontSize: 14, fontWeight: 500 },
  standOff: { fontWeight: 400, color: tokens.surfaceMutedForeground },
  only: { display: 'flex', alignItems: 'baseline', gap: 4 },
  onlyGlyph: { width: 11, height: 11, flexShrink: 0, alignSelf: 'center' },
  roomy: { paddingBlock: 8, paddingInline: { default: 32, [breakpoints.phone]: 20 } },
})

/** the days of one stage, a piece for each, as far as they have gone */
function StageDays({ stage, stand }: { stage: FlowStage; stand: Stand }) {
  if (stage.at === null || stage.until === null) return null
  const days = Math.max(1, Math.round((stage.until - stage.at) / DAY))
  const here = stage.status === 'current'
  const gone = stage.status === 'ended' ? days : here ? Math.floor((stand.now - stage.at) / DAY) : 0
  return (
    <span {...stylex.props(styles.days)}>
      {/* a piece for every day while they can be counted at a glance */}
      {days <= 20 && (
        <span aria-hidden {...stylex.props(styles.dayRow)}>
          {Array.from({ length: days }, (_, day) => (
            <span
              key={day}
              {...stylex.props(
                styles.dayMark,
                day < gone
                  ? styles.dayPast
                  : here
                    ? stand.loud === 'open'
                      ? styles.dayHere
                      : styles.daySoon
                    : styles.dayLater,
              )}
            />
          ))}
        </span>
      )}
      {m.times_days({ count: days })}
    </span>
  )
}

function StageTable({ stages, stand }: { stages: readonly FlowStage[]; stand: Stand }) {
  const when = useWhen()
  const listed = useList()
  const leftOf = useStageLeft(stages, stand)
  const here = useRef<HTMLLIElement>(null)
  const heads = useRef<HTMLLIElement>(null)
  // opened at the stage in force, under the heads of the columns
  useLayoutEffect(() => {
    const row = here.current
    const seat = row?.offsetParent
    if (row !== null && seat instanceof HTMLElement)
      seat.scrollTop = row.offsetTop - (heads.current?.offsetHeight ?? 0)
  }, [stand.index])
  const spanOf = (stage: FlowStage) =>
    stage.at === null
      ? stage.note.trim() === ''
        ? m.desk_noTime()
        : stage.note
      : stage.until !== null
        ? m.desk_span({ from: when.moment(stage.at), to: when.until(stage.until) })
        : stage.status === 'ended' || stage === stages.at(-1)
          ? m.times_from({ at: when.moment(stage.at) })
          : m.desk_openEnded({ at: when.moment(stage.at) })
  return (
    <ol data-testid="times-table" {...stylex.props(styles.table)}>
      <li ref={heads} aria-hidden {...stylex.props(styles.row, styles.heads)}>
        <span>{m.times_stage()}</span>
        <span>{m.times_time()}</span>
        <span>{m.times_says()}</span>
        <span>{m.times_opens()}</span>
      </li>
      {stages.map((stage, index) => {
        const now = stage.status === 'current'
        const over = stage.status === 'ended'
        const opens = OPERATION_ORDER.filter((code) => stage.operations?.includes(code) === true)
        const scope = scopeOf(stage, listed)
        return (
          <li
            key={stage.id}
            ref={now ? here : null}
            data-status={stage.status}
            {...(now ? { 'aria-current': 'step' as const } : {})}
            {...stylex.props(styles.row, now && styles.rowHere)}
          >
            <div {...stylex.props(styles.stage)}>
              <h3 {...stylex.props(styles.stageName, over && styles.over)}>{stage.name}</h3>
              <span {...stylex.props(styles.left, now && stand.loud !== 'open' && styles.soon)}>
                {now && <span {...stylex.props(styles.hereWord)}>{m.times_here()}</span>}
                {leftOf(index)}
              </span>
            </div>
            <div {...stylex.props(styles.time)}>
              {stage.at === null ? (
                <span>{spanOf(stage)}</span>
              ) : (
                <BatchLocalTime at={stage.at} until={stage.until}>
                  {spanOf(stage)}
                </BatchLocalTime>
              )}
              <StageDays stage={stage} stand={stand} />
            </div>
            <div {...stylex.props(styles.says, over && styles.over)}>
              {stage.description.trim() !== '' && (
                <p {...stylex.props(styles.paragraph)}>{stage.description}</p>
              )}
              {scope.map((says) => (
                <p key={says} data-scope {...stylex.props(styles.scope)}>
                  <FilterIcon aria-hidden {...stylex.props(styles.scopeGlyph)} />
                  {says}
                </p>
              ))}
            </div>
            {opens.length === 0 ? (
              <p {...stylex.props(styles.none)}>{m.times_opensNone()}</p>
            ) : (
              <ul aria-label={m.times_opens()} {...stylex.props(styles.opens)}>
                {opens.map((code) => (
                  <li
                    key={code}
                    data-act={code}
                    title={PERMISSION_WORDS[code].hint()}
                    {...stylex.props(styles.act, now && styles.actHere, over && styles.over)}
                  >
                    {PERMISSION_WORDS[code].label()}
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}

function ActTable({
  stages,
  stand,
  scale,
}: {
  stages: readonly FlowStage[]
  stand: Stand
  scale: Scale | null
}) {
  const when = useWhen()
  const said = useActSaid(stages, stand.now)
  const [measure, wide] = useWidthOf()
  const rows = actsOf(codesOf(stages), stages, false)
  const names = scale === null ? null : placed(scale, stand.index, wide ?? 620)
  const first = stages.find((stage) => stage.at !== null)
  const seat = (piece: number) => `${((piece / (scale?.count ?? 1)) * 100).toFixed(3)}%`
  const todayAt = scale === null ? 0 : (scale.today + 0.5) / scale.count
  return (
    <div
      role="table"
      aria-label={m.times_byAct()}
      data-testid="times-matrix"
      {...stylex.props(styles.acts)}
    >
      <span {...stylex.props(styles.corner)}>{m.times_stage()}</span>
      <span ref={measure} aria-hidden {...stylex.props(styles.axis)}>
        {scale !== null && (
          <>
            <span {...stylex.props(styles.axisNames)}>
              {scale.stages
                .filter(({ index }) => names?.has(index))
                .map(({ index, name, seat: at }) => (
                  <span
                    key={index}
                    style={{ left: seat(at) }}
                    {...stylex.props(styles.word, index === stand.index && styles.wordHere)}
                  >
                    {name}
                  </span>
                ))}
            </span>
            <RoundStrip scale={scale} low={10} high={16} />
          </>
        )}
      </span>
      <span {...stylex.props(styles.corner)}>{m.times_now()}</span>
      <span {...stylex.props(styles.corner)}>{m.times_then()}</span>
      {rows.map(([code], index) => {
        const { kind, now, after, only } = said(code!)
        const open = kind !== 'shut' && kind !== 'ahead'
        const words = PERMISSION_WORDS[code!]
        return (
          <div
            key={code}
            role="row"
            data-act={code}
            data-kind={kind}
            {...stylex.props(styles.actRow, index === 0 && styles.actFirst)}
          >
            <span role="rowheader" {...stylex.props(styles.actNames)}>
              <span {...stylex.props(styles.actName, !open && styles.standOff)}>
                {words.label()}
              </span>
              <span {...stylex.props(styles.small)}>{words.hint()}</span>
            </span>
            <span role="cell">
              {scale !== null && (
                <ActStrip scale={scale} code={code!} stages={stages} now={stand.now} height={12} />
              )}
            </span>
            <span role="cell" {...stylex.props(styles.stand)}>
              <span
                {...stylex.props(
                  styles.standNow,
                  !open && styles.standOff,
                  (kind === 'soon' || kind === 'last') && styles.soon,
                )}
              >
                {now.text}
              </span>
              {now.at !== null && <span {...stylex.props(styles.small)}>{now.at}</span>}
            </span>
            <span role="cell" {...stylex.props(styles.stand, styles.standOff)}>
              {after === null ? (
                <span {...stylex.props(styles.small)}>{m.times_never()}</span>
              ) : (
                <>
                  <span>{after.text}</span>
                  {only !== null ? (
                    <span {...stylex.props(styles.small, styles.only)}>
                      <FilterIcon aria-hidden {...stylex.props(styles.onlyGlyph)} />
                      {m.times_only({ items: only })}
                    </span>
                  ) : (
                    after.at !== null && <span {...stylex.props(styles.small)}>{after.at}</span>
                  )}
                </>
              )}
            </span>
          </div>
        )
      })}
      <span />
      <span aria-hidden {...stylex.props(styles.axisDays)}>
        {scale !== null && first?.at != null && (
          <>
            {todayAt > 0.2 && <span {...stylex.props(styles.word)}>{when.day(first.at)}</span>}
            <span
              style={{ left: `${(Math.min(0.92, Math.max(0.08, todayAt)) * 100).toFixed(3)}%` }}
              {...stylex.props(styles.word, styles.today)}
            >
              {m.deadline_today({ day: when.day(stand.now) })}
            </span>
          </>
        )}
      </span>
    </div>
  )
}

export default function TimesWindow({
  open,
  asked,
  stages,
  stand,
  onClose,
}: {
  open: boolean
  asked: TimesMode | 'last'
  stages: readonly FlowStage[]
  stand: Stand
  onClose: () => void
}) {
  const last = useKeptMode()
  const [mode, setMode] = useState<TimesMode>(asked === 'last' ? last : asked)
  const hand = useIsBelow(768)
  const narrow = useIsBelow(1024)
  const scale = scaleOf(stages, stand.now, hand ? 40 : PIECES)
  const about =
    stand.stage === null
      ? m.times_aboutCount({ count: stages.length })
      : m.times_about({ count: stages.length, stage: stand.stage.name })
  const change = (next: boolean) => {
    if (!next) onClose()
  }
  const table = (
    <>
      {mode === 'stage' ? (
        <StageTable stages={stages} stand={stand} />
      ) : narrow ? (
        <div {...stylex.props(styles.roomy)}>
          <ActList stages={stages} scale={scale} now={stand.now} roomy />
        </div>
      ) : (
        <ActTable stages={stages} stand={stand} scale={scale} />
      )}
      <div {...stylex.props(styles.foot)}>
        <ZoneNote />
      </div>
    </>
  )
  if (hand)
    return (
      <Sheet open={open} onOpenChange={change}>
        <SheetContent side="bottom" showCloseButton={false} xstyle={styles.hand}>
          <SheetHeader className={stylex.props(styles.headHand).className}>
            <span aria-hidden {...stylex.props(styles.grip)} />
            <div {...stylex.props(styles.headLine)}>
              <div>
                <SheetTitle className={stylex.props(styles.title).className}>
                  {m.times_title()}
                </SheetTitle>
                <span {...stylex.props(styles.about)}>{about}</span>
              </div>
              <SheetClose asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={action_close()}
                  className={stylex.props(styles.shutHand).className}
                >
                  <XIcon />
                </Button>
              </SheetClose>
            </div>
            <Modes mode={mode} onMode={setMode} />
          </SheetHeader>
          <SheetBody key={mode} xstyle={styles.body} data-testid="times-body">
            {table}
          </SheetBody>
        </SheetContent>
      </Sheet>
    )
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent
        size="min(1240px, calc(100vw - 96px))"
        restfulFocus
        showCloseButton={false}
        xstyle={styles.window}
      >
        <header {...stylex.props(styles.head)}>
          <div {...stylex.props(styles.names)}>
            <DialogTitle className={stylex.props(styles.title).className}>
              {m.times_title()}
            </DialogTitle>
            <span {...stylex.props(styles.about)}>{about}</span>
          </div>
          <Modes mode={mode} onMode={setMode} />
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={action_close()}
              className={stylex.props(styles.shut).className}
            >
              <XIcon />
            </Button>
          </DialogClose>
        </header>
        <div key={mode} data-testid="times-body" {...stylex.props(styles.body)}>
          {table}
        </div>
      </DialogContent>
    </Dialog>
  )
}
