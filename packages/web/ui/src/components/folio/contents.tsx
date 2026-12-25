'use client'

import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'

// The contents of a folio: a heading, and lines to choose one from.
//
// The chosen line stands on white, with an edge on three sides and none
// towards the sheet, which it lies over by the width of the sheet's own
// edge. Lines are as deep as they are nested, a rule down each level saying
// what belongs to what, because a tree of units or questions may go five and
// more levels down where indenting alone stops being readable.

const EDGE = tokens.border

const styles = stylex.create({
  head: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 22,
    paddingBlockEnd: 14,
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
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowX: 'hidden',
    overflowY: 'auto',
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    paddingBlockStart: 1,
    paddingBlockEnd: 28,
    paddingInlineStart: 8,
  },
  list: { display: 'flex', flexDirection: 'column', gap: 0 },
  gap: { height: 12, flexShrink: 0 },
  heading: {
    paddingBlockStart: 12,
    paddingBlockEnd: 4,
    paddingInlineStart: 12,
    paddingInlineEnd: 14,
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
    width: '100%',
    minHeight: { default: 34, [breakpoints.phone]: 48 },
    alignItems: 'stretch',
    paddingInlineStart: 12,
    paddingInlineEnd: 14,
    borderStartStartRadius: 9,
    borderEndStartRadius: 9,
    fontSize: 14,
    lineHeight: '20px',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: {
      default: 'none',
      ':has([data-line-key]:focus-visible)': `inset 0 0 0 2px ${tokens.focusRing}`,
    },
  },
  tall: {
    minHeight: { default: 40, [breakpoints.phone]: 48 },
    borderStartStartRadius: 10,
    borderEndStartRadius: 10,
  },
  // one step over the sheet's own edge, and clipped where it meets the sheet
  chosen: {
    zIndex: 2,
    backgroundColor: { default: tokens.surface, ':hover': tokens.surface },
    boxShadow: {
      default: `-1px 0 0 0 ${EDGE}, 0 -1px 0 0 ${EDGE}, 0 1px 0 0 ${EDGE}`,
      ':has([data-line-key]:focus-visible)': `-1px 0 0 0 ${EDGE}, 0 -1px 0 0 ${EDGE}, 0 1px 0 0 ${EDGE}, inset 0 0 0 2px ${tokens.focusRing}`,
    },
    clipPath: 'inset(-1px 0 -1px -1px)',
    width: 'calc(100% + 1px)',
    marginInlineEnd: -1,
    paddingInlineEnd: 15,
  },
  key: {
    display: 'block',
    minWidth: 0,
    textAlign: 'start',
    outline: 'none',
    '::after': { content: '""', position: 'absolute', inset: 0 },
  },
  rule: {
    flexShrink: 0,
    boxSizing: 'border-box',
    width: 14,
    borderInlineStartWidth: 1.5,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: `color-mix(in oklab, ${tokens.foreground} 14%, transparent)`,
  },
  // five and more levels leave no room for a full step each
  ruleTight: { width: 9 },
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
    paddingInlineStart: 8,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  fold: {
    position: 'relative',
    zIndex: 1,
    display: 'grid',
    placeItems: 'center',
    flexShrink: 0,
    width: 24,
    height: 24,
    marginInlineStart: -4,
    borderRadius: 6,
    color: tokens.mutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  foldGlyph: {
    width: 13,
    height: 13,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  shut: { transform: 'rotate(-90deg)' },
})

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
export function ContentsList({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <nav aria-label={label} data-slot="folio-lines" {...stylex.props(styles.scroller)}>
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
  strong = false,
  tall = false,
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
  /** a line that names a group of others */
  strong?: boolean
  /** a line about the whole */
  tall?: boolean
  /** how many levels down it stands */
  depth?: number
  fold?: { readonly open: boolean; readonly label: string; readonly onToggle: () => void }
  onPick: () => void
  /** what the line is about, for whoever looks it up in the page */
  id?: string
}) {
  return (
    <div
      data-slot="folio-line"
      data-line={id}
      data-chosen={chosen || undefined}
      {...stylex.props(styles.line, tall && styles.tall, chosen && styles.chosen)}
    >
      {Array.from({ length: depth }, (_, level) => (
        <span
          key={level}
          aria-hidden
          {...stylex.props(styles.rule, depth > 3 && styles.ruleTight)}
        />
      ))}
      <span {...stylex.props(styles.words)}>
        <button
          type="button"
          data-line-key=""
          aria-current={chosen ? 'page' : undefined}
          onClick={onPick}
          {...stylex.props(styles.key)}
        >
          <span {...stylex.props(styles.name, styles.block, (strong || chosen) && styles.strong)}>
            {name}
          </span>
          {under !== undefined && <span {...stylex.props(styles.under)}>{under}</span>}
        </button>
        {fold !== undefined && (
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
      {figure !== undefined && <span {...stylex.props(styles.figure)}>{figure}</span>}
    </div>
  )
}
