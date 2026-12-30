import { type ReactNode, useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { action_retry } from '@qualy/web-i18n/messages'
import { yearIn } from './days.ts'
import { rounds as at } from './rounds.stylex.ts'
import { endedAtOf, type Others, type Round } from './round.ts'
import { RoundLine } from './RoundLine.tsx'
import { useRestEnded } from './use-rest.ts'
import * as m from '#messages'

// The others, in groups: those under way on a sheet of their own, and on the
// ground those still being set up and those that are over.
//
// Beside the round in front they scroll by themselves, and there may be very
// many of either kind. The names of the groups stay in sight then, at the top
// or the foot, whichever way their rounds are, and lead to them.

/** as many as are over before they are told year by year */
const BY_YEAR = 6
/** how tall the name of a group is where it stays */
const NAME = 40

const styles = stylex.create({
  group: { display: 'contents' },
  // the names stand in one box with everything they lead to, or they could not stay
  name: {
    display: 'flex',
    boxSizing: 'border-box',
    alignItems: 'center',
    gap: 9,
    marginBlockStart: 10,
    paddingBlock: 4,
    paddingInlineStart: 17,
    paddingInlineEnd: 8,
    fontSize: 16,
    lineHeight: '32px',
    fontWeight: 600,
    color: 'inherit',
    backgroundColor: 'transparent',
    borderWidth: 0,
    textAlign: 'start',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  nameHand: { marginBlockStart: 8, paddingInlineStart: 15 },
  // over the lines that go by under it, whose ground it has
  stays: {
    position: { default: 'sticky', [at.under]: 'static' },
    zIndex: 2,
    marginInline: { default: -26, [at.close]: -20, [at.under]: 0 },
    paddingInlineStart: { default: 43, [at.close]: 37, [at.under]: 17 },
    paddingInlineEnd: { default: 34, [at.close]: 28, [at.under]: 8 },
    backgroundColor: tokens.surfaceInset,
  },
  first: { insetBlockStart: 0 },
  later: { insetBlockStart: NAME, insetBlockEnd: 0 },
  // another name stays at the foot under it
  over: { insetBlockEnd: NAME },
  leads: { cursor: 'pointer' },
  // it stays there while its rounds are elsewhere: a line towards them, and which way they are
  apartAbove: {
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
  },
  apartBelow: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.border,
  },
  many: { fontSize: 14, fontWeight: 400, color: tokens.mutedForeground },
  way: { width: 16, height: 16, marginInlineStart: 'auto', color: tokens.mutedForeground },
  sheet: {
    margin: 0,
    padding: 0,
    listStyle: 'none',
    borderRadius: 13,
    overflow: 'hidden',
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px color-mix(in srgb, ${tokens.foreground} 8%, ${tokens.background})`,
  },
  sheetHand: { borderRadius: 14 },
  // on a card in the corner everything lies on that one sheet, a line between the groups
  sheetCorner: {
    borderRadius: { default: 13, [at.corner]: 0 },
    backgroundColor: { default: tokens.surface, [at.corner]: 'transparent' },
    boxShadow: {
      default: `0 0 0 1px color-mix(in srgb, ${tokens.foreground} 8%, ${tokens.background})`,
      [at.corner]: 'none',
    },
  },
  nameCorner: {
    marginBlockStart: { default: 10, [at.corner]: 4 },
    paddingBlock: { default: 4, [at.corner]: '10px 0' },
    fontSize: { default: 16, [at.corner]: 15 },
    lineHeight: { default: '32px', [at.corner]: '28px' },
  },
  nameCornerNext: {
    borderBlockStartWidth: { default: 0, [at.corner]: 1 },
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  ground: { margin: 0, padding: 0, listStyle: 'none' },
  none: {
    margin: 0,
    paddingBlock: '17px 18px',
    paddingInline: 17,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.mutedForeground,
  },
  year: {
    margin: 0,
    marginBlock: '6px 0',
    paddingInlineStart: 17,
    fontSize: 13,
    lineHeight: '22px',
    fontWeight: 400,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  all: { display: 'flex', paddingBlock: 8, paddingInlineStart: 5 },
  again: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    paddingBlock: 10,
    paddingInlineStart: 17,
    fontSize: 13.5,
    color: tokens.mutedForeground,
  },
  sentinel: { height: 1 },
})

type Apart = 'above' | 'below' | null

/** where the rounds of a group are, for a name that stays in sight without them */
const useApart = (scroller: HTMLElement | null) => {
  const body = useRef<HTMLDivElement | null>(null)
  const [apart, setApart] = useState<Apart>(null)
  useEffect(() => {
    const seen = body.current
    if (scroller === null || seen === null) return
    let watching: IntersectionObserver | undefined
    const watch = () => {
      watching?.disconnect()
      // under the round the whole page goes by, and no name stays
      const name = seen.previousElementSibling
      if (
        name === null ||
        getComputedStyle(name).position !== 'sticky' ||
        scroller.scrollHeight <= scroller.clientHeight + 1
      ) {
        setApart(null)
        return
      }
      watching = new IntersectionObserver(
        ([entry]) => {
          if (entry === undefined) return
          const room = entry.rootBounds
          setApart(
            entry.isIntersecting || room === null
              ? null
              : entry.boundingClientRect.top >= room.bottom
                ? 'below'
                : 'above',
          )
        },
        // the names that stay take that much of what is seen
        { root: scroller, rootMargin: `-${String(NAME)}px 0px -${String(NAME)}px 0px` },
      )
      watching.observe(seen)
    }
    // how much there is of them changes, and how much of it is seen
    const sized = new ResizeObserver(watch)
    sized.observe(scroller)
    if (scroller.firstElementChild !== null) sized.observe(scroller.firstElementChild)
    return () => {
      sized.disconnect()
      watching?.disconnect()
    }
  }, [scroller])
  return [body, apart] as const
}

function Group({
  id,
  name,
  many,
  scroller,
  first,
  another = false,
  hand,
  corner,
  children,
}: {
  id: string
  name: string
  many: number | null
  /** what its rounds go by in, where they do so by themselves */
  scroller: HTMLElement | null
  first: boolean
  /** a group comes after it */
  another?: boolean
  hand: boolean
  corner: boolean
  children: ReactNode
}) {
  const stays = scroller !== null
  const [body, apart] = useApart(scroller)
  const words = (
    <>
      {name}
      {many !== null && <span {...stylex.props(styles.many)}>{many}</span>}
    </>
  )
  const drawn = [
    styles.name,
    hand && styles.nameHand,
    corner && styles.nameCorner,
    corner && !first && styles.nameCornerNext,
    stays && styles.stays,
    stays && (first ? styles.first : styles.later),
    stays && another && styles.over,
    apart === 'above' && styles.apartAbove,
    apart === 'below' && styles.apartBelow,
  ]
  const Way = apart === 'above' ? ChevronUpIcon : ChevronDownIcon
  return (
    <section data-testid={`rounds-${id}`} aria-label={name} {...stylex.props(styles.group)}>
      <h2 data-apart={apart ?? undefined} {...stylex.props(drawn, apart !== null && styles.leads)}>
        {apart === null ? (
          words
        ) : (
          <GroupKey
            label={name}
            onPress={() => {
              const at = body.current
              if (scroller === null || at === null) return
              scroller.scrollBy({
                top:
                  at.getBoundingClientRect().top -
                  scroller.getBoundingClientRect().top -
                  (first ? NAME : 2 * NAME),
                behavior: 'smooth',
              })
            }}
          >
            {words}
            <Way aria-hidden {...stylex.props(styles.way)} />
          </GroupKey>
        )}
      </h2>
      <div ref={body}>{children}</div>
    </section>
  )
}

const keys = stylex.create({
  // the whole line is what is pressed
  key: {
    display: 'flex',
    flexGrow: 1,
    alignItems: 'center',
    gap: 9,
    margin: 0,
    padding: 0,
    borderWidth: 0,
    borderRadius: 6,
    font: 'inherit',
    color: 'inherit',
    textAlign: 'start',
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

function GroupKey({
  label,
  onPress,
  children,
}: {
  label: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={m.rounds_toGroup({ group: label })}
      onClick={onPress}
      {...stylex.props(keys.key)}
    >
      {children}
    </button>
  )
}

/** the rounds that are over, year by year once there are more than a few of them */
function Ended({
  rounds,
  byYear,
  hand,
}: {
  rounds: readonly Round[]
  byYear: boolean
  hand: boolean
}) {
  const years: { readonly year: number | null; readonly rounds: Round[] }[] = []
  for (const round of rounds) {
    const at = endedAtOf(round)
    const year = at === null ? null : yearIn(at, round.timezone)
    const last = years.at(-1)
    if (byYear && (last === undefined || last.year !== year)) years.push({ year, rounds: [round] })
    else if (last === undefined) years.push({ year: null, rounds: [round] })
    else last.rounds.push(round)
  }
  return years.map(({ year, rounds: of }, at) => (
    <div key={year ?? `none:${String(at)}`}>
      {byYear && year !== null && (
        <h3 {...stylex.props(styles.year)}>{m.rounds_year({ year: String(year) })}</h3>
      )}
      <ul {...stylex.props(styles.ground)}>
        {of.map((round) => (
          <RoundLine
            key={round.id}
            round={round}
            hand={hand}
            dated={byYear && year !== null ? 'in-year' : 'whole'}
          />
        ))}
      </ul>
    </div>
  ))
}

export function Groups({
  others,
  sought = '',
  frontEnded = false,
  found = false,
  scroller = null,
  hand = false,
  corner = false,
  onAll,
}: {
  others: Others
  /** the words they were found by */
  sought?: string
  /** the round in front of them is over itself */
  frontEnded?: boolean
  /** they are what a search left, the one in front among them */
  found?: boolean
  scroller?: HTMLElement | null
  hand?: boolean
  /** they are few, and stand on a card in the corner where that is free */
  corner?: boolean
  /** the table, with one kind of them; not on a phone, which has none */
  onAll?: ((status: 'active' | 'draft') => void) | undefined
}) {
  const { running, drafts, ended } = others
  const rest = useRestEnded(sought, ended)
  // what ended while the page was open moves everything after it on by one
  const seen = new Set(ended.items.map(({ id }) => id))
  const over = [...ended.items, ...rest.items.filter(({ id }) => !seen.has(id))]
  const sentinel = useRef<HTMLDivElement | null>(null)
  const ask = useRef(rest.ask)
  ask.current = rest.ask
  const waiting = rest.more && !rest.failed
  useEffect(() => {
    const at = sentinel.current
    if (at === null || !waiting) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) ask.current()
      },
      { root: scroller, rootMargin: '400px 0px' },
    )
    observer.observe(at)
    return () => observer.disconnect()
  }, [scroller, waiting, over.length])
  const byYear = !found && ended.total > BY_YEAR
  const all = (status: 'active' | 'draft', shown: number, total: number, words: string) =>
    onAll !== undefined &&
    total > shown && (
      <div {...stylex.props(styles.all)}>
        <Button variant="ghost" size="sm" onClick={() => onAll(status)}>
          {words}
        </Button>
      </div>
    )
  const common = { scroller, hand, corner }
  const sheet = stylex.props(styles.sheet, hand && styles.sheetHand, corner && styles.sheetCorner)
  return (
    <>
      {(running.items.length > 0 || (frontEnded && !found)) && (
        <Group
          id="running"
          name={found || frontEnded ? m.status_active() : m.rounds_others()}
          many={running.total === 0 ? null : running.total}
          first
          {...common}
        >
          {running.items.length === 0 ? (
            <div {...sheet}>
              <p {...stylex.props(styles.none)}>{m.rounds_noneRunning()}</p>
            </div>
          ) : (
            <ul {...sheet}>
              {running.items.map((round, at) => (
                <RoundLine key={round.id} round={round} ruled={at > 0} hand={hand} />
              ))}
            </ul>
          )}
          {all(
            'active',
            running.items.length,
            running.total,
            m.rounds_allRunning({ count: running.total + (found || frontEnded ? 0 : 1) }),
          )}
        </Group>
      )}
      {drafts.items.length > 0 && (
        <Group
          id="drafts"
          name={m.status_draft()}
          many={drafts.total}
          first={running.items.length === 0 && !frontEnded}
          another={over.length > 0}
          {...common}
        >
          <ul {...stylex.props(styles.ground)}>
            {drafts.items.map((round) => (
              <RoundLine key={round.id} round={round} hand={hand} />
            ))}
          </ul>
          {all(
            'draft',
            drafts.items.length,
            drafts.total,
            m.rounds_allDrafts({ count: drafts.total }),
          )}
        </Group>
      )}
      {over.length > 0 && (
        <Group
          id="ended"
          name={frontEnded && !found ? m.rounds_othersEnded() : m.status_archived()}
          many={ended.total}
          first={running.items.length === 0 && drafts.items.length === 0 && !frontEnded}
          {...common}
        >
          <Ended rounds={over} byYear={byYear} hand={hand} />
          {rest.failed && (
            <div role="status" {...stylex.props(styles.again)}>
              {m.rounds_moreFailed()}
              <Button variant="outline" size="sm" disabled={rest.asking} onClick={rest.ask}>
                {action_retry()}
              </Button>
            </div>
          )}
          {rest.more && <div ref={sentinel} aria-hidden {...stylex.props(styles.sentinel)} />}
        </Group>
      )}
    </>
  )
}
