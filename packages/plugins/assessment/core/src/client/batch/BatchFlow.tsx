import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { action_close } from '@qualy/web-i18n/messages'
import { FilterIcon, MoreVerticalIcon, XIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@qualy/ui/dialog'
import {
  Timeline,
  TimelineContent,
  TimelineDate,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineSeparator,
  TimelineTitle,
} from '@qualy/ui/timeline'

import { stagesOf, type FlowEntry, type FlowStage } from './flow.ts'
import { useWhen } from './when.ts'
import { BatchLocalTime, ZoneNote } from './BatchZone.tsx'
import { OPERATION_GROUPS, PERMISSION_WORDS } from '../phase/operation-words.ts'
import * as m from '#messages'

// The stages of the round, drawn twice.
//
// A wide screen has spare width and no spare height, so the flow takes a
// column beside the page and runs down it. A phone has the opposite: height
// is what the reader is spending, and sideways scrolling is cheap - so the
// same timeline turns on its side and opens on the stage the round is
// actually in, rather than at the beginning of a history nobody asked for.
//
// The dates and description are on the page. The reader can open the
// longer operation list with a press, including on a touch screen.
//
// The rail component styles itself by orientation, which a compiled style
// cannot read from inside it - so the two layouts tell their own parts which
// one they are, rather than asking the DOM.

// a mark that keeps moving, because this is the one stage that is happening
// rather than recorded
const flow = stylex.create({
  // the hairline rail: at two pixels it read as a ruled margin down the page
  // and out-shouted the words beside it. Thickness is the cross axis, so the
  // two directions state it on different properties - a width given to the
  // sideways rail is its LENGTH, and the strip's rail vanished to a speck.
  rail: { backgroundColor: `color-mix(in oklab, ${tokens.border} 50%, transparent)` },
  railUpright: { width: 1 },
  railAcross: { height: 1 },
  marker: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    backgroundColor: tokens.background,
  },
  foldItem: { marginInlineStart: 24, paddingBottom: 16 },
  foldMark: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    backgroundColor: tokens.background,
    color: `color-mix(in oklab, ${tokens.mutedForeground} 50%, transparent)`,
  },
  item: { marginInlineStart: 24, overflowWrap: 'anywhere' },
  head: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 8, rowGap: 4 },
  titleNow: { color: tokens.foreground },
  titleLater: { fontWeight: 400, color: tokens.mutedForeground },
  titleDone: {
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  date: { marginTop: 4, marginBottom: 0, fontWeight: 400, fontVariantNumeric: 'tabular-nums' },
  faded: { color: tokens.mutedForeground },
  note: { marginTop: 4, fontSize: 12, lineHeight: '1rem' },
})

const ping = stylex.keyframes({
  '75%': { transform: 'scale(2)', opacity: 0 },
  '100%': { transform: 'scale(2)', opacity: 0 },
})

