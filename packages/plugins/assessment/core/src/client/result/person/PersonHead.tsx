import * as stylex from '@stylexjs/stylex'
import { ChevronDownIcon } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@qualy/ui/button'
import { Count } from '@qualy/ui/count'
import { Skeleton } from '@qualy/ui/skeleton'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import type { PersonShown } from './model.ts'
import { BackKey, RosterChips } from './parts.tsx'
import { personStyles } from './styles.ts'

const styles = stylex.create({
  // ---- over the work, where there is no column to lend ----
  head: {
    display: 'flex',
    flexShrink: 0,
    flexDirection: 'column',
    gap: 10,
    paddingInline: { default: 24, [breakpoints.phone]: 16 },
    paddingTop: { default: 12, [breakpoints.phone]: 8 },
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.border,
    backgroundColor: tokens.background,
  },
  headTop: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginInline: -6,
  },
  headWho: {
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 10,
    rowGap: 6,
  },
  headName: { minWidth: 0 },
  headEnd: { display: 'flex', marginInlineStart: 'auto', alignItems: 'center', gap: 4 },
  // Across, the facts share a line and a rule stands between them; on a
  // phone each takes a line of its own. Every fact carries its rule in
  // front of it, and the line starts one rule and gap to the left of where
  // it is seen, so the rule in front of whichever fact starts a line - the
  // first, or one that wrapped - is cut away rather than standing alone.
  lineClip: {
    minWidth: 0,
    overflow: 'hidden',
    // room for a fact's focus ring inside the cut
    padding: 2,
    margin: -2,
  },
  line: {
    display: 'flex',
    minWidth: 0,
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
    flexWrap: 'wrap',
    alignItems: { default: 'center', [breakpoints.phone]: 'flex-start' },
    columnGap: 10,
    rowGap: 4,
    marginInlineStart: { default: -11, [breakpoints.phone]: 0 },
    fontSize: 13,
    color: tokens.surfaceMutedForeground,
  },
  lineFact: {
    display: 'inline-flex',
    minWidth: 0,
    maxWidth: '100%',
    alignItems: 'center',
    gap: 10,
  },
  lineRule: {
    display: { default: 'block', [breakpoints.phone]: 'none' },
    width: 1,
    height: 11,
    flexShrink: 0,
    backgroundColor: tokens.border,
  },
  // as wide as what it says, up to the whole line; a path cut to fit then
  // starts a line of its own, and whatever it leaves over ends that line
  lineUnit: { minWidth: 0, maxWidth: '100%' },
  fold: { width: 16, height: 16, transitionProperty: 'transform', transitionDuration: '150ms' },
  // what folds behind the name on a phone, and the key that unfolds it
  foldable: { display: { default: 'inline-flex', [breakpoints.phone]: 'none' } },
  unfolded: { display: 'inline-flex' },
  foldKey: { display: { default: 'none', [breakpoints.phone]: 'inline-flex' } },
  foldOpen: { transform: 'rotate(180deg)' },
  tabs: { display: 'flex', alignItems: 'center', gap: 4, marginBottom: -1 },
  tab: {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    borderWidth: 0,
    backgroundColor: 'transparent',
    paddingInline: 12,
    paddingBlock: 10,
    fontFamily: 'inherit',
    fontSize: 14,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    cursor: 'pointer',
  },
  tabOn: { color: tokens.foreground, fontWeight: 600 },
  tabInk: {
    position: 'absolute',
    insetInline: 8,
    bottom: 0,
    height: 2,
    borderRadius: 999,
    backgroundColor: tokens.foreground,
  },
  // with nobody to name, the head keeps only its ways out
  headAbsent: { paddingBottom: 8 },
})

/**
 * The same things in a head over the work, where there is no column.
 *
 * On a phone the facts and the way to take somebody off fold behind the
 * name, so the work starts high on a short screen; a press on the fold brings
 * them out. Which width is a phone is the stylesheet's to say, so the fold is
 * right in html a server drew.
 */
