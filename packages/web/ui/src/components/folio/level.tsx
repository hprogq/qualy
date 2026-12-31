'use client'

import { createContext, use, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronLeftIcon } from 'lucide-react'

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { layout } from '../../theme/layout.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { InLevel } from './key.tsx'

// The first line of a page that is under another, in the hand.
//
// A phone has one head at the top of its window. On the pages a navigation leads
// to it says what is open around them; a page opened from one of those has the way
// back there and its own name in that place, instead of a second head under the
// first, which left it less of the window and said the same things twice.
//
// That it is there is in the html (`data-screen-under`), so whatever stands around
// the page takes its own head away before anything has run. What that head has at
// its far end on every page is still there, and comes in here for it (`LevelTools`).

const styles = stylex.create({
  level: {
    display: { default: 'none', [breakpoints.phone]: 'flex' },
    boxSizing: 'border-box',
    // on a sheet that scrolls it stays at the top; over one it is there anyway
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 4,
    flexShrink: 0,
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingBlock: 3,
    paddingInline: layout.pageGutter,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    backgroundColor: tokens.background,
  },
  // the way back, its arrow at the page's own margin
  back: {
    display: 'grid',
    width: 40,
    height: 44,
    flexShrink: 0,
    placeItems: 'center start',
    marginInlineStart: -8,
    marginInlineEnd: -17,
    borderRadius: tokens.radiusMd,
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  glyph: { width: 24, height: 24 },
  // a name longer than a line goes on to a second one, and no further
  name: {
    display: '-webkit-box',
    WebkitBoxOrient: 'vertical',
    WebkitLineClamp: 2,
    overflow: 'hidden',
    minWidth: 0,
    fontSize: 18,
    lineHeight: '23px',
    fontWeight: 600,
    letterSpacing: '-0.01em',
    overflowWrap: 'anywhere',
    outline: 'none',
  },
  // where it belongs, for a name that alone does not say it
  words: { minWidth: 0 },
  nameOver: { WebkitLineClamp: 1 },
  crumb: {
    display: 'block',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 12.5,
    lineHeight: '17px',
    color: tokens.mutedForeground,
  },
  // their words end where the page does
  keys: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    marginInlineStart: 'auto',
    marginInlineEnd: -10,
  },
  // the last of all, in the corner it has on every other page
  tools: {
    display: { default: 'flex', ':empty': 'none' },
    flexShrink: 0,
    alignItems: 'center',
    marginInlineStart: { default: 'auto', ':is([data-slot=level-keys] ~ *)': 0 },
    // as far from the edge as they are in the head they come from
    marginInlineEnd: `calc(12px - ${layout.pageGutter})`,
  },
})

/** what whoever stands around the page has at hand on every page, for the heads that take its own away */
export const LevelTools = createContext<ReactNode>(null)

/** draws a way back, handed what is written on it: a link, or a key that takes a step */
export type WayBack = (key: {
  readonly className: string
  readonly children: ReactNode
}) => ReactNode

export function FolioLevel({
  back,
  name,
  crumb,
  keys,
  children,
}: {
  back: WayBack
  /** what the page is about */
  name: ReactNode
  /** what that belongs to */
  crumb?: ReactNode
  /** what may be done with all of it, at the far end */
  keys?: ReactNode
  /** something else after the name, which gives way before the name does */
  children?: ReactNode
}) {
  const tools = use(LevelTools)
  return (
    <div data-slot="folio-under" data-screen-under="" {...stylex.props(styles.level)}>
      {back({
        className: stylex.props(styles.back).className ?? '',
        children: <ChevronLeftIcon aria-hidden {...stylex.props(styles.glyph)} />,
      })}
      {/* where a reader who cannot see it is put when the page opens */}
      {crumb === undefined || crumb === '' ? (
        <h1 tabIndex={-1} {...stylex.props(styles.name)}>
          {name}
        </h1>
      ) : (
        <div {...stylex.props(styles.words)}>
          <h1 tabIndex={-1} {...stylex.props(styles.name, styles.nameOver)}>
            {name}
          </h1>
          <span {...stylex.props(styles.crumb)}>{crumb}</span>
        </div>
      )}
      {children}
      {keys !== undefined && keys !== false && (
        <InLevel value>
          <span data-slot="level-keys" {...stylex.props(styles.keys)}>
            {keys}
          </span>
        </InLevel>
      )}
      {tools !== null && <span {...stylex.props(styles.tools)}>{tools}</span>}
    </div>
  )
}
