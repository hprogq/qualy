'use client'

import { type ReactNode, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'

import { useAhead } from '../../hooks/use-ahead.ts'
import { useJoins } from '../../hooks/use-joins.ts'
import { useSlidingMark } from '../../hooks/use-sliding-mark.ts'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { chosenInk } from '../../theme/chosen-ink.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { Words } from '../outline/bone.tsx'
import { waveAt } from '../outline/wave.ts'

// The contents of a folio: a heading, and lines to choose one from.
//
// The chosen line stands on white, with an edge on three sides and none
// towards the sheet, which it lies over by the width of the sheet's own
// edge; above and below it the two edges run into one another in a curve, as
// round as the line's own corners. No scrollbar stands between them: the list
// goes on past its foot, and is seen to. Lines are as deep as they are nested,
// a rule down each level saying what belongs to what, because a tree of units
// or questions may go five and more levels down where indenting alone stops
// being readable.

// the sheet's edge as it looks on the page, and opaque: where two pieces of it
// meet they are one line, and not a darker one
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`
/** how round a line is, and the way its edge takes into the sheet's */
const ROUND = 10
/** the same with the edge itself */
const TURN = ROUND + 1

const appear = stylex.keyframes({ from: { opacity: 0 } })

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 22,
    paddingBlockEnd: 3,
    paddingInlineStart: 20,
    paddingInlineEnd: 14,
  },
  title: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 18,
    lineHeight: '26px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
  },
  note: {
    marginInlineStart: 'auto',
    flexShrink: 0,
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  tools: {
    flexShrink: 0,
    paddingBlockEnd: 10,
    paddingInlineStart: 16,
    paddingInlineEnd: 14,
  },
  scroller: {
    position: 'relative',
    isolation: 'isolate',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowX: 'hidden',
    overflowY: 'auto',
    // its headings stay at the top, and would bounce with the lines
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'none',
    '::-webkit-scrollbar': { display: 'none' },
    // for the first line to turn into the sheet as any other does
    paddingBlockStart: TURN + 1,
    paddingBlockEnd: 28,
    paddingInlineStart: 8,
    // where they are a page of their own there is no sheet to reach
    paddingInlineEnd: { default: 0, [breakpoints.phone]: 8 },
  },
  list: { display: 'flex', flexDirection: 'column', gap: 0 },
  gap: {
    boxSizing: 'border-box',
    height: { default: 12, [breakpoints.phone]: 9 },
    flexShrink: 0,
    marginBlockEnd: { default: 0, [breakpoints.phone]: 8 },
    marginInline: { default: 0, [breakpoints.phone]: 10 },
    borderBlockEndWidth: { default: 0, [breakpoints.phone]: 1 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  heading: {
    paddingBlockStart: 12,
    paddingBlockEnd: 4,
    paddingInlineStart: { default: 12, [breakpoints.phone]: 10 },
    paddingInlineEnd: { default: 14, [breakpoints.phone]: 10 },
    fontSize: 12.5,
    lineHeight: '18px',
    color: tokens.mutedForeground,
  },
  // The line is what is seen and pressed; the key inside it is what is
  // reached by the keyboard and read out. The key's own box is stretched over
  // the whole line, so a second control on the line - the arrow that folds
  // it - can stand beside the key rather than inside it.
  line: {
    position: 'relative',
    zIndex: 0,
    display: 'flex',
    boxSizing: 'border-box',
    // It ends short of the sheet: only the chosen one reaches it. On a phone the lines
    // stand in a sheet of their own, as far from one edge of it as from the other
    // (rise.tsx).
    width: { default: 'calc(100% - 6px)', [breakpoints.phone]: '100%' },
    minHeight: { default: 34, [breakpoints.phone]: 46 },
    // brought into sight with its corners, and some of what comes after it
    scrollMarginBlock: 24,
    alignItems: 'stretch',
    paddingInlineStart: { default: 12, [breakpoints.phone]: 10 },
    paddingInlineEnd: { default: 8, [breakpoints.phone]: 10 },
    borderRadius: ROUND,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: { default: '20px', [breakpoints.phone]: '22px' },
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has([data-line-key]:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  tall: { minHeight: { default: 40, [breakpoints.phone]: 46 } },
  // unfolded, or found: it was not there a moment ago; those under it make
  // room first (use-unfolding.ts)
  joins: {
    animationName: { default: appear, '@media (prefers-reduced-motion: reduce)': 'none' },
    animationDuration: '160ms',
    animationDelay: '50ms',
    animationFillMode: 'backwards',
    animationTimingFunction: 'ease-out',
  },
  still: { cursor: 'default', backgroundColor: 'transparent' },
  unnamed: { maskImage: 'linear-gradient(to bottom, #000 45%, transparent 98%)' },
  small: {
    minHeight: { default: 30, [breakpoints.phone]: 40 },
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: { default: tokens.surfaceMutedForeground, ':has([aria-current])': tokens.foreground },
  },
  // its ground is the mark under it, which is what goes from line to line
  chosen: { zIndex: 2, backgroundColor: { default: 'transparent', ':hover': 'transparent' } },
  // One shape with the sheet: a single line round three sides of it, over the
  // sheet's own edge at the fourth, and above and below the curve by which the
  // two go over into one another. On a phone there is no sheet beside it, and
  // it is a ground of its own.
  mark: {
    position: 'absolute',
    zIndex: -1,
    boxSizing: 'border-box',
    insetBlock: { default: -1, [breakpoints.phone]: 0 },
    insetInlineStart: { default: -1, [breakpoints.phone]: 0 },
    insetInlineEnd: { default: -6, [breakpoints.phone]: 0 },
    borderWidth: { default: 1, [breakpoints.phone]: 0 },
    borderInlineEndWidth: 0,
    borderStyle: 'solid',
    borderColor: EDGE,
    borderStartStartRadius: TURN,
    borderEndStartRadius: TURN,
    borderStartEndRadius: { default: 0, [breakpoints.phone]: TURN },
    borderEndEndRadius: { default: 0, [breakpoints.phone]: TURN },
    pointerEvents: 'none',
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: tokens.surfaceMuted },
    '::before': {
      content: '""',
      display: { default: 'block', [breakpoints.phone]: 'none' },
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockEnd: '100%',
      width: TURN,
      height: TURN,
      // turned about a point outside both edges
      backgroundImage: `radial-gradient(circle at 0 0, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, ${tokens.surface} 11.3px)`,
    },
    '::after': {
      content: '""',
      display: { default: 'block', [breakpoints.phone]: 'none' },
      position: 'absolute',
      insetInlineEnd: 0,
      insetBlockStart: '100%',
      width: TURN,
      height: TURN,
      backgroundImage: `radial-gradient(circle at 0 100%, transparent 9.7px, ${EDGE} 10.2px, ${EDGE} 10.8px, ${tokens.surface} 11.3px)`,
    },
  },
  key: {
    display: 'block',
    minWidth: 0,
    textAlign: 'start',
    outline: 'none',
    '::after': { content: '""', position: 'absolute', inset: 0 },
  },
  // One step for every level, however deep the line is: its rule stands in one
  // place all the way down, and whatever is under another begins to the right
  // of it. A narrow one, since a tree of units goes five levels down and more.
  // On a phone the lines are too tall for rules to be read as one, and five of
  // them beside each other are a pattern: there it is the step alone, as wide
  // as a name needs to be seen to stand under another.
  rule: {
    flexShrink: 0,
    boxSizing: 'border-box',
    width: { default: 9, [breakpoints.phone]: 19 },
    borderInlineStartWidth: { default: 1.5, [breakpoints.phone]: 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  words: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    alignItems: 'center',
    gap: 7,
    paddingBlock: 5,
  },
  name: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  block: { display: 'block' },
  strong: { fontWeight: 600 },
  quiet: { color: tokens.mutedForeground },
  under: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12,
    lineHeight: '17px',
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  figure: {
    alignSelf: 'center',
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 4,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  // beside the first of two lines, on a thread that is read from date to date
  figureFirst: { alignSelf: 'flex-start', paddingBlockStart: 5 },
  fold: {
    position: 'relative',
    zIndex: 1,
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    // before the name on a phone, where a thumb finds it in one place all the way down
    order: { default: 0, [breakpoints.phone]: -1 },
    width: { default: 24, [breakpoints.phone]: 34 },
    height: { default: 24, [breakpoints.phone]: 46 },
    marginInlineStart: { default: -4, [breakpoints.phone]: -9 },
    marginInlineEnd: { default: 0, [breakpoints.phone]: -5 },
    marginBlock: { default: 0, [breakpoints.phone]: -5 },
    borderRadius: 6,
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  // where that arrow stands on the lines around it
  foldSeat: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    flexShrink: 0,
    order: -1,
    width: 20,
  },
  foldGlyph: {
    width: { default: 13, [breakpoints.phone]: 16 },
    height: { default: 13, [breakpoints.phone]: 16 },
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  shut: { transform: 'rotate(-90deg)' },
  // ---- a part of the contents with a heading of its own ----
  group: { paddingBlockStart: 16 },
  // it stays in sight while its lines go by under it
  groupHead: {
    position: 'sticky',
    zIndex: 3,
    insetBlockStart: -1,
    boxSizing: 'border-box',
    display: 'block',
    width: 'calc(100% - 1px)',
    minHeight: { default: null, [breakpoints.phone]: 48 },
    paddingBlockStart: 4,
    paddingBlockEnd: 2,
    paddingInlineStart: 12,
    paddingInlineEnd: 14,
    textAlign: 'start',
    outline: 'none',
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: tokens.background },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  // the edge of the first line under it, and the turn over that, are not covered by it
  groupLines: { paddingBlockStart: TURN - 1 },
  groupWords: { display: 'flex', alignItems: 'center', gap: 4 },
  groupName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 13, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  groupGlyph: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  groupFigure: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    paddingInlineStart: 8,
    fontSize: { default: 12.5, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  gauge: {
    display: 'block',
    height: 3,
    marginBlockStart: 7,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: `color-mix(in oklab, ${tokens.foreground} 9%, transparent)`,
  },
  gaugeFull: { display: 'block', height: '100%', backgroundColor: tokens.foreground },
  // ---- a heading among the lines, as deep as they are ----
  part: {
    boxSizing: 'border-box',
    display: 'flex',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'stretch',
    paddingInlineStart: 12,
    paddingInlineEnd: 14,
    fontSize: 12.5,
    lineHeight: '17px',
    color: tokens.mutedForeground,
  },
  partWords: {
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    alignItems: 'center',
    gap: 8,
    paddingBlock: 4,
  },
  partName: { minWidth: 0, fontWeight: 500, color: tokens.surfaceMutedForeground },
  tag: {
    flexShrink: 0,
    paddingInline: 6,
    borderRadius: 5,
    fontSize: 12,
    lineHeight: '18px',
    color: tokens.foreground,
    backgroundColor: tokens.surfaceMuted,
  },
  // ---- what is put away until it is asked for ----
  away: {
    display: 'flex',
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 6,
    paddingInlineStart: 12,
    paddingInlineEnd: 14,
    borderRadius: 9,
    fontSize: 13,
    textAlign: 'start',
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  awayGlyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
})

/** the rules down the left of a line, one for each level it stands under */
const rules = (depth: number) =>
  Array.from({ length: depth }, (_, level) => (
    <span key={level} aria-hidden {...stylex.props(styles.rule)} />
  ))

/** the name over the contents, and what their figures count */
export function ContentsHead({
  title,
  note,
  tools,
}: {
  title: ReactNode
  /** what the figure at the end of each line is a count of */
  note?: ReactNode
  /** a field that narrows the lines, under the name */
  tools?: ReactNode
}) {
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <h1 {...stylex.props(styles.title)}>{title}</h1>
        {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
      </div>
      {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
    </>
  )
}

/** the lines, scrolling in their own room */
export function ContentsList({
  children,
  label,
  follows,
  onAhead,
}: {
  children: ReactNode
  label?: string
  /**
   * What is open, as a word that changes when it does, on a page where it is
   * opened from elsewhere as well: its line comes into sight wherever it lies.
   */
  follows?: string
  /** somebody seems about to pick a line, by its id: what it opens can be read by then */
  onAhead?: ((id: string) => void) | undefined
}) {
  const list = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (follows === undefined) return
    list.current?.querySelector('[data-chosen]')?.scrollIntoView({ block: 'nearest' })
  }, [follows])
  const ahead = useAhead('data-line', onAhead)
  useSlidingMark(list, { chosen: '[data-chosen]', mark: '[data-line-mark]', whole: true })
  return (
    <nav
      ref={list}
      aria-label={label}
      data-slot="folio-lines"
      {...ahead}
      {...stylex.props(styles.scroller)}
    >
      <div {...stylex.props(styles.list)}>{children}</div>
    </nav>
  )
}

/** room between the lines about the whole and the lines about its parts */
export function ContentsGap() {
  return <div aria-hidden {...stylex.props(styles.gap)} />
}

/** a word over some of the lines, saying what they have in common */
export function ContentsHeading({ children }: { children: ReactNode }) {
  return <p {...stylex.props(styles.heading)}>{children}</p>
}

/**
 * One line of the contents.
 *
 * A line that has lines of its own under it can be folded; the arrow for it
 * is a control beside the key rather than inside it, since a control may not
 * hold another.
 */
export function ContentsLine({
  name,
  under,
  figure,
  mark,
  chosen,
  lead,
  strong = false,
  tall = false,
  small = false,
  quiet = false,
  depth = 0,
  fold,
  onPick,
  id,
}: {
  name: ReactNode
  /** a smaller word under the name, where the name alone does not tell it apart */
  under?: ReactNode
  /** what stands at the end of the line: a count, a limit, a date */
  figure?: ReactNode
  /** a dot or another small mark beside the name */
  mark?: ReactNode
  chosen: boolean
  /** what stands before the name, at the same place on every line */
  lead?: ReactNode
  /** a line that names a group of others */
  strong?: boolean
  /** a line about the whole */
  tall?: boolean
  /** a line that matters less than the ones around it */
  small?: boolean
  /** there is nothing to be found under it at the moment */
  quiet?: boolean
  /** how many levels down it stands */
  depth?: number
  /** the lines under it; null for one that has none among others that do */
  fold?: { readonly open: boolean; readonly label: string; readonly onToggle: () => void } | null
  onPick: () => void
  /** what the line is about, for whoever looks it up in the page */
  id?: string
}) {
  const joins = useJoins()
  return (
    <div
      data-slot="folio-line"
      data-line={id}
      data-chosen={chosen || undefined}
      {...stylex.props(
        styles.line,
        joins && styles.joins,
        tall && styles.tall,
        small && styles.small,
        chosen && styles.chosen,
      )}
    >
      {chosen && <span aria-hidden data-line-mark="" {...stylex.props(styles.mark)} />}
      {rules(depth)}
      {lead}
      <span {...stylex.props(styles.words)}>
        <button
          type="button"
          data-line-key=""
          aria-current={chosen ? 'page' : undefined}
          onClick={onPick}
          {...stylex.props(styles.key)}
        >
          <span
            {...stylex.props(
              styles.name,
              styles.block,
              // one that is heavy anyhow has no need of it
              strong
                ? styles.strong
                : [chosenInk.word, chosenInk.plain, chosen && chosenInk.chosen],
              quiet && !chosen && styles.quiet,
            )}
          >
            {name}
          </span>
          {under !== undefined && <span {...stylex.props(styles.under)}>{under}</span>}
        </button>
        {fold === null && <span aria-hidden {...stylex.props(styles.foldSeat)} />}
        {fold !== undefined && fold !== null && (
          <button
            type="button"
            aria-label={fold.label}
            aria-expanded={fold.open}
            onClick={fold.onToggle}
            {...stylex.props(styles.fold)}
          >
            <ChevronDownIcon
              aria-hidden
              {...stylex.props(styles.foldGlyph, !fold.open && styles.shut)}
            />
          </button>
        )}
        {mark}
      </span>
      {figure !== undefined && (
        <span
          {...stylex.props(
            styles.figure,
            lead !== undefined && under !== undefined && styles.figureFirst,
          )}
        >
          {figure}
        </span>
      )}
    </div>
  )
}

/** how wide the names of lines are that nobody has yet, one after the other */
const UNNAMED = [84, 66, 98, 72, 90, 60, 78]

/**
 * Lines nobody has the names of yet, each as deep as it is likely to stand;
 * they fade out, since nobody knows how many there are.
 */
export function ContentsWaits({
  depths = [0, 0, 0, 0, 0, 0],
  figures = true,
}: {
  depths?: readonly number[]
  /** something is counted at the end of each */
  figures?: boolean
}) {
  return (
    <div aria-hidden data-slot="folio-lines-wait" {...stylex.props(styles.unnamed)}>
      {depths.map((depth, at) => (
        <div key={at} {...stylex.props(styles.line, styles.still, waveAt(at))}>
          {rules(depth)}
          <span {...stylex.props(styles.words)}>
            <Words w={UNNAMED[at % UNNAMED.length]!} xstyle={styles.name} />
          </span>
          {figures && (
            <span {...stylex.props(styles.figure)}>
              <Words w={[22, 18, 26][at % 3]!} />
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * Some of the lines under a heading that folds them away, with what they come
 * to: the heading stays at the top while its lines are read.
 */
export function ContentsGroup({
  name,
  figure,
  share,
  mark,
  open,
  onToggle,
  children,
}: {
  name: ReactNode
  /** what its lines come to, and out of how much */
  figure?: ReactNode
  /** how full that is, from 0 to 1; none where there is no measure to fill */
  share?: number | undefined
  /** something under a folded heading that must not be missed */
  mark?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section data-slot="folio-group" {...stylex.props(styles.group)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        {...stylex.props(styles.groupHead)}
      >
        <span {...stylex.props(styles.groupWords)}>
          <span {...stylex.props(styles.groupName)}>{name}</span>
          <ChevronDownIcon
            aria-hidden
            {...stylex.props(styles.foldGlyph, styles.groupGlyph, !open && styles.shut)}
          />
          {mark}
          {figure !== undefined && <span {...stylex.props(styles.groupFigure)}>{figure}</span>}
        </span>
        {share !== undefined && (
          <span aria-hidden {...stylex.props(styles.gauge)}>
            <span
              {...stylex.props(styles.gaugeFull)}
              style={{ width: `${String(Math.max(0, Math.min(1, share)) * 100)}%` }}
            />
          </span>
        )}
      </button>
      {open && <div {...stylex.props(styles.list, styles.groupLines)}>{children}</div>}
    </section>
  )
}

/** a heading among the lines, as deep as the lines under it: what they belong to, and what it holds */
export function ContentsPart({
  name,
  tag,
  figure,
  depth = 0,
}: {
  name: ReactNode
  /** a word that says how it stands */
  tag?: ReactNode
  figure?: ReactNode
  depth?: number
}) {
  return (
    <div data-slot="folio-part" {...stylex.props(styles.part)}>
      {rules(depth)}
      <span {...stylex.props(styles.partWords)}>
        <span {...stylex.props(styles.partName)}>{name}</span>
        {tag !== undefined && <span {...stylex.props(styles.tag)}>{tag}</span>}
        {figure !== undefined && <span {...stylex.props(styles.groupFigure)}>{figure}</span>}
      </span>
    </div>
  )
}

/** lines nobody comes for, put away under a word and how many there are */
export function ContentsAway({
  name,
  count,
  open,
  onToggle,
}: {
  name: ReactNode
  count: number
  open: boolean
  onToggle: () => void
}) {
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} {...stylex.props(styles.away)}>
      {name}
      <span>{count}</span>
      <ChevronDownIcon aria-hidden {...stylex.props(styles.awayGlyph, open && styles.turned)} />
    </button>
  )
}
