'use client'
import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { CalendarClockIcon, InboxIcon, type LucideIcon, SearchIcon } from 'lucide-react'
import { Loader } from '@qualy/brand/loader'

import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { useEnters } from '../hooks/use-enters.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { Ring } from './ring.tsx'

// A list, a panel or a page with nothing in it: that it is so, what it takes
// for something to be there, and the one thing to do about it.
//
// Four kinds of nothing, told apart by what stands in the ring, which is the
// product's own mark not yet filled in: none of it has begun, it was asked for
// in a way that leaves nothing, all of it is dealt with, or it is not the time
// for it. Only the third is an achievement, and only it is drawn whole. And
// what is still being worked out has the turning mark there meanwhile.

export type NothingState = 'none' | 'narrowed' | 'clear' | 'shut' | 'working'

const REDUCE = '@media (prefers-reduced-motion: reduce)'
/** a panel somebody made this low has room for the words and what to do, and for no picture */
const LOW = '@container (max-height: 199.98px)'
const rise = stylex.keyframes({ from: { opacity: 0, translate: '0 6px' } })
const settle = stylex.keyframes({ from: { opacity: 0, scale: '0.7' } })

const styles = stylex.create({
  // in a table wider than its pane it stays in the middle of what is seen
  none: {
    position: 'sticky',
    insetInlineStart: 0,
    display: 'flex',
    boxSizing: 'border-box',
    maxWidth: '100%',
    flexDirection: 'column',
    alignItems: 'center',
    paddingBlockStart: { default: 72, [breakpoints.phone]: 52 },
    paddingBlockEnd: { default: 72, [breakpoints.phone]: 40 },
    paddingInline: 28,
    textAlign: 'center',
  },
  small: {
    paddingBlockStart: { default: 36, [LOW]: 12 },
    paddingBlockEnd: { default: 36, [LOW]: 12 },
  },
  fills: { minHeight: 0, flexGrow: 1, justifyContent: 'center' },
  mark: { position: 'relative', display: 'grid', placeItems: 'center' },
  markSmall: { display: { default: 'grid', [LOW]: 'none' } },
  glyph: {
    position: 'absolute',
    width: 24,
    height: 24,
    color: `color-mix(in oklab, ${tokens.foreground} 42%, transparent)`,
  },
  glyphSmall: { width: 19, height: 19 },
  title: {
    margin: 0,
    marginBlockStart: 16,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    textWrap: 'balance',
  },
  titleSmall: { marginBlockStart: 12, fontSize: 15, lineHeight: '22px' },
  says: {
    margin: 0,
    marginBlockStart: 2,
    maxWidth: 420,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'var(--q-tidy-wrap)',
  },
  act: {
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginBlockStart: 18,
  },
  actSmall: { marginBlockStart: { default: 18, [LOW]: 10 } },
  // one after another: the mark, what it says, and what may be done
  comes: {
    animationName: { default: rise, [REDUCE]: 'none' },
    animationDuration: '260ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    animationFillMode: 'backwards',
  },
  second: { animationDelay: '90ms' },
  third: { animationDelay: '150ms' },
  fourth: { animationDelay: '220ms' },
  settles: {
    animationName: { default: settle, [REDUCE]: 'none' },
    animationDuration: '280ms',
    animationTimingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1.2)',
    animationFillMode: 'backwards',
    animationDelay: '180ms',
  },
})

const GLYPH: Readonly<Record<Exclude<NothingState, 'clear' | 'working'>, LucideIcon>> = {
  none: InboxIcon,
  narrowed: SearchIcon,
  shut: CalendarClockIcon,
}

function Glyph({ of: Drawn, xstyle }: { of: LucideIcon; xstyle: stylex.StyleXStyles }) {
  return <Drawn aria-hidden strokeWidth={1.6} {...stylex.props(styles.glyph, xstyle)} />
}

export function Nothing({
  state = 'none',
  icon,
  title,
  says,
  small = false,
  fills = false,
  headingLevel,
  children,
  xstyle,
  markXstyle,
  ...marks
}: {
  state?: NothingState
  /** what would be here, drawn in the ring while none of it is */
  icon?: LucideIcon | undefined
  title: string
  says?: string | undefined
  /** inside a dialog or a panel that has a title of its own right above */
  small?: boolean
  /** it is all its page holds, and stands in the middle of it */
  fills?: boolean
  /** where the page has no other heading for it to stand under */
  headingLevel?: 2 | 3 | undefined
  children?: ReactNode
  xstyle?: stylex.StyleXStyles
  /** where the mark gives way, for whoever needs the room sooner */
  markXstyle?: stylex.StyleXStyles
  'data-testid'?: string | undefined
  'data-empty'?: string | undefined
}) {
  const enters = useEnters()
  const size = small ? 56 : 76
  const Title = headingLevel === undefined ? 'p' : (`h${headingLevel}` as const)
  const comes = (at: stylex.StyleXStyles) => (enters ? [styles.comes, at] : null)
  return (
    <div
      role="status"
      {...marks}
      {...stylex.props(styles.none, small && styles.small, fills && styles.fills, xstyle)}
    >
      <div {...stylex.props(styles.mark, small && styles.markSmall, markXstyle)}>
        {state === 'working' ? (
          <Loader size={size * 0.6} />
        ) : state === 'clear' ? (
          <Ring size={size} pieces={['settled']} mark="check" />
        ) : (
          <>
            <Ring size={size} pieces={[]} faint />
            <Glyph
              of={(state === 'none' ? icon : undefined) ?? GLYPH[state]}
              xstyle={[small && styles.glyphSmall, enters && styles.settles]}
            />
          </>
        )}
      </div>
      <Title
        data-slot="empty-title"
        {...stylex.props(styles.title, small && styles.titleSmall, comes(styles.second))}
      >
        {title}
      </Title>
      {says !== undefined && says !== '' && (
        <p data-slot="empty-description" {...stylex.props(styles.says, comes(styles.third))}>
          {says}
        </p>
      )}
      {children !== undefined && children !== null && children !== false && (
        <div {...stylex.props(styles.act, small && styles.actSmall, comes(styles.fourth))}>
          {children}
        </div>
      )}
    </div>
  )
}
