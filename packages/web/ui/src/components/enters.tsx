import { type ReactNode, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { animate } from 'motion/mini'
import { useEnters } from '../hooks/use-enters.ts'
import { FreshPage } from './outline/fresh-page.tsx'
import { useReplaces } from './outline/standing.ts'

// How a page comes that somebody goes to: its parts one after another, from the
// upper corner where it is begun to be read down to the far one, what stands
// beside it out of its own edge and the rest from a little below.
//
// The page is there with the press, whole, and is read and pressed meanwhile.
// Only where its parts are drawn moves, which the browser does by itself, off
// the thread the page is being made on. Where an outline has stood for the page
// its parts are in their places already, and only grow clear there. Nothing
// moves on the first screen of a document, or for whoever wants less motion.
//
// It is the small half of the motion library (`motion/mini`), some three
// kilobytes: the whole of it is forty, and those are for the pages that do more
// than this (docs/adr/0012-rsc-data-mode.md).

const styles = stylex.create({ room: { display: 'contents' } })

/** parts of a page that come together, by where they come from */
export interface Entering {
  /** which of them, as a selector */
  readonly of: string
  /** out of the edge the page begins at, or from below */
  readonly from: 'start' | 'below'
}

const SIDES = ['start', 'below'] as const
const AWAY: Readonly<Record<Entering['from'], string>> = {
  start: 'translateX(-12px)',
  below: 'translateY(14px)',
}
/** fast at first and slow to settle, as everything that comes (lib/entrance.ts) */
const SETTLES = [0.2, 0.8, 0.2, 1] as const
interface Pace {
  readonly lasts: number
  /** how much later than the first of them a part comes at the foot of the window */
  readonly down: number
  /** and at its far edge */
  readonly across: number
  /** how much of it is there to begin with */
  readonly faint: number
  readonly moves: boolean
}
const ARRIVAL: Pace = { lasts: 440, down: 260, across: 130, faint: 0, moves: true }
/** the grey of an outline turns into what it stood for */
const CLEARS: Pace = { lasts: 320, down: 220, across: 110, faint: 0.16, moves: false }
/** what only takes the place of another on the same page is waited for less */
const TURN: Pace = { lasts: 300, down: 130, across: 70, faint: 0, moves: true }

const within = (value: number, most: number) => Math.min(1, Math.max(0, value / most))

const bring = (room: HTMLElement, all: readonly Entering[], pace: Pace) => {
  const [wide, high] = [window.innerWidth, window.innerHeight]
  const coming = all.flatMap(({ of, from }) =>
    [...room.querySelectorAll<HTMLElement>(of)].flatMap((part) => {
      const box = part.getBoundingClientRect()
      // nobody sees it come, or it is not drawn at this width
      if (box.width === 0 || box.top >= high || box.bottom <= 0) return []
      const after = within(box.top, high) * pace.down + within(box.left, wide) * pace.across
      // one that is held back is as faint as that in the end as well
      return [{ part, from, after, full: Number(getComputedStyle(part).opacity) }]
    }),
  )
  const first = Math.min(...coming.map(({ after }) => after))
  const fulls = [...new Set(coming.map(({ full }) => full))]
  for (const [from, full] of SIDES.flatMap((side) => fulls.map((of) => [side, of] as const))) {
    const these = coming.filter((one) => one.from === from && one.full === full)
    if (these.length === 0) continue
    const parts = these.map(({ part }) => part)
    const own = parts.map(({ style }) => [style.opacity, style.transform] as const)
    void animate(
      parts,
      {
        opacity: [pace.faint * full, full],
        ...(pace.moves ? { transform: [AWAY[from], 'none'] } : {}),
      },
      {
        duration: pace.lasts / 1000,
        ease: SETTLES,
        delay: (at: number) => (these[at]!.after - first) / 1000,
      },
    ).then(() => {
      // it leaves on each what it ended with, in place of what each had of its own
      for (const [at, { style }] of parts.entries()) [style.opacity, style.transform] = own[at]!
    })
  }
}

export function Enters({
  turn,
  beside = [],
  parts,
  children,
}: {
  /** what the page is open at, as a word that changes when it does */
  readonly turn: string
  /** what stands from one turn to the next, and comes with the page alone */
  readonly beside?: readonly Entering[]
  /** what each turn brings */
  readonly parts: readonly Entering[]
  readonly children: ReactNode
}) {
  const room = useRef<HTMLDivElement>(null)
  const [enters, replaces] = [useEnters(), useReplaces()]
  /** the turn that is on the page already; none before the page has come */
  const at = useRef(enters ? null : turn)
  useLayoutEffect(() => {
    const was = at.current
    at.current = turn
    if (room.current === null || was === turn) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (was !== null) bring(room.current, parts, TURN)
    else bring(room.current, [...beside, ...parts], replaces ? CLEARS : ARRIVAL)
    // which parts there are is the page's own and stays what it is
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn])
  return (
    <div ref={room} {...stylex.props(styles.room)}>
      {/* what it comes with has no way in of its own besides (`useJoins`) */}
      <FreshPage>{children}</FreshPage>
    </div>
  )
}
