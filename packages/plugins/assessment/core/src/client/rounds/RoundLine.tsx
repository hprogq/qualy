import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { entrance } from '@qualy/ui/entrance'
import { Bone, Words, waveAt } from '@qualy/ui/outline'
import { PageLink } from '@qualy/web-runtime'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useCarried } from '@qualy/ui/use-carried'
import { ringOf, standsAlready } from '../times/running-down.ts'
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
  // grey, there is one thing in a line of words and no gap before it
  waits: { backgroundColor: 'transparent' },
  waitsSays: { columnGap: 0 },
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
  turn,
}: {
  round: Round
  /** another stands over it on the same sheet */
  ruled?: boolean
  hand?: boolean
  /** the year is said over it, and is not said again */
  dated?: 'whole' | 'in-year'
  /** which of those that come with the page it is; none for one that is added to it */
  turn?: number | undefined
}) {
  const day = useEndedDay(round.timezone)
  const stand = useStand(stagesIn(round), round.status, round.timezone)
  const bare = round.status !== 'active'
  const ring = useRef<HTMLSpanElement>(null)
  useCarried(ringOf(round.id), ring, { onCarried: () => standsAlready(ring.current) })
  const comes = turn !== undefined && entrance.comes(turn)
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
        <span ref={ring} {...stylex.props(styles.ring, bare && styles.ringBare, comes)}>
          <RoundRing status={round.status} stand={stand} size={30} />
        </span>
        <span {...stylex.props(styles.words, comes)}>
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

/** one of them before it is known, as tall as one with a name of two lines, or of one where it is over */
export function LineOutline({
  at,
  bare = false,
  hand = false,
}: {
  /** which of them it is, from the top of the page */
  at: number
  bare?: boolean
  hand?: boolean
}) {
  const name = [
    styles.name,
    bare && styles.nameBare,
    hand && styles.nameHand,
    hand && bare && styles.nameHandBare,
  ]
  return (
    <span
      {...stylex.props(
        styles.line,
        styles.waits,
        bare && styles.bare,
        hand && styles.hand,
        hand && bare && styles.handBare,
        at > 0 && !bare && styles.ruled,
        waveAt(at),
      )}
    >
      <span {...stylex.props(styles.ring, bare && styles.ringBare)}>
        <Bone round w={30} h={30} />
      </span>
      <span {...stylex.props(styles.words)}>
        <Words w="84%" h={12} xstyle={name} />
        {!bare && <Words w="58%" h={12} xstyle={name} />}
        <Words w={bare ? 96 : '66%'} h={10} xstyle={[styles.says, styles.waitsSays]} />
      </span>
    </span>
  )
}
