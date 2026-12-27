import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { points } from '@qualy/web-table/points'
import { spanWord } from '@qualy/web-runtime/span-words'
import { useWhen } from '@qualy/web-runtime/when'
import { useDocumentNow } from '@qualy/web-runtime'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { OwnPublication, Seen } from '../api.ts'
import { Notes } from '../Notes.tsx'
import { StateMark } from '../StateMark.tsx'
import { useMoment } from '../words.ts'
import { useMark } from './mark.ts'
import * as m from '#messages'

// The head of a publication as the people in it read it: what it is called -
// which is also the way to the ones before it - what it is of, what its
// administrator says about it, and how long it is still on show.

const styles = stylex.create({
  head: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    columnGap: 56,
    rowGap: 16,
    paddingBlock: '8px 20px',
    paddingInline: 36,
  },
  headPhone: { rowGap: 14, paddingBlock: '16px 18px', paddingInline: 16 },
  said: { minWidth: 0, flexGrow: 1, flexShrink: 1, flexBasis: 460 },
  saidPhone: { flexBasis: '100%' },
  line: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 6 },
  title: {
    margin: 0,
    minWidth: 0,
    fontSize: 24,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.02em',
    overflowWrap: 'anywhere',
  },
  titlePhone: { fontSize: 22, lineHeight: '32px' },
  fact: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
  notes: { marginBlockStart: 4 },
  why: { margin: 0, marginBlockStart: 6, fontSize: 13.5, color: tokens.warningForeground },
  // ---- the way to another ----
  key: {
    display: 'inline-flex',
    // as wide as its name, and what it reaches past the edge on top of that
    maxWidth: 'calc(100% + 10px)',
    alignItems: 'center',
    gap: 8,
    marginInlineStart: -10,
    paddingInline: '10px 8px',
    borderRadius: 9,
    font: 'inherit',
    letterSpacing: 'inherit',
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  keyOpen: { backgroundColor: tokens.surfaceMuted },
  glyph: { width: 18, height: 18, flexShrink: 0, color: tokens.mutedForeground },
  menu: { maxWidth: 'calc(100vw - 24px)', gap: 0, padding: 6 },
  one: {
    boxSizing: 'border-box',
    display: 'flex',
    width: '100%',
    minHeight: 58,
    alignItems: 'center',
    gap: 12,
    paddingInline: 12,
    borderRadius: 9,
    textAlign: 'start',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: { default: 'pointer', ':disabled': 'default' },
  },
  oneOn: { backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted } },
  words: { minWidth: 0, flexGrow: 1 },
  name: { display: 'block', fontWeight: 500 },
  state: {
    marginInlineStart: 8,
    fontSize: 12.5,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  stateOpen: { color: tokens.successForeground },
  when: {
    display: 'block',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  total: { fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
  // ---- the time it has ----
  left: { boxSizing: 'border-box', minWidth: 268, maxWidth: '100%', paddingBlockStart: 7 },
  leftLine: { display: 'flex', alignItems: 'baseline', gap: 10 },
  leftName: { fontSize: 13, color: tokens.mutedForeground },
  leftFor: {
    marginInlineStart: 'auto',
    fontSize: 15,
    fontWeight: 600,
    fontVariantNumeric: 'tabular-nums',
  },
  days: { display: 'flex', gap: 3, marginBlock: '7px 6px' },
  day: { height: 6, flexGrow: 1, flexBasis: '0%', borderRadius: 1.5 },
  dayPast: { backgroundColor: tokens.foreground },
  dayOver: { backgroundColor: marks.past },
  dayAhead: { backgroundColor: marks.ahead },
  ends: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 16,
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // on a phone one line says it
  leftPhone: {
    display: 'flex',
    width: '100%',
    alignItems: 'center',
    gap: 12,
    paddingBlockStart: 0,
  },
  daysPhone: { flexGrow: 1, marginBlock: 0 },
  leftWords: { flexShrink: 0, fontSize: 13, color: tokens.mutedForeground },
  leftStrong: { fontWeight: 600, color: tokens.foreground },
})

const DAY = 86_400_000
/** a period of longer than this is told in pieces of more than a day */
const MOST_DAYS = 40

/** how much of the time it is on show has passed, a piece for each day */
const daysOf = (from: number, to: number, now: number) => {
  const many = Math.min(MOST_DAYS, Math.max(1, Math.round((to - from) / DAY)))
  const past =
    now >= to ? many : Math.min(many, Math.max(0, Math.round(((now - from) / (to - from)) * many)))
  return { many, past }
}

function TimeLeft({ seen, compact }: { seen: Seen; compact: boolean }) {
  const { moment } = useWhen()
  const now = useDocumentNow()
  const mark = useMark('time')
  const { opensAt, closesAt, state } = seen
  if (opensAt === null) return null
  const from = Date.parse(opensAt)
  const to = closesAt === null ? null : Date.parse(closesAt)
  const over = state === 'ended'
  const left = to === null ? null : Math.max(0, to - Math.max(now, from))
  const { many, past } = to === null ? { many: 1, past: 0 } : daysOf(from, to, now)
  // with no end to it there is nothing to be part of the way through
  const days = to !== null && (
    <div aria-hidden {...stylex.props(styles.days, compact && styles.daysPhone)}>
      {Array.from({ length: many }, (_, day) => (
        <span
          key={day}
          {...stylex.props(
            styles.day,
            over ? styles.dayOver : day < past ? styles.dayPast : styles.dayAhead,
          )}
        />
      ))}
    </div>
  )
  const name = over ? m.period_over() : to === null ? m.period_open() : m.period_left()
  if (compact)
    return (
      <div data-testid="time-left" {...stylex.props(styles.leftPhone, mark)}>
        {days}
        <span {...stylex.props(styles.leftWords)}>
          {over || left === null ? (
            name
          ) : (
            <>
              {m.period_leftShort()}{' '}
              <span {...stylex.props(styles.leftStrong)}>{spanWord(left)}</span>
            </>
          )}
        </span>
      </div>
    )
  return (
    <div data-testid="time-left" {...stylex.props(styles.left, mark)}>
      <div {...stylex.props(styles.leftLine)}>
        <span {...stylex.props(styles.leftName)}>{name}</span>
        {!over && left !== null && <span {...stylex.props(styles.leftFor)}>{spanWord(left)}</span>}
      </div>
      {days}
      <div {...stylex.props(styles.ends)}>
        <span>{moment(from)}</span>
        {to !== null && <span>{moment(to)}</span>}
      </div>
    </div>
  )
}

/** the name of a publication, and behind it the others there are to read */
export function PublicationChoice({
  name,
  all,
  chosen,
  onChoose,
}: {
  name: string
  all: readonly OwnPublication[]
  chosen: string
  onChoose: (id: string) => void
}) {
  const { span, moment } = useWhen()
  const [open, setOpen] = useState(false)
  if (all.length < 2) return <>{name}</>
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={m.shown_choose({ name })}
        data-testid="publication-choice"
        {...stylex.props(styles.key, open && styles.keyOpen)}
      >
        <span>{name}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph)} />
      </PopoverTrigger>
      <PopoverContent align="start" width={408} aria-label={m.shown_all()} xstyle={styles.menu}>
        {all.map((one) => {
          const from = one.opensAt === null ? null : Date.parse(one.opensAt)
          const to = one.closesAt === null ? null : Date.parse(one.closesAt)
          return (
            <button
              key={one.id}
              type="button"
              aria-current={one.id === chosen || undefined}
              // one on its way is told of and cannot be read yet
              disabled={one.state === 'scheduled'}
              onClick={() => {
                setOpen(false)
                onChoose(one.id)
              }}
              {...stylex.props(styles.one, one.id === chosen && styles.oneOn)}
            >
              <span {...stylex.props(styles.words)}>
                <span {...stylex.props(styles.name)}>
                  {one.name}
                  <span {...stylex.props(styles.state, one.state === 'open' && styles.stateOpen)}>
                    {m.state({ state: one.state })}
                  </span>
                </span>
                {from !== null && (
                  <span {...stylex.props(styles.when)}>
                    {span(from, to) ?? m.window_from({ from: moment(from) })}
                  </span>
                )}
              </span>
              {one.total !== null && (
                <span {...stylex.props(styles.total)}>{points(one.total)}</span>
              )}
            </button>
          )
        })}
      </PopoverContent>
    </Popover>
  )
}

