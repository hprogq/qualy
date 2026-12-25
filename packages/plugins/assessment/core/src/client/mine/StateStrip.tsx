import * as stylex from '@stylexjs/stylex'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@qualy/ui/tooltip'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ClaimRing } from '../claims/ClaimRing.tsx'
import type { Claim, ListedState } from '../claims/model.ts'
import { titleOf } from '../claims/words.ts'
import { partName } from '../claims/state-words.ts'
import { dots } from './dots.ts'
import * as m from '#messages'

// Every claim at once, by the state it is in: a word with how many there are,
// which narrows the list under it, and a ring for each, which opens it.
//
// Past so many claims a ring each would be a page of rings, and each is a dot
// instead: what it is worth then is how much of one colour there is.

const RINGS = 40

const styles = stylex.create({
  strip: {
    display: 'flex',
    flexWrap: { default: 'wrap', [breakpoints.phone]: 'nowrap' },
    columnGap: { default: 26, [breakpoints.phone]: 4 },
    rowGap: 16,
    paddingBlockStart: { default: 8, [breakpoints.phone]: 0 },
    paddingBlockEnd: { default: 20, [breakpoints.phone]: 6 },
    // on a phone the states are gone along with a finger
    marginInline: { default: 0, [breakpoints.phone]: -8 },
    overflowX: { default: 'visible', [breakpoints.phone]: 'auto' },
    scrollbarWidth: 'none',
  },
  state: {
    display: 'flex',
    minWidth: { default: 64, [breakpoints.phone]: 'auto' },
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexDirection: 'column',
    gap: { default: 9, [breakpoints.phone]: 4 },
  },
  key: {
    alignSelf: 'flex-start',
    height: { default: 26, [breakpoints.phone]: 44 },
    marginInlineStart: { default: -8, [breakpoints.phone]: 0 },
    paddingInline: 8,
    borderRadius: 6,
    fontSize: 13,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  chosen: { backgroundColor: tokens.surfaceMuted },
  many: {
    marginInlineStart: 6,
    fontWeight: 600,
    color: tokens.foreground,
    fontVariantNumeric: 'tabular-nums',
  },
  rings: {
    display: { default: 'flex', [breakpoints.phone]: 'none' },
    flexWrap: 'wrap',
    gap: 5,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  dots: { gap: 4 },
  faded: { opacity: 0.28 },
  one: {
    position: 'relative',
    display: 'block',
    padding: 0,
    borderRadius: 10,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  dot: {
    display: 'block',
    boxSizing: 'border-box',
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderStyle: 'solid',
    borderColor: 'transparent',
  },
  fresh: {
    position: 'absolute',
    insetInlineEnd: -2,
    insetBlockStart: -2,
    width: 6,
    height: 6,
    borderRadius: 4,
    backgroundColor: tokens.danger,
    boxShadow: `0 0 0 1.5px ${tokens.surface}`,
  },
})

export function StateStrip({
  counted,
  closed,
  only,
  onOnly,
  onOpen,
}: {
  /** the claims of each state there is any of */
  counted: readonly { readonly state: ListedState; readonly claims: readonly Claim[] }[]
  /** the round is over for this reader: what is still open is not awaited any more */
  closed: boolean
  only: ListedState | null
  onOnly: (state: ListedState | null) => void
  onOpen: (id: string) => void
}) {
  const few = counted.reduce((sum, { claims }) => sum + claims.length, 0) <= RINGS
  return (
    <TooltipProvider>
      <div role="group" aria-label={m.mine_byState()} {...stylex.props(styles.strip)}>
        {counted.map(({ state, claims }) => (
          <div key={state} {...stylex.props(styles.state)}>
            <button
              type="button"
              aria-pressed={only === state}
              data-state={state}
              onClick={() => onOnly(only === state ? null : state)}
              {...stylex.props(styles.key, only === state && styles.chosen)}
            >
              {partName(state, closed)}
              <span {...stylex.props(styles.many)}>{claims.length}</span>
            </button>
            <div
              {...stylex.props(
                styles.rings,
                !few && styles.dots,
                only !== null && only !== state && styles.faded,
              )}
            >
              {claims.map((claim) => {
                const title = titleOf(claim.name, claim.item.title)
                return (
                  <Tooltip key={claim.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={title}
                        onClick={() => onOpen(claim.id)}
                        {...stylex.props(styles.one)}
                      >
                        {few ? (
                          <ClaimRing state={claim.state} course={claim.course} size={18} />
                        ) : (
                          <span aria-hidden {...stylex.props(styles.dot, dots[state])} />
                        )}
                        {claim.fresh && <span aria-hidden {...stylex.props(styles.fresh)} />}
                      </button>
                    </TooltipTrigger>
                    <TooltipContent>{title}</TooltipContent>
                  </Tooltip>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </TooltipProvider>
  )
}
