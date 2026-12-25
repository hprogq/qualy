import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useWhen } from '../batch/when.ts'
import { ClaimName } from '../claims/ClaimName.tsx'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import type { Claim } from '../claims/model.ts'
import { useClaimHand } from '../claims/own/hand.ts'
import { stateWordOf } from '../claims/sheet/facts.ts'
import * as m from '#messages'

// The claims that are over without a result: given up by their owner, taken
// back by the office, or gone with their question. Put away at the end of the
// list, since nothing more comes of them - unless one of them was somebody
// else's doing and its owner has not seen that yet.

const styles = stylex.create({
  part: { maxWidth: 1040, marginBlockStart: 24 },
  head: {
    display: 'inline-flex',
    minHeight: { default: 32, [breakpoints.phone]: 44 },
    alignItems: 'center',
    gap: 6,
    padding: 0,
    borderRadius: tokens.radiusSm,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    color: tokens.mutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  glyph: {
    width: 14,
    height: 14,
    transitionProperty: { default: 'transform', '@media (prefers-reduced-motion: reduce)': 'none' },
    transitionDuration: '160ms',
  },
  turned: { transform: 'rotate(180deg)' },
  row: {
    boxSizing: 'border-box',
    display: 'grid',
    width: 'calc(100% + 24px)',
    minHeight: { default: 38, [breakpoints.phone]: 52 },
    marginInline: -12,
    paddingInline: 12,
    gridTemplateColumns: '22px minmax(0, 1fr) auto auto',
    alignItems: 'center',
    columnGap: 14,
    borderRadius: 9,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
    textAlign: 'start',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  quiet: { fontSize: 13, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
})

const nobody = () => ''

export function GoneClaims({
  claims,
  here,
  alone = false,
}: {
  claims: readonly Claim[]
  here: boolean
  /** there is nothing else to read here: they are not put away */
  alone?: boolean
}) {
  const news = claims.some((claim) => claim.fresh)
  const [turned, setTurned] = useState<boolean | null>(null)
  // opened for what is new in it, it stays open while that is read
  const [told, setTold] = useState(news)
  if (news && !told) setTold(true)
  const when = useWhen()
  const hand = useClaimHand()
  if (claims.length === 0) return null
  const open = turned ?? (told || alone)
  return (
    <section data-part="gone" {...stylex.props(styles.part)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setTurned(!open)}
        {...stylex.props(styles.head)}
      >
        {m.mine_gone()}
        <span>{claims.length}</span>
        <ChevronDownIcon aria-hidden {...stylex.props(styles.glyph, open && styles.turned)} />
      </button>
      {open &&
        claims.map((claim) => (
          <button
            key={claim.id}
            type="button"
            data-claim={claim.id}
            data-state="gone"
            onClick={() => hand.open(claim.id)}
            {...stylex.props(styles.row)}
          >
            <ClaimRing state="gone" course={null} size={18} />
            <ClaimName
              name={claim.name}
              question={claim.item.title}
              fresh={claim.fresh}
              short={!here}
            />
            <span {...stylex.props(styles.quiet)}>{stateWordOf(claim, undefined, nobody)}</span>
            <span {...stylex.props(styles.quiet)}>
              {when.day(
                Date.parse(claim.entry.currentRevision?.createdAt ?? claim.entry.createdAt),
              )}
            </span>
          </button>
        ))}
    </section>
  )
}
