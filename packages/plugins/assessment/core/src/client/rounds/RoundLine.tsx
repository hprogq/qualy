import * as stylex from '@stylexjs/stylex'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useStand } from '../times/stand.ts'
import { Broken } from './Broken.tsx'
import { Counts } from './Counts.tsx'
import { useEndedDay } from './days.ts'
import { endedAtOf, type Round, stagesIn } from './round.ts'
import { RoundRing } from './RoundRing.tsx'
import * as m from '#messages'

// One of the others, beside the round in front or under it: where it stands,
// what it is called and how much waits in it. The whole of it is the way in.

const styles = stylex.create({
  row: { display: 'flex', minWidth: 0 },
  line: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexGrow: 1,
    gap: 14,
    paddingBlock: '15px 16px',
    paddingInline: '17px 16px',
    color: 'inherit',
    textDecoration: 'none',
    outline: 'none',
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  // over, or not begun: it stands on the ground, and not on a sheet of its own
  bare: { paddingBlock: 9, borderRadius: 11 },
  ruled: {
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
  },
  hand: { gap: 13, paddingBlock: '14px 15px', paddingInline: '15px 14px' },
  handBare: { paddingBlock: '9px 10px' },
  // the top of the ring and the top of the letters beside it are level
  ring: { display: 'flex', flexShrink: 0, alignSelf: 'flex-start', marginBlockStart: 4 },
  ringBare: { marginBlockStart: 5 },
  words: { display: 'flex', minWidth: 0, flexGrow: 1, flexDirection: 'column' },
  name: {
    fontSize: 15,
    lineHeight: '23px',
    fontWeight: 600,
    letterSpacing: '-0.006em',
    textWrap: 'balance',
  },
  nameBare: { fontSize: 14.5, fontWeight: 400 },
  nameHand: { fontSize: 16, lineHeight: '24px', letterSpacing: '-0.008em' },
  nameHandBare: { fontSize: 15, lineHeight: '23px', letterSpacing: 0 },
  says: {
    display: 'flex',
    minWidth: 0,
    columnGap: 12,
    marginBlockStart: 2,
    fontSize: 13.5,
    lineHeight: '20px',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.mutedForeground,
  },
  stage: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  left: { flexShrink: 0, whiteSpace: 'nowrap' },
})

export function RoundLine({
  round,
  ruled = false,
  hand = false,
  dated = 'whole',
}: {
  round: Round
  /** another stands over it on the same sheet */
  ruled?: boolean
  hand?: boolean
  /** the year is said over it, and is not said again */
  dated?: 'whole' | 'in-year'
}) {
  const day = useEndedDay(round.timezone)
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  const bare = round.status !== 'active'
  const ended = endedAtOf(round)
  const says =
    round.status === 'draft' ? (
      <span>{m.desk_notBegun()}</span>
    ) : round.status === 'archived' ? (
      <span>
        {ended === null
          ? m.status_archived()
          : dated === 'whole'
            ? day.whole(ended)
            : day.inYear(ended)}
      </span>
    ) : (
      <>
        <span {...stylex.props(styles.stage)}>
          {stand.stage === null ? m.desk_notBegun() : stand.name}
        </span>
        {stand.text !== null && <span {...stylex.props(styles.left)}>{stand.text}</span>}
      </>
    )
  return (
    <li data-round={round.id} data-status={round.status} {...stylex.props(styles.row)}>
      <PageLink
        page="assessment/batch"
        params={{ batchId: round.id }}
        {...stylex.props(
          styles.line,
          bare && styles.bare,
          hand && styles.hand,
          hand && bare && styles.handBare,
          ruled && !bare && styles.ruled,
        )}
      >
        <span {...stylex.props(styles.ring, bare && styles.ringBare)}>
          <RoundRing status={round.status} stand={stand} size={30} />
        </span>
        <span {...stylex.props(styles.words)}>
          <span
            {...stylex.props(
              styles.name,
              bare && styles.nameBare,
              hand && styles.nameHand,
              hand && bare && styles.nameHandBare,
            )}
          >
            <Broken name={round.name} />
          </span>
          <span {...stylex.props(styles.says)}>{says}</span>
          <Counts round={round} />
        </span>
      </PageLink>
    </li>
  )
}
