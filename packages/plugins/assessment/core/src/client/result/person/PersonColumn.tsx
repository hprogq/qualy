import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Count } from '@qualy/ui/count'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { PersonShown } from './model.ts'
import { BackKey, RosterChips } from './parts.tsx'
import { personStyles } from './styles.ts'

const styles = stylex.create({
  // ---- beside the work, in the column ----
  // As tall as the column at least, the list under the facts taking what
  // they leave; a column too short for both scrolls whole.
  panel: {
    display: 'flex',
    flexGrow: 1,
    flexShrink: 0,
    flexDirection: 'column',
    gap: 16,
    paddingInline: 16,
    paddingTop: 12,
    paddingBottom: 16,
  },
  panelTop: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginInline: -6,
  },
  identity: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 8 },
  // the standing, and the way to change it at the far end of the same line
  standingLine: {
    display: 'flex',
    minHeight: 30,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  // The facts as a short list, each name over its value. The column is
  // narrow, and a name beside its value took the room from the value in
  // whichever language names it at length - where somebody stands, said
  // from its own end, lost its end first. The short ones share a line two
  // abreast, so the list under them has the room; where they stand takes a
  // line of its own.
  facts: {
    display: 'grid',
    gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
    gridAutoFlow: 'row dense',
    columnGap: 12,
    rowGap: 10,
    margin: 0,
    fontSize: 13,
  },
  fact: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 2 },
  factWide: { gridColumn: '1 / -1' },
  factName: { margin: 0, fontSize: 12, color: tokens.mutedForeground },
  factValue: {
    display: 'flex',
    minWidth: 0,
    margin: 0,
    color: tokens.foreground,
    overflowWrap: 'anywhere',
  },
  // the two halves, as the entries of the column they stand in
  halves: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  half: {
    display: 'flex',
    height: 36,
    alignItems: 'center',
    gap: 8,
    paddingInline: 10,
    borderWidth: 0,
    borderRadius: tokens.radiusMd,
    backgroundColor: {
      default: 'transparent',
      ':hover': `color-mix(in oklab, ${tokens.surfaceMuted} 60%, transparent)`,
    },
    fontFamily: 'inherit',
    fontSize: 14,
    textAlign: 'start',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  halfOn: {
    fontWeight: 600,
    color: tokens.foreground,
    backgroundColor: { default: tokens.surfaceMuted, ':hover': tokens.surfaceMuted },
  },
  halfWord: { flexGrow: 1 },
  halfFigure: {
    fontSize: 13,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
})

/** the person beside their work: who they are, the two halves, and the list under them */
export function PersonColumn({
  facts,
  absent,
  standingKey,
  neighbors,
  halves,
  view,
  onView,
  onBack,
  roster,
}: PersonShown & { readonly roster: ReactNode }) {
  const { participant } = facts
  return (
    <div data-testid="participant-panel" data-absent={absent} {...stylex.props(styles.panel)}>
      <div {...stylex.props(styles.panelTop)}>
        <BackKey onBack={onBack} />
        {neighbors?.('column')}
      </div>
      {absent === undefined && (
        <>
          <div {...stylex.props(styles.identity)}>
            {participant === undefined ? (
              <Skeleton className={stylex.props(personStyles.nameBone).className} />
            ) : (
              <>
                <h1 {...stylex.props(personStyles.name)}>{participant.displayName}</h1>
                <div {...stylex.props(styles.standingLine)}>
                  <RosterChips participant={participant} />
                  {standingKey}
                </div>
              </>
            )}
          </div>
          {participant === undefined ? (
            <Skeleton className={stylex.props(personStyles.numberBone).className} />
          ) : (
            <dl {...stylex.props(styles.facts)}>
              <div {...stylex.props(styles.fact)}>
                <dt {...stylex.props(styles.factName)}>{facts.numberName}</dt>
                <dd data-fact="number" {...stylex.props(styles.factValue, personStyles.numeric)}>
                  {facts.number}
                </dd>
              </div>
              {facts.unit !== null && (
                <div {...stylex.props(styles.fact, styles.factWide)}>
                  <dt {...stylex.props(styles.factName)}>{m.roster_units()}</dt>
                  <dd
                    data-fact="unit"
                    data-path={facts.path}
                    data-unknown={facts.unknown}
                    {...stylex.props(styles.factValue)}
                  >
                    {facts.unit}
                  </dd>
                </div>
              )}
              {facts.kind !== undefined && (
                <div {...stylex.props(styles.fact)}>
                  <dt {...stylex.props(styles.factName)}>{m.participant_factKind()}</dt>
                  <dd data-fact="kind" {...stylex.props(styles.factValue)}>
                    {facts.kind}
                  </dd>
                </div>
              )}
              <div {...stylex.props(styles.fact)}>
                <dt {...stylex.props(styles.factName)}>
                  {(participant.status === 'excluded'
                    ? m.participant_factExcluded
                    : m.participant_factIncluded)()}
                </dt>
                <dd data-fact="roster" {...stylex.props(styles.factValue)}>
                  {facts.since}
                </dd>
              </div>
            </dl>
          )}
          <nav aria-label={m.participantResults_views()} {...stylex.props(styles.halves)}>
            {halves.map(({ key, label, count, total }) => (
              <button
                key={key}
                type="button"
                data-testid={`participant-tab-${key}`}
                data-count={count ?? ''}
                aria-current={view === key}
                onClick={() => onView(key)}
                {...stylex.props(styles.half, view === key && styles.halfOn)}
              >
                <span {...stylex.props(styles.halfWord)}>{label()}</span>
                {count !== null && <Count>{String(count)}</Count>}
                {total !== null && (
                  <span data-testid="participant-total" {...stylex.props(styles.halfFigure)}>
                    {total}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </>
      )}
      {roster}
    </div>
  )
}
