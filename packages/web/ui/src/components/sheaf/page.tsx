import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Wordmark } from '@qualy/brand/wordmark'
import { layout } from '../../theme/layout.stylex.ts'
import { layoutPreferenceRoot } from '../../theme/layout-preference.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import type { SheafShape } from './shape.ts'
import { sheetStyles } from './sheet-styles.ts'
import { Sheets } from './sheets.tsx'
import { layers, sheaf } from './widths.stylex.ts'

// A page that stands by itself, before the application or between two parts of it:
// signing in, a new password, something to be agreed to. It is written on the front
// one of several sheets of paper (sheets.tsx).
//
// The sheet runs off the foot of the window. What the page is about stands in the
// middle of it, or from its head on where there is something to be read; what goes
// for the whole of it, under a line at its lower edge. A page longer than the window
// is scrolled with the window, sheets and all.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** the words are there once the sheet has begun to take its new size */
const come = stylex.keyframes({ from: { opacity: 0, transform: 'translateY(8px)' } })
const FROM_NARROW = '[data-document-entrance="narrow"]'

const styles = stylex.create({
  root: {
    '--sheaf-tall': '100dvh',
    display: 'flex',
    flexDirection: 'column',
    // the keyboard of a phone takes its part of the window: the middle is that of the rest
    minHeight: layout.seenHeight,
    color: tokens.foreground,
  },
  // it has sheets of its own, and is seen on none that a page may begin with (opening.tsx)
  page: { position: 'relative', zIndex: layers.page },
  drawn: (tall: number) => ({ '--sheaf-tall': `${String(tall)}px`, minHeight: tall }),
  // whatever moves in it on its way in, the page is no higher for that
  frame: {
    position: 'relative',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    overflow: 'clip',
  },
  // the wordmark is where it is on every page after this one
  bar: {
    position: 'absolute',
    insetInline: 0,
    top: 0,
    zIndex: 2,
    display: 'flex',
    alignItems: 'center',
    height: {
      default: layout.topBarHeight,
      [sheaf.hand]: 'calc(64px + env(safe-area-inset-top, 0px))',
    },
    paddingTop: { default: 0, [sheaf.hand]: 'env(safe-area-inset-top, 0px)' },
    paddingBottom: 1,
    paddingInlineStart: 24,
    paddingInlineEnd: { default: 16, [sheaf.hand]: 12 },
  },
  tools: { display: 'flex', alignItems: 'center', gap: 4, marginInlineStart: 'auto' },
  sheet: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    marginTop: 'var(--sheaf-top)',
    marginInline: { default: 'var(--sheaf-side)', [sheaf.hand]: 0 },
  },
  body: {
    display: 'flex',
    flexDirection: 'column',
    flexGrow: 1,
    boxSizing: 'border-box',
    width: '100%',
    maxWidth: { default: 'none', [sheaf.hand]: 488 },
    marginInline: 'auto',
  },
  middle: {
    justifyContent: 'center',
    paddingTop: 'clamp(14px, calc(var(--sheaf-tall) * 0.026), 28px)',
    paddingBottom: 'clamp(16px, calc(var(--sheaf-tall) * 0.034), 36px)',
    paddingInline: { default: 80, [sheaf.hand]: 24 },
  },
  read: {
    paddingTop: {
      default: 'clamp(34px, calc(var(--sheaf-tall) * 0.08 - 16px), 60px)',
      [sheaf.hand]: 32,
    },
    paddingBottom: 22,
    paddingInline: { default: 92, [sheaf.hand]: 24 },
  },
  comes: {
    animationName: {
      default: 'none',
      [stylex.when.ancestor(FROM_NARROW, layoutPreferenceRoot)]: {
        default: come,
        [REDUCE]: 'none',
      },
    },
    animationDuration: '300ms',
    animationDelay: '120ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  foot: {
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  // what is read goes under it, and the answer is where the thumb is
  footStays: {
    position: 'sticky',
    bottom: 0,
    // short of the sheet's own edges
    marginInline: 1,
    backgroundColor: tokens.surface,
  },
  footWords: {
    boxSizing: 'border-box',
    maxWidth: { default: 'none', [sheaf.hand]: 488 },
    marginInline: 'auto',
    paddingTop: 'clamp(13px, calc(var(--sheaf-tall) * 0.022), 20px)',
    paddingBottom: {
      default: 'clamp(14px, calc(var(--sheaf-tall) * 0.024), 22px)',
      [sheaf.hand]:
        'max(clamp(14px, calc(var(--sheaf-tall) * 0.026), 22px), env(safe-area-inset-bottom, 0px))',
    },
    paddingInline: { default: 80, [sheaf.hand]: 24 },
  },
  footRead: { paddingInline: { default: 91, [sheaf.hand]: 23 } },
})

export function Sheaf({
  shape = 'narrow',
  tools,
  foot,
  waiting = false,
  drawn,
  children,
  ...rest
}: {
  /** for a few keys, in the middle of a narrow sheet; or for something to be read, from the head of a wide one */
  readonly shape?: SheafShape
  /** what stands at the end of the bar */
  readonly tools?: ReactNode
  /** what goes for the whole page, at the sheet's lower edge; under something to be read it stays in sight */
  readonly foot?: ReactNode
  /** something was pressed, and the page is on its way to another */
  readonly waiting?: boolean
  /** a picture of such a page, this high: nothing in it answers, and it is no page to go to */
  readonly drawn?: number
  readonly children: ReactNode
  readonly 'data-testid'?: string
}) {
  const reads = shape === 'wide'
  const Page = drawn === undefined ? 'main' : 'div'
  return (
    <div
      data-sheaf={drawn === undefined ? shape : undefined}
      {...rest}
      {...stylex.props(
        sheetStyles.room,
        styles.root,
        drawn === undefined ? styles.page : styles.drawn(drawn),
      )}
    >
      <div {...stylex.props(styles.frame, reads ? sheetStyles.wide : sheetStyles.narrow)}>
        <Sheets shape={shape} waiting={waiting} still={drawn !== undefined} />
        <header {...stylex.props(styles.bar)}>
          <Wordmark height={14} {...(drawn === undefined ? { title: 'Qualy' } : {})} />
          <div {...stylex.props(styles.tools)}>{tools}</div>
        </header>
        <Page {...stylex.props(styles.sheet)}>
          <div {...stylex.props(styles.body, reads ? [styles.read, styles.comes] : styles.middle)}>
            {children}
          </div>
          {foot !== undefined && foot !== null && (
            <div {...stylex.props(styles.foot, reads && [styles.footStays, styles.comes])}>
              <div {...stylex.props(styles.footWords, reads && styles.footRead)}>{foot}</div>
            </div>
          )}
        </Page>
      </div>
    </div>
  )
}
