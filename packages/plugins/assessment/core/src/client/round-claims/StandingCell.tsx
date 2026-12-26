import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import { stepWord } from '../claims/words.ts'
import { RING_OF, standingWord } from './standing.ts'
import type { ClaimDto } from './use-round-claims.ts'
import { useStandingAside } from './use-standing-aside.ts'

const styles = stylex.create({
  cell: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 9 },
  // how it stands comes first: a time beside it is left out whole, not cut, where
  // there is no room for both
  fits: { flexWrap: 'wrap', height: 22, overflow: 'hidden' },
  state: { display: 'flex', minWidth: 0, maxWidth: '100%', alignItems: 'center', gap: 9 },
  words: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  due: { fontWeight: 500, color: tokens.warningForeground },
  quiet: { color: tokens.mutedForeground },
  aside: {
    flexShrink: 0,
    marginInlineStart: 'auto',
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  // a reason is somebody's sentence, and gives way before the state does
  why: {
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '55%',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
})

/** how a claim stands, on its line of the table */
export function StandingCell({ claim, now }: { claim: ClaimDto; now: number }) {
  const listed = useList()
  const asideOf = useStandingAside()
  const aside = asideOf(claim, now)
  const waits = claim.state === 'owner' || claim.state === 'stuck'
  return (
    <span
      data-state={claim.state}
      {...stylex.props(styles.cell, aside?.why !== true && styles.fits)}
    >
      <span {...stylex.props(styles.state)}>
        <ClaimRing
          state={RING_OF[claim.state]}
          course={claim.total === 0 ? null : claim}
          size={16}
        />
        <span
          {...stylex.props(
            styles.words,
            waits && styles.due,
            (claim.state === 'off' || claim.state === 'gone') && styles.quiet,
          )}
        >
          {/* while it is out the step says more than that it is */}
          {claim.state === 'review' && claim.step !== null
            ? stepWord(claim.step, listed)
            : standingWord(claim)}
        </span>
      </span>
      {aside !== null && (
        <span
          title={aside.why ? aside.says : undefined}
          {...stylex.props(styles.aside, aside.why && styles.why)}
        >
          {aside.says}
        </span>
      )}
    </span>
  )
}
