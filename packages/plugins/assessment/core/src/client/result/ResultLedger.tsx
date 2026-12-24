import * as stylex from '@stylexjs/stylex'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { LiveState } from '@qualy/ui/live-mark'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import {
  buildLedger,
  type FilingShut,
  type LedgerEntry,
  type LedgerItem,
  type LedgerResult,
} from './ledger.ts'
import { Head } from './ledger/LedgerHead.tsx'
import { Outline, Strip } from './ledger/LedgerOutline.tsx'
import { Foot, Nothing, Section, Trim } from './ledger/LedgerSection.tsx'
import { scrollerOf, stillMotion, useSeatWidth, useViewportHeight } from './ledger/room.ts'
import { ledgerStyles } from './ledger/styles.ts'

export type { LedgerEntry, LedgerItem, LedgerResult } from './ledger.ts'

// One ledger the algorithm can be read off, whoever is reading it.
//
// A single column, read like a statement: every top group is a band that
// holds to the top of the window while its rows pass under it, a group
// inside it is a lighter heading, and every question is a two-line row -
// what it is and what it came to, then where that came from and the rule
// behind it. A question with several claims opens in place to list them; a
// limit that bit is its own dashed line with the difference written out,
// never a silent clamp. Questions that came to nothing stay where they are
// at 0.00 with the reason beside them. The paper the round is set on is not
// a band of its own: the parts inside it are the top groups, questions it
// holds itself stand first with nothing over them, and its own limit is the
// last line before the total.
//
// Beside it, where the width allows and there is more than one group to
// move between, an outline of the top groups follows the reading and jumps
// on a press; narrow, the same outline is a row of chips pinned over the
// bands. Zero groups, one, or dozens all draw with the same parts.
//
// It is presentation and nothing else. It does not know which api answered
// or where a claim opens - the page hands it `onEntryOpen` and `onItemOpen`
// for that - which is the point: a participant reading their own standing
// and staff checking it are looking at one explanation of one number. What
// a question's fold holds is the page's to say too: staff read the lines on
// the account and move to the claims beside it, while the participant reads
// every claim of the question where they stand, without leaving the page.

/** below this much room the outline folds into chips over the ledger */
const OUTLINE_AT = 880
/** the same width, asked of the ledger by the stylesheet */
const OUTLINE_QUERY = '@container ledger (min-width: 880px)'
/** the outline's own column */
const OUTLINE_WIDTH = 232
/** the ledger never reads wider than a statement does */
const LEDGER_WIDTH = 820
/** the chip row's height, which the bands stick under */
const STRIP_HEIGHT = 44

/** a reader the stages keep out of nothing, one stable value across renders */
const NONE_SHUT: ReadonlyMap<string, FilingShut> = new Map()
/** a reader who files on nothing */
const NONE_ADDABLE: ReadonlySet<string> = new Set()

const styles = stylex.create({
  root: {
    // the bands and the chip row stack among themselves, not against
    // whatever the page around them pins
    isolation: 'isolate',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    // what the layout is chosen by before the ledger is measured
    containerType: 'inline-size',
    containerName: 'ledger',
  },
  // The same rules apply before and after the browser measures the ledger.
  measureByRoom: {
    maxWidth: { default: LEDGER_WIDTH, [OUTLINE_QUERY]: OUTLINE_WIDTH + 24 + LEDGER_WIDTH },
  },
  bodyByRoom: {
    display: { default: 'flex', [OUTLINE_QUERY]: 'grid' },
    gridTemplateColumns: {
      default: null,
      [OUTLINE_QUERY]: `${String(OUTLINE_WIDTH)}px minmax(0, 1fr)`,
    },
    alignItems: { default: null, [OUTLINE_QUERY]: 'start' },
    gap: { default: 16, [OUTLINE_QUERY]: 24 },
  },
  stickyInset: (top: number) => ({ '--q-ledger-sticky-top': `${top}px` }),
  body: { display: 'flex', flexDirection: 'column', gap: 16 },
  // the statement itself; no clipping, or the bands could not hold
  card: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    borderRadius: tokens.radiusLg,
    // The sticky navigation covers the full card width. Keep the hairline
    // inside that width so it cannot peek out beside the navigation.
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surface,
  },
})

/** why an account no longer moves */
export type Closed = 'archived' | 'excluded' | 'published'