export function PersonHead({
  facts,
  absent,
  standingKey,
  neighbors,
  halves,
  view,
  onView,
  onBack,
  participantId,
}: PersonShown & { readonly participantId: string }) {
  // The head stays as the reader steps from one person to the next, and the
  // facts unfolded for one are folded again for whoever comes after.
  const [unfoldedFor, setUnfoldedFor] = useState<string | null>(null)
  if (unfoldedFor !== null && unfoldedFor !== participantId) setUnfoldedFor(null)
  const unfolded = unfoldedFor === participantId
  const foldable = [styles.foldable, unfolded && styles.unfolded]
  const { participant } = facts
  return (
    <header
      data-testid="participant-head"
      data-absent={absent}
      {...stylex.props(styles.head, absent !== undefined && styles.headAbsent)}
    >
      <div {...stylex.props(styles.headTop)}>
        <BackKey onBack={onBack} />
        {neighbors?.('head')}
      </div>
      {absent === undefined && (
        <>
          <div {...stylex.props(styles.headWho)}>
            {participant === undefined ? (
              <Skeleton className={stylex.props(personStyles.nameBone).className} />
            ) : (
              <>
                <h1 {...stylex.props(personStyles.name, styles.headName)}>
                  {participant.displayName}
                </h1>
                <RosterChips participant={participant} />
              </>
            )}
            <span {...stylex.props(styles.headEnd)}>
              {standingKey !== null && <span {...stylex.props(foldable)}>{standingKey}</span>}
              <span {...stylex.props(styles.foldKey)}>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label={m.participant_details()}
                  aria-expanded={unfolded}
                  data-testid="participant-fold"
                  onClick={() => setUnfoldedFor(unfolded ? null : participantId)}
                >
                  <ChevronDownIcon
                    aria-hidden
                    {...stylex.props(styles.fold, unfolded && styles.foldOpen)}
                  />
                </Button>
              </span>
            </span>
          </div>
          {participant === undefined ? (
            <Skeleton className={stylex.props(personStyles.numberBone).className} />
          ) : (
            <div {...stylex.props(styles.lineClip)}>
              <div {...stylex.props(styles.line)}>
                <span data-fact="number" {...stylex.props(styles.lineFact, personStyles.numeric)}>
                  <span aria-hidden {...stylex.props(styles.lineRule)} />
                  {facts.number}
                </span>
                {facts.unit !== null && (
                  <span
                    data-fact="unit"
                    data-path={facts.path}
                    data-unknown={facts.unknown}
                    {...stylex.props(styles.lineFact)}
                  >
                    <span aria-hidden {...stylex.props(styles.lineRule)} />
                    <span {...stylex.props(styles.lineUnit)}>{facts.unit}</span>
                  </span>
                )}
                {facts.kind !== undefined && (
                  <span data-fact="kind" {...stylex.props(styles.lineFact, foldable)}>
                    <span aria-hidden {...stylex.props(styles.lineRule)} />
                    {facts.kind}
                  </span>
                )}
                <span data-fact="roster" {...stylex.props(styles.lineFact, foldable)}>
                  <span aria-hidden {...stylex.props(styles.lineRule)} />
                  {(participant.status === 'excluded'
                    ? m.participant_excludedOn
                    : m.participant_includedOn)({ date: facts.since })}
                </span>
              </div>
            </div>
          )}
          <nav aria-label={m.participantResults_views()} {...stylex.props(styles.tabs)}>
            {halves.map(({ key, label, count }) => (
              <button
                key={key}
                type="button"
                data-testid={`participant-tab-${key}`}
                data-count={count ?? ''}
                aria-current={view === key}
                onClick={() => onView(key)}
                {...stylex.props(styles.tab, view === key && styles.tabOn)}
              >
                {label()}
                {count !== null && <Count>{String(count)}</Count>}
                {view === key && <span aria-hidden {...stylex.props(styles.tabInk)} />}
              </button>
            ))}
          </nav>
        </>
      )}
    </header>
  )
}
