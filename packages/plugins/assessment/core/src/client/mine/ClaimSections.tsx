import * as stylex from '@stylexjs/stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useNow } from '../batch/use-now.ts'
import { ClaimList, ClaimRow, OwedRow } from '../claims/ClaimRows.tsx'
import type { Claim, ListedState } from '../claims/model.ts'
import { owedOf } from '../claims/owed.ts'
import { useClaimHand } from '../claims/own/hand.ts'
import type { OwnClaims } from '../claims/own/use-own-claims.ts'
import type { ClaimPart } from './parts.ts'
import * as m from '#messages'

const styles = stylex.create({
  part: { maxWidth: 1040, marginBlockStart: { default: 24, ':first-child': 18 } },
  title: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    margin: 0,
    marginBlockEnd: 4,
    fontSize: { default: 13, [breakpoints.phone]: 14 },
    lineHeight: '20px',
    fontWeight: 600,
  },
  count: { fontWeight: 400, color: tokens.mutedForeground, fontVariantNumeric: 'tabular-nums' },
})

export const STATE_WORD: Readonly<Record<ListedState, () => string>> = {
  todo: m.claims_partTodo,
  draft: m.claims_partDraft,
  review: m.claims_partReview,
  refused: m.claims_partRefused,
  settled: m.claims_partSettled,
}

/** the claims of a list in parts, by what they wait for, the more it needs the reader the further up */
export function ClaimSections({
  own,
  parts,
  here = false,
}: {
  own: OwnClaims
  parts: readonly ClaimPart[]
  /** one question's claims: its name is the page's, and each part says how many there are */
  here?: boolean
}) {
  const now = useNow()
  const hand = useClaimHand()
  const owed = (claim: Claim) => {
    const { dueAt, note, act } = owedOf(claim, own.stages)
    return (
      <OwedRow
        key={claim.id}
        claim={claim}
        now={now}
        dueAt={dueAt}
        note={note}
        act={own.closed ? null : act}
        here={here}
        busy={hand.busy}
        onOpen={hand.open}
        onProceed={hand.proceed}
        onDrop={claim.entry.capabilities.abandon.state === 'available' ? hand.giveUp : null}
      />
    )
  }
  return (
    <ClaimList>
      {parts.map(({ state, claims }) => (
        <section key={state} data-part={state} {...stylex.props(styles.part)}>
          <h3 {...stylex.props(styles.title)}>
            {STATE_WORD[state]()}
            {here && <span {...stylex.props(styles.count)}>{claims.length}</span>}
          </h3>
          {state === 'todo' || state === 'draft'
            ? claims.map(owed)
            : claims.map((claim) => (
                <ClaimRow
                  key={claim.id}
                  claim={claim}
                  now={now}
                  dated={claims.some((one) => one.course?.expectedAt != null)}
                  here={here}
                  onOpen={hand.open}
                />
              ))}
        </section>
      ))}
    </ClaimList>
  )
}
