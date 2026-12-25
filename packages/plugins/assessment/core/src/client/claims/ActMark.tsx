import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { TrailMark } from './sheet/trail.ts'

// What kind of thing was done, as a small round mark: handed in, kept, passed,
// refused, asked for. The same marks stand down a claim's own account, the
// record of what was done and the news of a round.

export type ActMarkKind = TrailMark | 'saved' | 'fold'

const styles = stylex.create({
  mark: {
    display: 'grid',
    boxSizing: 'border-box',
    width: 18,
    height: 18,
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 9,
    borderWidth: 1.4,
    borderStyle: 'solid',
  },
  svg: {
    width: 16,
    height: 16,
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  quiet: {
    borderColor: 'transparent',
    backgroundColor: tokens.surfaceMuted,
    color: tokens.surfaceMutedForeground,
  },
  saved: {
    borderColor: tokens.border,
    backgroundColor: tokens.surface,
    color: tokens.mutedForeground,
  },
  passed: { borderColor: 'transparent', backgroundColor: marks.settled, color: tokens.surface },
  refused: {
    borderColor: marks.past,
    backgroundColor: tokens.surface,
    color: tokens.surfaceMutedForeground,
  },
  asked: { borderColor: 'transparent', backgroundColor: marks.due, color: tokens.foreground },
  now: {
    borderWidth: 2,
    borderColor: tokens.foreground,
    backgroundColor: tokens.surface,
    color: tokens.foreground,
  },
  ahead: { borderColor: tokens.border, backgroundColor: tokens.surface, color: 'transparent' },
})

const GLYPH: Readonly<Record<ActMarkKind, string>> = {
  sent: 'M9 12.2V6.2M6.5 8.6L9 6.1l2.5 2.5',
  saved: 'M6.2 9h5.6',
  passed: 'M5.8 9.3l2.2 2.2 4.3-4.7',
  refused: 'M6.5 6.5l5 5M11.5 6.5l-5 5',
  asked: 'M9 5.3v4M9 12.3h.01',
  raised: 'M5.8 9h6.4M9.6 6.4L12.2 9l-2.6 2.6',
  done: 'M5.8 9h6.4',
  now: 'M9 9h.01',
  ahead: '',
  fold: 'M5.8 9h.01M9 9h.01M12.2 9h.01',
}

const TONE = {
  sent: 'quiet',
  saved: 'saved',
  passed: 'passed',
  refused: 'refused',
  asked: 'asked',
  raised: 'quiet',
  done: 'quiet',
  now: 'now',
  ahead: 'ahead',
  fold: 'quiet',
} as const satisfies Record<ActMarkKind, keyof typeof styles>

export function ActMark({
  mark,
  xstyle,
}: {
  mark: ActMarkKind
  xstyle?: stylex.StyleXStyles | undefined
}) {
  return (
    <span aria-hidden data-mark={mark} {...stylex.props(styles.mark, styles[TONE[mark]], xstyle)}>
      <svg viewBox="1 1 16 16" {...stylex.props(styles.svg)}>
        <path d={GLYPH[mark]} />
      </svg>
    </span>
  )
}