/**
 * The account: the total, how it divides, and every line behind it.
 *
 * `onEntryOpen` turns a number back into the claim it came from, and
 * `onItemOpen` leads to all of one question's claims where a question holds
 * more than the ledger lists; a reader with nowhere to be taken passes
 * neither and the lines stay plain text. `heading` names the page when the
 * ledger is the page; without it the head says only "total score".
 *
 * `fold` says what a question opens to. `account`, the default, lists its
 * lines on the account and hands the claims off it, and the rest of a long
 * list, to `onItemOpen`. `claims` lists every claim of the question in place
 * - where it stands, what it came to or would, what last happened to it and
 * a reviewer's words - and a long list goes on in place; a press on a claim
 * is still `onEntryOpen`, which a page reading claims in place answers
 * without leaving.
 *
 * `closed` says the account will not move on its own any more - the batch
 * is archived, the participant was taken off its roster, or this is what was
 * published of it - so nothing on it promises what a decision still to come
 * would do, and nothing is marked as waiting on somebody who can no longer
 * act. `place` is said beside the total, by a page that knows where it lies
 * among the others.
 *
 * `shut` names the questions the round's stages keep shut to the reader, so
 * one nobody filed into says filing is not open rather than that nothing
 * was filed; a page that cannot tell passes nothing.
 *
 * `stream` is whether the page is keeping the account current while the
 * round moves; a page that does not say draws no mark for it.
 *
 * `onItemAdd` is where another claim is filed on a question, for a page
 * whose reader files; `addable` names the questions that take one right
 * now, and a question read claim by claim offers the way at the foot of
 * its claims.
 */