export function PaperHead({
  seen,
  compact,
  choice,
}: {
  seen: Seen
  compact: boolean
  /** its name as the way to the others; the name alone where there is none */
  choice?: ReactNode
}) {
  const exact = useMoment()
  const mark = useMark('head')
  const { name, state, asOf, seenAt, notes, closedBy, endReason } = seen
  return (
    <header data-part="head" {...stylex.props(styles.head, compact && styles.headPhone)}>
      <div {...stylex.props(styles.said, compact && styles.saidPhone, mark)}>
        <div {...stylex.props(styles.line)}>
          <h1 {...stylex.props(styles.title, compact && styles.titlePhone)}>{choice ?? name}</h1>
          <StateMark state={state} />
          {!compact && (
            <>
              <span {...stylex.props(styles.fact)}>{m.fact_asOfAt({ at: exact(asOf) })}</span>
              {seenAt !== null && (
                <span data-testid="first-seen" {...stylex.props(styles.fact)}>
                  {m.fact_seenAt({ at: exact(seenAt) })}
                </span>
              )}
            </>
          )}
        </div>
        {notes.trim() !== '' && (
          <div {...stylex.props(styles.notes)}>
            <Notes text={notes} />
          </div>
        )}
        {state === 'ended' && closedBy === 'hand' && endReason !== null && (
          <p data-testid="publication-ended-why" {...stylex.props(styles.why)}>
            {m.shown_endedWhy({ reason: endReason })}
          </p>
        )}
        {compact && (
          <div {...stylex.props(styles.line)}>
            <span {...stylex.props(styles.fact)}>{m.fact_asOfAt({ at: exact(asOf) })}</span>
            {seenAt !== null && (
              <span {...stylex.props(styles.fact)}>{m.fact_seenAt({ at: exact(seenAt) })}</span>
            )}
          </div>
        )}
      </div>
      <TimeLeft seen={seen} compact={compact} />
    </header>
  )
}
