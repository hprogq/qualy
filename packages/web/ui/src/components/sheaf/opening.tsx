import { useEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Wordmark } from '@qualy/brand/wordmark'
import { layout } from '../../theme/layout.stylex.ts'
import { layoutPreferenceRoot } from '../../theme/layout-preference.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { sheafEntered, sheafOnScreen, sheafOpened } from './shape.ts'
import { BEHIND, sheetStyles } from './sheet-styles.ts'
import { layers, sheaf } from './widths.stylex.ts'

// What a page begins with that is reached from a page on several sheets: the same
// sheets, where they lay, with nothing on the front one any more. That one takes
// the window, and the page is there.
//
// It lies over the page, which is whole and can be used under it, and is drawn by
// whoever draws the page: the first frame of a document that somebody signed in to
// is the last one of the document they signed in on, before a script has run. All
// that moves is moved by the compositor, for these are the moments in which the page
// is taken over and the main thread has no time.
//
// A page that stands on such sheets itself has them already, lays them where it wants
// them (sheets.tsx), and lies over these.
//
// The front sheet is in three parts here, two corners and what is between them. Made
// larger as one it would have its corners and its edges made larger with it; so the
// corners go to those of the window as they are, and only the part between is drawn out.

const REDUCE = '@media (prefers-reduced-motion: reduce)'

const FROM_NARROW = '[data-document-entrance="narrow"]'
const FROM_WIDE = '[data-document-entrance="wide"]'

const UP = 'calc(-1 * (var(--sheaf-top) + var(--sheaf-round)))'
const OUT = '(var(--sheaf-side) + var(--sheaf-round))'
const left = stylex.keyframes({
  to: { transform: `translate3d(calc(-1 * ${OUT}), ${UP}, 0)` },
})
const right = stylex.keyframes({ to: { transform: `translate3d(calc(${OUT}), ${UP}, 0)` } })
const between = stylex.keyframes({
  to: {
    transform: `translate3d(0, ${UP}, 0) scaleX(tan(atan2(100cqw, calc(100cqw - 2 * ${OUT}))))`,
  },
})
const behind = stylex.keyframes({ to: { transform: 'scale(1.35, 1.2)' } })
const away = stylex.keyframes({ '0%, 22%': { opacity: 1 }, '100%': { opacity: 0 } })
const gone = stylex.keyframes({ to: { opacity: 0 } })

const styles = stylex.create({
  opening: {
    '--sheaf-tall': '100dvh',
    position: 'fixed',
    inset: 0,
    zIndex: layers.opening,
    overflow: 'clip',
    pointerEvents: 'none',
    display: {
      default: 'none',
      [stylex.when.ancestor(FROM_NARROW, layoutPreferenceRoot)]: {
        default: 'block',
        [REDUCE]: 'none',
      },
      [stylex.when.ancestor(FROM_WIDE, layoutPreferenceRoot)]: {
        default: 'block',
        [REDUCE]: 'none',
      },
    },
    backgroundColor: tokens.desk,
    color: tokens.foreground,
    animationName: away,
    animationDuration: '560ms',
    animationTimingFunction: 'ease-out',
    animationFillMode: 'forwards',
  },
  // where the front one lay on the page before
  laid: {
    position: 'absolute',
    inset: 0,
    '--sheaf-side': {
      default: sheaf.narrowSide,
      [stylex.when.ancestor(FROM_WIDE, layoutPreferenceRoot)]: {
        default: sheaf.wideSide,
        [sheaf.hand]: sheaf.handSide,
      },
      [sheaf.hand]: sheaf.handSide,
    },
    '--sheaf-top': {
      default: sheaf.narrowTop,
      [stylex.when.ancestor(FROM_WIDE, layoutPreferenceRoot)]: {
        default: sheaf.wideTop,
        [sheaf.hand]: sheaf.handTop,
      },
      [sheaf.hand]: sheaf.handTop,
    },
    '--sheaf-round': { default: '22px', [sheaf.hand]: '26px' },
  },
  moves: {
    animationDuration: '560ms',
    animationTimingFunction: 'cubic-bezier(0.32, 0.72, 0, 1)',
    animationFillMode: 'forwards',
  },
  behind: { transformOrigin: '50% 100%', transform: 'none', animationName: behind },
  part: {
    position: 'absolute',
    boxSizing: 'border-box',
    top: 'var(--sheaf-top)',
    // it still reaches the foot of the window when it is at the head of it
    bottom: UP,
    borderStyle: 'solid',
    borderColor: tokens.border,
    backgroundColor: tokens.surface,
  },
  left: {
    left: 'var(--sheaf-side)',
    right: 'calc(50% - 1px)',
    borderWidth: '1px 0 0 1px',
    borderTopLeftRadius: 'var(--sheaf-round)',
    animationName: left,
  },
  right: {
    left: 'calc(50% - 1px)',
    right: 'var(--sheaf-side)',
    borderWidth: '1px 1px 0 0',
    borderTopRightRadius: 'var(--sheaf-round)',
    animationName: right,
  },
  between: {
    insetInline: `calc${OUT}`,
    borderWidth: '1px 0 0',
    animationName: between,
  },
  // where it is on the page under it as well, except in a hand
  bar: {
    position: 'absolute',
    insetInlineStart: 24,
    top: 0,
    display: 'flex',
    alignItems: 'center',
    height: {
      default: layout.topBarHeight,
      [sheaf.hand]: 'calc(64px + env(safe-area-inset-top, 0px))',
    },
    paddingTop: { default: 0, [sheaf.hand]: 'env(safe-area-inset-top, 0px)' },
    paddingBottom: 1,
    animationName: { default: 'none', [sheaf.hand]: gone },
    animationDuration: '140ms',
    animationFillMode: 'forwards',
  },
})

/** longer than any of it lasts, whenever the page is taken over */
const OVER_MS = 1200

export function SheafOpening() {
  const over = useRef<HTMLDivElement>(null)
  // Nobody hears the end of what is over before the page is taken over, and a page
  // that stands on sheets itself lays them without this. What a document came out
  // of is of no use to it after that; what this page may be left for by then is.
  useEffect(() => {
    const came = sheafEntered()
    if (came === null) return
    const done = setTimeout(() => {
      const plays = over.current?.getAnimations().some(({ playState }) => playState === 'running')
      if (!plays && sheafEntered() === came) sheafOpened()
    }, OVER_MS)
    return () => clearTimeout(done)
  }, [])
  return (
    <div
      ref={over}
      aria-hidden
      data-sheaf-opening=""
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && sheafOnScreen() === undefined) sheafOpened()
      }}
      {...stylex.props(sheetStyles.room, styles.opening)}
    >
      <div {...stylex.props(styles.laid)}>
        {BEHIND.map(({ key, at, tone }) => (
          <span
            key={key}
            {...stylex.props(sheetStyles.sheet, at, tone, styles.moves, styles.behind)}
          >
            <span {...stylex.props(sheetStyles.line)} />
          </span>
        ))}
        <span {...stylex.props(styles.part, styles.moves, styles.left)} />
        <span {...stylex.props(styles.part, styles.moves, styles.right)} />
        <span {...stylex.props(styles.part, styles.moves, styles.between)} />
        <span {...stylex.props(styles.bar)}>
          <Wordmark height={14} />
        </span>
      </div>
    </div>
  )
}
