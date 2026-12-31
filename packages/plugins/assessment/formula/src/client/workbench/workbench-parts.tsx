import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { workbenchStyles as w } from './workbench-styles.ts'

/**
 * How a view stands, for the dot on its tab.
 *
 * 'working' is its own face on purpose: while the compiler is being asked
 * again, the answer is not yet known, and a dot that vanishes and comes back
 * reads as a fault of the page rather than as work in progress.
 */
export type Tone = 'good' | 'bad' | 'warn' | 'working' | 'quiet'

const styles = stylex.create({
  tipHost: { display: 'inline-flex' },
  tipHostWide: { display: 'flex', width: '100%' },
  dot: {
    display: 'inline-block',
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: `color-mix(in oklab, ${tokens.mutedForeground} 40%, transparent)`,
  },
  dotGood: { backgroundColor: tokens.success },
  dotBad: { backgroundColor: tokens.danger },
  dotWarn: { backgroundColor: tokens.warning },
  // the answer is on its way: a ring where a filled dot will be
  dotWorking: {
    backgroundColor: 'transparent',
    boxShadow: `inset 0 0 0 1.5px color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)`,
  },
  // a column's name, as a bar the column hangs from: as tall as the source
  // pane's head beside it, on the same rule, so the two read as one row
  columnHead: {
    display: 'flex',
    height: 38,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingInline: 16,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    backgroundColor: tokens.surface,
  },
  columnTitle: {
    flexShrink: 0,
    margin: 0,
    fontSize: 13,
    fontWeight: 600,
    color: tokens.foreground,
  },
})

/** the dot a tab or a line carries */
export function ToneDot({ tone }: { readonly tone: Tone }) {
  return (
    <span
      aria-hidden
      data-tone={tone}
      {...stylex.props(
        styles.dot,
        tone === 'good' && styles.dotGood,
        tone === 'bad' && styles.dotBad,
        tone === 'warn' && styles.dotWarn,
        tone === 'working' && styles.dotWorking,
      )}
    />
  )
}

/** a column's name, as the bar the column hangs from */
export function ColumnHead({
  title,
  note,
  action,
}: {
  readonly title: string
  readonly note?: ReactNode
  readonly action?: ReactNode
}) {
  return (
    <div {...stylex.props(styles.columnHead)}>
      <h2 {...stylex.props(styles.columnTitle)}>{title}</h2>
      <span {...stylex.props(w.spring)} />
      {note}
      {action}
    </div>
  )
}

/** a hint on hover and focus, which a disabled control cannot carry itself */
export function Hinted({
  hint,
  wide = false,
  children,
}: {
  readonly hint: string | null
  readonly wide?: boolean
  readonly children: ReactNode
}) {
  if (hint === null) return <>{children}</>
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span tabIndex={0} {...stylex.props(wide ? styles.tipHostWide : styles.tipHost)}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent>{hint}</TooltipContent>
    </Tooltip>
  )
}
