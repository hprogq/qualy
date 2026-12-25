import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { MarkKind } from './reads.ts'

// How a capability of somebody's stands, as one small mark: given by the
// organization, given for this round alone, waiting for an answer, not taken,
// turned off. The same marks head the counts over the list, so the page is
// its own key.

const styles = stylex.create({
  mark: { flexShrink: 0, display: 'block' },
  ink: { stroke: tokens.foreground },
  quiet: { stroke: tokens.mutedForeground },
  gained: { stroke: tokens.successForeground },
  gainedPlate: { fill: `color-mix(in oklab, ${tokens.success} 20%, ${tokens.surface})` },
  taken: { stroke: tokens.warningForeground },
  takenPlate: { fill: `color-mix(in oklab, ${tokens.warning} 24%, ${tokens.surface})` },
})

const CHECK = 'm7.4 12.4 3.2 3.2 6.2-6.6'
const SHAPES: Record<MarkKind, { readonly path: string; readonly weight: number }> = {
  held: { path: CHECK, weight: 2.2 },
  temporary: { path: 'm8.4 12.2 2.6 2.6 4.8-5', weight: 2 },
  offered: { path: 'M12 7.2v9.6M7.2 12h9.6', weight: 2.2 },
  refused: { path: 'm8.4 8.4 7.2 7.2M15.6 8.4l-7.2 7.2', weight: 1.9 },
  off: { path: 'M7.4 12h9.2', weight: 2.2 },
  lost: { path: 'M7.4 12h9.2', weight: 2.2 },
}

export function Mark({
  kind,
  size = 23,
  label,
}: {
  kind: MarkKind
  size?: number
  /** what it says, where no words beside it do */
  label?: string
}) {
  const { path, weight } = SHAPES[kind]
  const plate =
    kind === 'offered'
      ? styles.gainedPlate
      : kind === 'off' || kind === 'lost'
        ? styles.takenPlate
        : null
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      data-mark={kind}
      {...(label === undefined ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label })}
      {...stylex.props(styles.mark)}
    >
      {plate !== null && (
        <rect x="1" y="1" width="22" height="22" rx="6.5" {...stylex.props(plate)} />
      )}
      {kind === 'temporary' && (
        <circle
          cx="12"
          cy="12"
          r="9.8"
          strokeWidth="1.5"
          strokeDasharray="3.08 3.08"
          {...stylex.props(styles.ink)}
        />
      )}
      <path
        d={path}
        strokeWidth={weight}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...stylex.props(
          kind === 'offered'
            ? styles.gained
            : plate !== null
              ? styles.taken
              : kind === 'refused'
                ? styles.quiet
                : styles.ink,
        )}
      />
    </svg>
  )
}
