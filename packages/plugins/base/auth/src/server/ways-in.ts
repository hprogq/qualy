import { Effect } from 'effect'
import { type Expression, sql } from 'kysely'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { providerRows } from './providers/rows.ts'
import { makeReadiness } from './readiness.ts'

// Who can come in at all, answered in one place.
//
// A door in service says which kinds of people it takes, and its driver what
// it finds them by: their mailbox, their number, or an account they bound to
// themselves. Somebody no door takes, or whom none of those that would take
// them could find, cannot sign in however often they try - which is what a
// list of people, the kinds of people and the page of the doors each have to
// be able to say, and all say from here.

export interface WayIn {
  readonly id: string
  readonly name: string
  /** the kinds of people it takes; null where it takes everybody */
  readonly takes: readonly string[] | null
  readonly by: 'email' | 'businessNo' | 'binding'
}

/** what a driver finds people by, as one word */
export const finds = (
  resolution:
    | { readonly mode: 'user-field'; readonly field: 'email' | 'businessNo' }
    | { readonly mode: 'binding-subject' }
    | undefined,
): WayIn['by'] | null =>
  resolution === undefined ? null : resolution.mode === 'user-field' ? resolution.field : 'binding'

/** the doors that let anybody in now; read on whatever transaction its caller is in */
export const makeWaysIn = Effect.gen(function* () {
  const drivers = yield* LoginDrivers
  const readiness = yield* makeReadiness
  return Effect.fn('Auth.waysIn')(function* (tenantId: string) {
    const ways: WayIn[] = []
    for (const row of yield* providerRows(tenantId)) {
      if (!row.enabled || !(yield* readiness(row)).ready) continue
      const by = finds((yield* drivers.forType(row.type))?.driver.resolution)
      if (by === null) continue
      ways.push({
        id: row.id,
        name: row.name,
        takes: row.audienceMode === 'unrestricted' ? null : row.userTypeIds,
        by,
      })
    }
    return ways as readonly WayIn[]
  })
})

/** the columns of a person the question is asked of */
export interface PersonRefs {
  readonly id: Expression<string>
  readonly tenantId: Expression<string>
  readonly userTypeId: Expression<string | null>
  readonly email: Expression<string | null>
  readonly businessNo: Expression<string | null>
  readonly enabled: Expression<boolean>
}

/** whether any of these doors would let the person in */
export const getsIn = (person: PersonRefs, ways: readonly WayIn[]) => {
  const taken = ({ takes }: WayIn) =>
    takes === null
      ? sql<boolean>`true`
      : sql<boolean>`${person.userTypeId} = any(${[...takes]}::uuid[])`
  const each = ways.map((way) =>
    way.by === 'binding'
      ? sql<boolean>`(${taken(way)} and exists (
          select 1 from user_auth_bindings as bound
           where bound.tenant_id = ${person.tenantId} and bound.user_id = ${person.id}
             and bound.auth_provider_id = ${way.id}::uuid and bound.revoked_at is null))`
      : sql<boolean>`(${taken(way)} and ${way.by === 'email' ? person.email : person.businessNo} is not null)`,
  )
  return each.length === 0 ? sql<boolean>`false` : sql<boolean>`(${sql.join(each, sql` or `)})`
}

export const PERSON_STATES = ['active', 'never', 'shut', 'disabled'] as const
/**
 * How somebody's account stands: in use, never used yet, with no door that
 * would let them in, or taken out of service. The first that holds, from the
 * end: a disabled account is not also one that never signed in.
 */
export type PersonState = (typeof PERSON_STATES)[number]

export const stateOf = (
  person: PersonRefs,
  ways: readonly WayIn[],
  /** whether they ever came in, where that was read beside them */
  came: Expression<boolean> = sql<boolean>`exists (
    select 1 from sign_in_events as came
     where came.tenant_id = ${person.tenantId} and came.user_id = ${person.id}
       and came.outcome = 'success')`,
) => sql<PersonState>`case
  when not ${person.enabled} then 'disabled'
  when not ${getsIn(person, ways)} then 'shut'
  when not ${came} then 'never'
  else 'active' end`