export function ResultLedger({
  result,
  items,
  entries,
  emptyAction,
  onEntryOpen,
  onItemOpen,
  heading,
  reader,
  stickyTop = 0,
  align = 'center',
  closed = null,
  place,
  shut = NONE_SHUT,
  fold = 'account',
  stream = null,
  polling = false,
  addable = NONE_ADDABLE,
  onItemAdd,
}: {
  result: LedgerResult
  items: readonly LedgerItem[]
  entries: readonly LedgerEntry[]
  /** what the empty state offers; the page decides where that leads */
  emptyAction?: ReactNode
  onEntryOpen?: (entryId: string) => void
  /** all of one question's claims, where the ledger lists only the first few */
  onItemOpen?: (itemId: string) => void
  /** the page's own name, when the ledger is the page */
  heading?: ReactNode
  /**
   * whose account this is to the person reading it; every page says, since
   * the one reading their own account is told what to do and staff are not
   */
  reader: 'owner' | 'staff'
  /** how far down the scroller something of the page's own is already pinned */
  stickyTop?: number
  /** centred when the ledger is the page; at the start inside a page that lines up there */
  align?: 'center' | 'start'
  /** why the account has stopped moving, if it has */
  closed?: Closed | null
  /** where the total lies among everybody's, in the page's own words */
  place?: ReactNode
  /** the questions the stages keep shut to the reader, and why */
  shut?: ReadonlyMap<string, FilingShut>
  /** what a question opens to: its lines on the account, or every claim read in place */
  fold?: 'account' | 'claims'
  /** whether the page is keeping the account current as the round moves */
  stream?: LiveState | null
  /** whether the page reads the account again on its own while the line is down */
  polling?: boolean
  /** the questions the reader may file another claim on right now */
  addable?: ReadonlySet<string>
  /** where another claim is filed on a question; the button says where that is */
  onItemAdd?: (itemId: string) => void
}) {
  const model = useMemo(() => buildLedger({ result, items, entries }), [result, items, entries])
  const seat = useRef<HTMLDivElement>(null)
  const width = useSeatWidth(seat)
  const viewport = useViewportHeight(seat)
  const measured = width !== null
  const wide = width === null || width >= OUTLINE_AT
  const moving = model.tops.length >= 2
  const outline = wide && moving
  const strip = !wide && moving
  // The stylesheet chooses the layout from the first paint. Once measured,
  // only the unused navigation is removed.
  const bandTop = stickyTop + (strip ? STRIP_HEIGHT : 0)

  const sections = useRef(new Map<string, HTMLElement>())
  const bands = useRef(new Map<string, HTMLElement>())
  const [active, setActive] = useState<string | null>(null)
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set())
  const topIds = model.tops.map((top) => top.id).join(' ')

  // Which top group is being read: the last one whose section has reached
  // the reading line. Reaching the end doesn't change that reading position.
  useEffect(() => {
    if (!moving) return
    const box = scrollerOf(seat.current)
    const ids = topIds.split(' ')
    let frame = 0
    const read = () => {
      frame = 0
      const edge = (box?.getBoundingClientRect().top ?? 0) + bandTop + 1
      let current = ids[0] ?? null
      for (const id of ids) {
        const section = sections.current.get(id)
        if (section !== undefined && section.getBoundingClientRect().top <= edge) current = id
      }
      setActive(current)
    }
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(read)
    }
    const target: HTMLElement | Window = box ?? window
    read()
    target.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      target.removeEventListener('scroll', onScroll)
      if (frame !== 0) cancelAnimationFrame(frame)
    }
  }, [moving, topIds, bandTop])

  const jump = (id: string) => {
    const section = sections.current.get(id)
    if (section === undefined) return
    const box = scrollerOf(seat.current)
    const behavior: ScrollBehavior = stillMotion() ? 'auto' : 'smooth'
    const offset = section.getBoundingClientRect().top - (box?.getBoundingClientRect().top ?? 0)
    if (box === null) {
      window.scrollTo({ top: Math.max(0, window.scrollY + offset - bandTop), behavior })
    } else {
      box.scrollTo({ top: Math.max(0, box.scrollTop + offset - bandTop), behavior })
    }
    // the reader's place moves to the group, not only their eyes
    bands.current.get(id)?.focus({ preventScroll: true })
  }

  const current = active ?? model.tops[0]?.id ?? null
  const toggle = (id: string) =>
    setOpen((was) => {
      const next = new Set(was)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <div
      ref={seat}
      data-testid="result-ledger"
      data-layout={outline ? 'outline' : strip ? 'strip' : 'single'}
      {...stylex.props(styles.root, styles.stickyInset(stickyTop))}
    >
      <div
        {...stylex.props(
          ledgerStyles.measure,
          moving ? styles.measureByRoom : ledgerStyles.measureNarrow,
          align === 'start' && ledgerStyles.measureStart,
        )}
      >
        <Head
          model={model}
          heading={heading}
          reader={reader}
          closed={closed}
          place={place}
          stream={closed === null ? stream : null}
          polling={polling}
        />
      </div>
      {/* a direct child of the whole ledger, so it holds for all of it */}
      {moving && (strip || !measured) && (
        <Strip model={model} active={current} start={align === 'start'} onJump={jump} />
      )}
      <div
        {...stylex.props(
          ledgerStyles.measure,
          moving ? styles.measureByRoom : ledgerStyles.measureNarrow,
          align === 'start' && ledgerStyles.measureStart,
          styles.body,
          moving && styles.bodyByRoom,
        )}
      >
        {outline && (
          <Outline
            model={model}
            active={current}
            top={stickyTop + 16}
            room={viewport === null ? null : viewport - stickyTop - 32}
            onJump={jump}
          />
        )}
        {model.empty ? (
          <Nothing action={emptyAction} />
        ) : (
          <div {...stylex.props(styles.card)}>
            {model.sections.map((section, index) => (
              <Section
                key={section.key}
                section={section}
                first={index === 0}
                titled={model.tops.length > 0}
                withNavigation={moving}
                reader={reader}
                closed={closed !== null}
                // a closed account says what was filed, not what may be
                shut={closed === null ? shut : NONE_SHUT}
                open={open}
                fold={fold}
                onToggle={toggle}
                onEntryOpen={onEntryOpen}
                onItemOpen={onItemOpen}
                // a closed account files nothing more
                addable={closed === null ? addable : NONE_ADDABLE}
                onItemAdd={onItemAdd}
                holdSection={(element) => {
                  if (section.group === null) return
                  if (element === null) sections.current.delete(section.group.id)
                  else sections.current.set(section.group.id, element)
                }}
                holdBand={(element) => {
                  if (section.group === null) return
                  if (element === null) bands.current.delete(section.group.id)
                  else bands.current.set(section.group.id, element)
                }}
              />
            ))}
            {/* the paper's own limit, the last thing between the rows and the total */}
            {model.limit !== null && <Trim adjustment={model.limit} />}
            <Foot total={model.totalCents} />
          </div>
        )}
      </div>
    </div>
  )
}