const styles = stylex.create({
  stageClickable: {
    position: 'relative',
    borderRadius: tokens.radiusMd,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    boxShadow: { default: 'none', ':hover': `0 0 0 6px ${tokens.surfaceMuted}` },
  },
  operationsTrigger: {
    position: 'static',
    display: 'inline',
    maxWidth: '100%',
    padding: 0,
    borderWidth: 0,
    borderRadius: 2,
    backgroundColor: 'transparent',
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    overflowWrap: 'anywhere',
    cursor: 'pointer',
    '::after': {
      content: '""',
      position: 'absolute',
      inset: 0,
      borderRadius: tokens.radiusMd,
    },
  },
  operationsPanel: {
    maxHeight: 'min(38rem, calc(100dvh - 2rem))',
    overflow: 'hidden',
    padding: 0,
    gap: 0,
    overflowWrap: 'anywhere',
  },
  operationsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingInlineStart: 20,
    paddingInlineEnd: 12,
    paddingBlock: 10,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surfaceMuted,
  },
  operationsClose: { flexShrink: 0 },
  operationsBody: {
    display: 'flex',
    minHeight: 0,
    flexDirection: 'column',
    gap: 14,
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    margin: 0,
    paddingInline: 20,
    paddingBlock: 16,
  },
  operationGroup: { fontSize: 12, fontWeight: 600, margin: 0 },
  operationList: {
    display: 'grid',
    gap: 8,
    marginTop: 6,
    marginBottom: 0,
    marginInlineStart: 2,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.divider,
    paddingInlineStart: 12,
    listStyleType: 'none',
  },
  operationName: { display: 'block', fontWeight: 500 },
  operationHint: { display: 'block', color: tokens.mutedForeground },
  operationContext: { margin: 0, color: tokens.mutedForeground },
  scopeAction: { position: 'relative', zIndex: 1 },
  detailsHint: {
    color: tokens.mutedForeground,
    fontSize: 12,
    marginBlock: 0,
  },
  pulse: {
    position: 'absolute',
    width: 10,
    height: 10,
    display: {
      default: 'block',
      '@media (prefers-reduced-motion: reduce)': 'none',
    },
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 25%, transparent)`,
    animationName: ping,
    animationDuration: '2.6s',
    animationTimingFunction: 'cubic-bezier(0, 0, 0.2, 1)',
    animationIterationCount: 'infinite',
  },
  dot: {
    position: 'relative',
    borderRadius: '9999px',
  },
  dotEnded: {
    width: 8,
    height: 8,
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 25%, transparent)`,
  },
  dotCurrent: {
    width: 10,
    height: 10,
    backgroundColor: tokens.foreground,
  },
  dotFuture: {
    width: 8,
    height: 8,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
    backgroundColor: tokens.background,
  },
  // the word, not only the dot: three shades of grey on a rail are a legend
  // nobody was given
  stageBadge: {
    flexShrink: 0,
    paddingInline: 6,
    paddingBlock: 0,
    fontSize: 10,
    fontWeight: 400,
  },
  // what is over wears the faintest ground of the three, and says so in its
  // word: its words stay the secondary grey every small text is written in,
  // since a stage drawn fainter than that could not be read
  stageBadgeEnded: {
    backgroundColor: `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    color: tokens.mutedForeground,
  },
  stageBadgeFuture: {
    backgroundColor: 'transparent',
    color: tokens.mutedForeground,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  quietNote: {
    fontSize: 14,
    color: tokens.mutedForeground,
  },
  // the colour of the notes around it, so an ended stage fades with the rest
  // of its row; what makes it the first thing read is its weight
  scopeLine: {
    display: 'inline-flex',
    alignItems: 'flex-start',
    gap: 5,
    fontWeight: 500,
  },
  scopeToggle: {
    marginInlineStart: 6,
    padding: 0,
    borderWidth: 0,
    backgroundColor: 'transparent',
    fontFamily: 'inherit',
    fontSize: 'inherit',
    fontWeight: 400,
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
    textDecorationLine: 'underline',
    textDecorationColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
    textUnderlineOffset: 2,
    cursor: 'pointer',
  },
  scopeWords: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 2,
  },
  scopeGlyph: {
    width: 12,
    height: 12,
    flexShrink: 0,
    marginTop: 2,
    color: tokens.mutedForeground,
  },
  zone: {
    display: 'block',
    marginTop: 24,
  },
  foldIcon: {
    width: 14,
    height: 14,
  },
  foldButton: {
    marginTop: -2,
    textAlign: 'left',
    fontSize: 12,
    color: {
      default: tokens.mutedForeground,
      ':hover': tokens.foreground,
    },
    textDecorationLine: {
      default: 'none',
      ':hover': 'underline',
    },
    textUnderlineOffset: 2,
  },
})

/**
 * When a stage runs.
 *
 * Every stage says something here, including the ones nobody has scheduled:
 * a blank where a date belongs reads as a screen that failed rather than as
 * a decision still to be made. When available, the reason it is still
 * waiting is more informative than the generic pending label.
 */
const useSaid = () => {
  const when = useWhen()

  return (stage: FlowStage): string => {
    if (stage.at === null) {
      return stage.note.trim() === '' ? m.flow_pending() : stage.note
    }
    return when.span(stage.at, stage.until) ?? m.flow_fromPending({ when: when.moment(stage.at) })
  }
}

/**
 * Done, doing, and not yet - as one mark in three weights.
 *
 * No tick and no colour: the three states differ in how solid the dot is,
 * which is enough to read a rail by and leaves the page's one accent for
 * things a reader has to act on.
 */
function Marker({ status }: { status: FlowStage['status'] }) {
  return (
    <TimelineIndicator xstyle={flow.marker}>
      {status === 'current' && <span aria-hidden {...stylex.props(styles.pulse)} />}
      <span
        {...stylex.props(
          styles.dot,
          status === 'ended' && styles.dotEnded,
          status === 'current' && styles.dotCurrent,
          status === 'future' && styles.dotFuture,
        )}
      />
    </TimelineIndicator>
  )
}

/** how many stages are behind the reader, which is what a timeline colours */
const reachedIn = (stages: readonly FlowStage[]) => {
  const at = stages.findIndex((stage) => stage.status === 'current')
  return at === -1 ? stages.filter((stage) => stage.status === 'ended').length : at + 1
}

const STATUS = {
  ended: m.flow_statusEnded,
  current: m.flow_statusCurrent,
  future: m.flow_statusFuture,
} as const

/**
 * How many item names a stage says before the rest wait for a press. A
 * stage that reopens one section can name a dozen questions, and a rail
 * that spells them all out pushes every stage after it off the screen.
 */
const NAMED_ITEMS = 3

/** the items a stage alone opens: a few by name, the rest on request */
function ScopeItems({ names }: { names: readonly string[] }) {
  const listOf = useList()
  const [whole, setWhole] = useState(false)
  const folds = names.length > NAMED_ITEMS
  const shown = folds && !whole ? names.slice(0, NAMED_ITEMS) : names
  return (
    <span
      // how many the stage opens and how many of them are named, as facts
      data-testid="stage-scope-items"
      data-count={String(names.length)}
      data-named={String(shown.length)}
    >
      {names.length === 0
        ? m.flow_scopeSome()
        : shown.length < names.length
          ? m.flow_scopeFirst({ count: names.length, items: listOf(shown) })
          : m.flow_scopeItems({ items: listOf(shown) })}
      {folds && (
        <button
          type="button"
          aria-expanded={whole}
          onClick={() => setWhole((open) => !open)}
          {...stylex.props(styles.scopeToggle, styles.scopeAction)}
        >
          {(whole ? m.flow_scopeFewer : m.flow_scopeAll)()}
        </button>
      )}
    </span>
  )
}

function StageName({ stage, when }: { stage: FlowStage; when: string }) {
  const opened = new Set(stage.operations)
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          {...stylex.props(styles.operationsTrigger)}
          aria-label={m.flow_operationsFor({ stage: stage.name })}
          aria-haspopup="dialog"
          data-testid="stage-operations"
        >
          {stage.name}
        </button>
      </DialogTrigger>
      <DialogContent
        size="28rem"
        restfulFocus
        showCloseButton={false}
        xstyle={styles.operationsPanel}
      >
        <DialogHeader xstyle={styles.operationsHead}>
          <DialogTitle>{stage.name}</DialogTitle>
          <DialogClose asChild>
            <Button
              data-slot="dialog-close"
              variant="ghost"
              size="icon-sm"
              className={stylex.props(styles.operationsClose).className}
              aria-label={action_close()}
            >
              <XIcon aria-hidden />
            </Button>
          </DialogClose>
        </DialogHeader>
        <DialogBody tabIndex={0} xstyle={styles.operationsBody}>
          <p {...stylex.props(styles.operationContext)}>{when}</p>
          {stage.description !== '' && (
            <p {...stylex.props(styles.operationContext)}>{stage.description}</p>
          )}
          {stage.operations !== undefined && (
            <>
              <p {...stylex.props(styles.operationGroup)}>{m.flow_operationsTitle()}</p>
              {opened.size === 0 && <p>{m.flow_operationsNone()}</p>}
            </>
          )}
          {OPERATION_GROUPS.map(({ key, name, codes }) => {
            const visible = codes.filter((code) => opened.has(code))
            if (visible.length === 0) return null
            return (
              <div key={key}>
                <p {...stylex.props(styles.operationGroup)}>{name()}</p>
                <ul {...stylex.props(styles.operationList)}>
                  {visible.map((code) => (
                    <li key={code} data-operation={code}>
                      <span {...stylex.props(styles.operationName)}>
                        {PERMISSION_WORDS[code].label()}
                      </span>
                      <span {...stylex.props(styles.operationHint)}>
                        {PERMISSION_WORDS[code].hint()}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

/** one stage, said the same way whichever direction the timeline runs */
function Stage({ stage, upright }: { stage: FlowStage; upright: boolean }) {
  const said = useSaid()
  const when = said(stage)

  const faded = stage.status === 'ended'
  return (
    <>
      <Marker status={stage.status} />
      {/* a hairline, not a bar: at two pixels the rail read as a ruled
          margin down the page and out-shouted the words beside it */}
      <TimelineSeparator xstyle={[flow.rail, upright ? flow.railUpright : flow.railAcross]} />
      <div {...stylex.props(styles.stageClickable)}>
        <TimelineHeader xstyle={flow.head}>
          <TimelineTitle
            xstyle={[
              stage.status === 'current' && flow.titleNow,
              stage.status === 'future' && flow.titleLater,
              stage.status === 'ended' && flow.titleDone,
            ]}
          >
            <StageName stage={stage} when={when} />
          </TimelineTitle>
          <Badge
            variant={stage.status === 'current' ? 'default' : 'secondary'}
            className={
              stylex.props(
                styles.stageBadge,
                stage.status === 'ended' && styles.stageBadgeEnded,
                stage.status === 'future' && styles.stageBadgeFuture,
              ).className
            }
          >
            {STATUS[stage.status]()}
          </Badge>
        </TimelineHeader>
        {/* the whole row fades together, not only its name: a finished stage
          with a full-strength date under a pale title reads as two stages */}
        <TimelineDate
          xstyle={[flow.date, stage.status === 'ended' && flow.faded]}
          // whether this stage has a time at all, said as a fact: the sentence
          // under it is copy, and "no time yet" is not
          data-testid="stage-when"
          data-when={stage.at === null ? 'unscheduled' : 'scheduled'}
        >
          {stage.at === null ? (
            when
          ) : (
            <BatchLocalTime at={stage.at} until={stage.until}>
              {when}
            </BatchLocalTime>
          )}
        </TimelineDate>
        {/* who and what the stage is for, when that is not everybody and
          everything: a stage that reopens one question is a different stage
          from one that opens the paper, and it says so before anything else */}
        {(stage.onlyItems !== null || stage.somePeople) && (
          <TimelineContent
            xstyle={[flow.note, faded && flow.faded]}
            data-testid="stage-scope"
            data-items={stage.onlyItems === null ? 'all' : String(stage.onlyItems.length)}
            data-people={stage.somePeople ? 'limited' : 'all'}
            // for a reader on the roster, whether the stage admits them: the
            // line says so in their own terms rather than about "some people"
            data-reader={stage.forReader === null ? undefined : stage.forReader ? 'in' : 'out'}
          >
            <span {...stylex.props(styles.scopeLine)}>
              <FilterIcon aria-hidden {...stylex.props(styles.scopeGlyph)} />
              <span {...stylex.props(styles.scopeWords)}>
                {stage.onlyItems !== null && <ScopeItems names={stage.onlyItems} />}
                {stage.somePeople && (
                  <span>
                    {(stage.forReader === true
                      ? m.flow_scopeYou
                      : stage.forReader === false
                        ? m.flow_scopeNotYou
                        : m.flow_scopePeople)()}
                  </span>
                )}
              </span>
            </span>
          </TimelineContent>
        )}
        {stage.description !== '' && (
          <TimelineContent xstyle={[flow.note, faded && flow.faded]}>
            {stage.description}
          </TimelineContent>
        )}
      </div>
    </>
  )
}

/**
 * The flow down a column, for a screen with width to spare.
 *
 * `keepPast` folds the stages further back than that: a round of eight ends
 * with the stage in hand pushed off the bottom of the rail, and a reader who
 * has to scroll to find where the round is has been told nothing by a column
 * that exists to tell them exactly that. What is folded is always the past,
 * never what is still to come, and it opens in one click.
 */
export function BatchFlow({
  timeline,
  keepPast,
  xstyle,
}: {
  timeline: readonly FlowEntry[]
  /** how many finished stages to keep above the one in hand */
  keepPast?: number
  xstyle?: stylex.StyleXStyles
}) {
  const [opened, setOpened] = useState(false)
  const stages = stagesOf(timeline)
  if (stages.length === 0) {
    return <p {...stylex.props(styles.quietNote, xstyle)}>{m.batch_noStages()}</p>
  }

  const here = stages.findIndex((stage) => stage.status === 'current')
  // folding one row saves a row and costs a control, so it starts at two
  const folded = opened || keepPast === undefined || here === -1 ? 0 : Math.max(0, here - keepPast)
  const shown = folded > 1 ? stages.slice(folded) : stages

  return (
    <>
      <Timeline value={reachedIn(stages)} markOffset={10} xstyle={xstyle}>
        {folded > 1 && (
          <TimelineItem step={0} xstyle={flow.foldItem}>
            <TimelineIndicator xstyle={flow.foldMark}>
              <MoreVerticalIcon className={stylex.props(styles.foldIcon).className} />
            </TimelineIndicator>
            <TimelineSeparator xstyle={[flow.rail, flow.railUpright]} />
            <button
              type="button"
              {...stylex.props(styles.foldButton)}
              // how many stages are folded away, as the number rather than as
              // the sentence carrying it
              data-testid="flow-fold"
              data-count={String(folded)}
              onClick={() => setOpened(true)}
            >
              {m.flow_earlier({ count: folded })}
            </button>
          </TimelineItem>
        )}
        {shown.map((stage, index) => (
          <TimelineItem key={stage.id} step={folded + index + 1} xstyle={flow.item}>
            <Stage stage={stage} upright />
          </TimelineItem>
        ))}
      </Timeline>
      {/* whose clock the dates above are on, under the last of them */}
      <ZoneNote xstyle={styles.zone} />
      <p {...stylex.props(styles.detailsHint)}>{m.flow_detailsHint()}</p>
    </>
  )
}
