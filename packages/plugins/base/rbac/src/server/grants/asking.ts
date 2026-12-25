import { Effect } from 'effect'
import type { Orm, QueryFailed } from '@qualy/plugin-database/server'
import type { GrantTarget, Principal } from '@qualy/rbac-contract'
import { assertNoSelfEscalation } from '../escalation.ts'
import type { GrantAuthority } from './authority.ts'
import type { GrantsDeps } from './deps.ts'
import type { GrantOptions } from './options.ts'
import { placesForGrants, type UnrevokedGrant, usersForGrants } from './rows.ts'
import { targetOf } from './writes.ts'

// The questions about many grants at once, each asked once for as many as it
// has the same answer for.
//
// Whether somebody may give a role at a place turns on which of their own
// grants stand over it, and whether the role fits its holder turns on the
// kind of person and the kind of place. So a list of two thousand is a
// handful of questions - and they are the questions a single grant is asked,
// through the same functions: a list is no other road to authority.

/** a grant somebody would make */
export interface AskedGrant {
  readonly userId: string
  readonly roleId: string
  readonly target: GrantTarget
}

/** what a question can be answered with, apart from yes */
type FailureOf<Question extends (...asked: never[]) => Effect.Effect<unknown, unknown, unknown>> =
  Exclude<Effect.Error<ReturnType<Question>>, QueryFailed>
export type GrantFailure =
  | FailureOf<GrantAuthority['mayConfer']>
  | FailureOf<GrantAuthority['eligible']>
  | FailureOf<GrantOptions['carriedBy']>
  | FailureOf<typeof assertNoSelfEscalation>
export type TakingBackFailure = FailureOf<GrantAuthority['mayTakeBackConfined']>

/** asks what has not been asked under this name yet, and keeps what was said against it */
const once = <Failure>() => {
  const said = new Map<string, Failure | null>()
  return <E extends { readonly _tag: string }>(
    name: string,
    question: Effect.Effect<unknown, E | QueryFailed, Orm>,
  ): Effect.Effect<Failure | null, QueryFailed, Orm> => {
    const known = said.get(name)
    if (known !== undefined) return Effect.succeed(known)
    return question.pipe(
      Effect.as(null as Failure | null),
      Effect.catchIf(
        (error): error is E => error._tag !== 'QueryFailed',
        (error) => Effect.succeed(error as unknown as Failure),
      ),
      Effect.tap((answer) => Effect.sync(() => said.set(name, answer))),
    )
  }
}

export const makeGrantQuestions = (
  { authorityFor }: GrantsDeps,
  { mayConfer, eligible, mayTakeBackConfined }: GrantAuthority,
  { carriedBy }: GrantOptions,
) => {
  /** what the answers turn on about each place: its kind, and what of the actor's stands over it */
  const placesOf = Effect.fn('Rbac.grants.placesOf')(function* (
    tenantId: string,
    actor: Principal,
    targets: readonly GrantTarget[],
  ) {
    const ids = new Set(
      targets.flatMap((target) => (target.kind === 'org-node' ? [target.orgNodeId] : [])),
    )
    const found = yield* placesForGrants(tenantId, actor.userId, [...ids])
    const places = new Map(found.map((place) => [place.id, place]))
    return (target: GrantTarget) => {
      if (target.kind === 'tenant') return { where: 'tenant', kind: 'tenant' }
      const place = places.get(target.orgNodeId)
      // one that is not there is asked about as itself
      return place === undefined
        ? { where: target.orgNodeId, kind: target.orgNodeId }
        : { where: `${target.coverage} ${place.standing}`, kind: place.orgTypeId }
    }
  })

  /** for each of these grants what speaks against making it, in the order they came */
  const against = Effect.fn('Rbac.grants.against')(function* (
    tenantId: string,
    asked: readonly AskedGrant[],
    actor: Principal,
  ) {
    const placeOf = yield* placesOf(
      tenantId,
      actor,
      asked.map(({ target }) => target),
    )
    const people = new Map(
      (yield* usersForGrants(tenantId, [...new Set(asked.map(({ userId }) => userId))])).map(
        (person) => [person.id, `${person.enabled} ${person.userTypeId}`],
      ),
    )
    const ask = once<GrantFailure>()
    return yield* Effect.forEach(asked, ({ userId, roleId, target }) =>
      Effect.gen(function* () {
        const { where, kind } = placeOf(target)
        const giving = yield* ask(
          `give ${roleId} ${where}`,
          mayConfer(actor, tenantId, roleId, target),
        )
        if (giving !== null) return giving
        const holding = yield* ask(
          `hold ${roleId} ${people.get(userId) ?? userId} ${kind}`,
          eligible(tenantId, { userId, roleId, target }),
        )
        // Taking a role oneself is allowed exactly while it adds nothing:
        // identity may change, authority may not (re-ruled 2026-08-20).
        // Third-party grants compare nothing - the appointment edge is the
        // whole of that answer.
        if (holding !== null || userId !== actor.userId) return holding
        return yield* ask(
          `take ${roleId} ${where}`,
          Effect.flatMap(carriedBy(actor, tenantId, roleId, target), (carried) =>
            assertNoSelfEscalation(authorityFor(actor), carried, target),
          ),
        )
      }),
    )
  })

  /** and for each of these, confined to one object, what speaks against taking it back */
  const againstTakingBack = Effect.fn('Rbac.grants.againstTakingBack')(function* (
    input: Parameters<GrantAuthority['mayTakeBackConfined']>[0],
    grants: readonly UnrevokedGrant[],
  ) {
    const placeOf = yield* placesOf(input.tenantId, input.actor, grants.map(targetOf))
    const ask = once<TakingBackFailure>()
    return yield* Effect.forEach(grants, (grant) =>
      ask(
        JSON.stringify([
          // the answer turns on the grant's shape, not on who holds it,
          // beyond whether that is the actor
          grant.userId === input.actor.userId,
          grant.roleId,
          placeOf(targetOf(grant)).where,
          grant.resourceNamespace,
          grant.resourceType,
          grant.resourceId,
          grant.lapsed,
        ]),
        mayTakeBackConfined(input, grant),
      ),
    )
  })

  return { against, againstTakingBack, placesOf }
}

export type GrantQuestions = ReturnType<typeof makeGrantQuestions>
