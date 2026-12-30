import * as stylex from '@stylexjs/stylex'
import { Ring } from '@qualy/ui/ring'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { LeftRing } from '../times/marks.tsx'
import type { Stand } from '../times/stand.ts'
import type { RoundStatus } from './reads.ts'

// A round beside its name: what is left of its stage, dashes while it is
// being set up, and a pale ring with a tick once it is over.

const styles = stylex.create({
  over: { display: 'block', flexShrink: 0 },
  around: { stroke: `color-mix(in oklab, ${tokens.foreground} 17%, transparent)` },
  tick: { stroke: marks.settled },
})

function Over({ size }: { size: number }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      width={size}
      height={size}
      fill="none"
      {...stylex.props(styles.over)}
    >
      <circle cx={10} cy={10} r={8.35} strokeWidth={3.3} {...stylex.props(styles.around)} />
      <path
        d="M7.2 10.2l2 2 3.7-4.1"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        {...stylex.props(styles.tick)}
      />
    </svg>
  )
}

/** as each of the sizes is made: how thick, and of how many pieces */
const MADE = { 30: [5, 16], 20: [3.3, 12] } as const

export function RoundRing({
  status,
  stand,
  size,
}: {
  status: RoundStatus
  stand: Stand
  /** beside two lines of words, or in one line of a table */
  size: keyof typeof MADE
}) {
  if (status === 'archived') return <Over size={size} />
  if (status === 'draft') return <Ring size={size} pieces={[]} faint />
  const [weight, pieces] = MADE[size]
  return (
    <LeftRing
      size={size}
      weight={weight}
      pieces={pieces}
      full={stand.full}
      due={stand.loud !== 'open'}
      still={stand.stage === null ? 'spent' : 'running'}
    />
  )
}
