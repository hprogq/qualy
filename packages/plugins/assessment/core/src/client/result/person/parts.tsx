import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon } from 'lucide-react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { ParticipantDto } from './model.ts'

// What the column beside an account and the head over it are both made of.

const styles = stylex.create({
  back: {
    display: 'inline-flex',
    minWidth: 0,
    height: 30,
    alignItems: 'center',
    gap: 6,
    paddingInline: 6,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceMuted },
    fontFamily: 'inherit',
    fontSize: 13,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  backIcon: { width: 15, height: 15, flexShrink: 0 },
  backWords: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  chips: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  // the roster standing as a chip beside the name: counted in, or taken off
  chip: {
    display: 'inline-flex',
    flexShrink: 0,
    alignItems: 'center',
    height: 22,
    borderRadius: 6,
    paddingInline: 8,
    fontSize: 12,
    fontWeight: 500,
    whiteSpace: 'nowrap',
  },
  chipActive: {
    backgroundColor: `color-mix(in oklab, ${tokens.success} 15%, transparent)`,
    color: tokens.successForeground,
  },
  chipExcluded: { backgroundColor: tokens.surfaceMuted, color: tokens.surfaceMutedForeground },
  chipMoved: {
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, transparent)`,
    color: tokens.warningForeground,
  },
})

export function BackKey({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      // the words on it are the list's name; what it is called says where it goes
      aria-label={m.participantResults_back()}
      {...stylex.props(styles.back)}
      onClick={onBack}
    >
      <ArrowLeftIcon aria-hidden {...stylex.props(styles.backIcon)} />
      {/* the list's own name: where pressing it lands, in the fewest words */}
      <span {...stylex.props(styles.backWords)}>{m.participantResults_tab()}</span>
    </button>
  )
}

/** whether they are on the round, and whether they moved since */
export function RosterChips({ participant }: { participant: ParticipantDto }) {
  const excluded = participant.status === 'excluded'
  return (
    <span {...stylex.props(styles.chips)}>
      <span
        data-testid="participant-roster"
        data-status={participant.status}
        {...stylex.props(styles.chip, excluded ? styles.chipExcluded : styles.chipActive)}
      >
        {(excluded ? m.roster_excluded : m.roster_active)()}
      </span>
      {participant.placement !== 'current' && (
        <span
          data-testid="participant-placement"
          data-placement={participant.placement}
          {...stylex.props(styles.chip, styles.chipMoved)}
        >
          {(participant.placement === 'changed'
            ? m.participant_placementChanged
            : m.participant_placementGone)()}
        </span>
      )}
    </span>
  )
}
