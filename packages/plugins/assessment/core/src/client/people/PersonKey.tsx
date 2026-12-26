import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { usePageAvailable } from '@qualy/web-runtime'
import { holdsStanding } from '../batch/capabilities.ts'
import { useBatchHere } from '../batch/here.ts'
import { WayKey, WayLink, Ways } from './Ways.tsx'
import * as m from '#messages'

// The name of somebody, in a drawer or a list of what was done.
//
// A press says who that is and where else they can be looked up; it never
// changes the page by itself, since a name is pressed as often to see who it
// is as to see what else is theirs. Where the reader may go nowhere from it
// and there is nothing more to say, it is a word like any other.

const styles = stylex.create({
  key: {
    display: 'inline',
    padding: 0,
    font: 'inherit',
    color: 'inherit',
    textAlign: 'start',
    borderRadius: 4,
    outline: 'none',
    textDecorationLine: 'underline',
    textDecorationColor: {
      default: `color-mix(in oklab, ${tokens.foreground} 26%, transparent)`,
      ':hover': tokens.foreground,
    },
    textUnderlineOffset: 4,
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

export interface Somebody {
  readonly name: string
  readonly number?: string | null | undefined
  readonly unit?: string | null | undefined
  /** as the round has them, where they are one of its people */
  readonly participantId?: string | undefined
  /** as the organization has them */
  readonly userId?: string | null | undefined
}

/** something the page itself can show of them */
export interface OwnWay {
  readonly name: string
  readonly go: () => void
}

/**
 * Somebody's name, and who they are a press away.
 *
 * `role` is what they are to what the name stands beside: whose claim it is,
 * or who decided it.
 */
export function PersonKey({
  who,
  role,
  as = [],
  reviews = false,
  own = [],
  children,
}: {
  who: Somebody
  role: string
  /** what they do it as: a role, and where they hold it */
  as?: readonly string[]
  /** they judge claims, and what they judged can be looked up */
  reviews?: boolean
  own?: readonly OwnWay[]
  /** the name as it is written here, where that says more than the name */
  children?: ReactNode
}) {
  const batch = useBatchHere()
  const number = useTerm(authTerms.businessNumber)
  const [open, setOpen] = useState(false)
  const users = usePageAvailable('auth/user-detail')
  const shut = () => setOpen(false)
  const { participantId, userId } = who
  const can = batch?.capabilities
  const ways: ReactNode[] = []
  if (batch !== null && can !== undefined) {
    const params = { batchId: batch.id }
    if (participantId !== undefined && holdsStanding(can, 'results'))
      ways.push(
        <WayLink
          key="participant"
          page="assessment/batch-results"
          params={params}
          search={{ participant: participantId }}
          onGone={shut}
        >
          {m.person_participant()}
        </WayLink>,
      )
    if (participantId !== undefined && holdsStanding(can, 'claims'))
      ways.push(
        <WayLink
          key="claims"
          page="assessment/batch-claims"
          params={params}
          search={{ who: participantId }}
          onGone={shut}
        >
          {m.person_claims()}
        </WayLink>,
      )
    if (reviews && userId != null && holdsStanding(can, 'claims'))
      ways.push(
        <WayLink
          key="reviews"
          page="assessment/batch-claims"
          params={params}
          search={{ view: 'acts', f: JSON.stringify({ by: [userId] }) }}
          onGone={shut}
        >
          {m.records_acts()}
        </WayLink>,
      )
    if (participantId === undefined && userId != null && can.manage)
      ways.push(
        <WayLink
          key="access"
          page="assessment/batch-access"
          params={params}
          search={{ person: userId }}
          onGone={shut}
        >
          {m.claims_reviewerAccess()}
        </WayLink>,
      )
  }
  if (userId != null && users)
    ways.push(
      <WayLink key="user" page="auth/user-detail" params={{ userId }} onGone={shut}>
        {m.claims_reviewerUser()}
      </WayLink>,
    )
  const known = who.number != null || who.unit != null || as.length > 0
  if (ways.length === 0 && own.length === 0 && !known) return children ?? who.name
  return (
    <Ways
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button
          type="button"
          data-testid="person-key"
          aria-label={m.claims_reviewerOpen({ name: who.name })}
          {...stylex.props(styles.key)}
        >
          {children ?? who.name}
        </button>
      }
      role={role}
      name={who.name}
      facts={[
        ...(who.number == null ? [] : [{ name: number, says: who.number }]),
        ...(who.unit == null ? [] : [{ name: m.person_unit(), says: who.unit }]),
        ...(as.length === 0
          ? []
          : [
              {
                name: m.claims_reviewerAs(),
                says: as.map((word) => <span key={word}>{word}</span>),
              },
            ]),
      ]}
    >
      {ways.length + own.length === 0 ? undefined : (
        <>
          {own.map(({ name, go }) => (
            <WayKey
              key={name}
              onPick={() => {
                shut()
                go()
              }}
            >
              {name}
            </WayKey>
          ))}
          {ways}
        </>
      )}
    </Ways>
  )
}
