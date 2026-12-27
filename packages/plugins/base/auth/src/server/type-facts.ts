import { Effect } from 'effect'
import { sql } from 'kysely'
import { withDatabase } from '@qualy/plugin-database/server'
import { LoginDrivers } from '@qualy/auth-contract/login'
import { db } from './db.ts'
import { iconOf } from './login-icons.ts'
import { providerRows } from './providers/rows.ts'
import { makeWaysIn, PERSON_STATES, type PersonState, stateOf, type WayIn } from './ways-in.ts'

// What the page of the kinds of people is made of beyond their rules: how
// many of each stand at which kind of unit, how their accounts stand, and how
// many of them each way in could tell apart. Read together, because each
// figure is shown beside the rule it speaks to.

const peopleByKind = (tenantId: string, ways: readonly WayIn[]) =>
  db.query((k) =>
    k
      .selectFrom((eb) =>
        eb
          .selectFrom('User as u')
          .innerJoin('OrgNode as n', (join) =>
            join.onRef('n.tenantId', '=', 'u.tenantId').onRef('n.id', '=', 'u.primaryOrgNodeId'),
          )
          .where('u.tenantId', '=', tenantId)
          .where('u.deletedAt', 'is', null)
          .select((one) => [
            'u.userTypeId as kind',
            'n.orgTypeId as place',
            'u.email as mail',
            'u.businessNo as number',
            stateOf(
              {
                id: one.ref('u.id'),
                tenantId: one.ref('u.tenantId'),
                userTypeId: one.ref('u.userTypeId'),
                email: one.ref('u.email'),
                businessNo: one.ref('u.businessNo'),
                enabled: one.ref('u.enabled'),
              },
              ways,
            ).as('state'),
          ])
          .as('person'),
      )
      .select((eb) => [
        eb.ref('person.kind').$castTo<string>().as('kind'),
        'person.place',
        'person.state',
        sql<number>`count(*)::int`.as('people'),
        sql<number>`count(${eb.ref('person.mail')})::int`.as('mails'),
        sql<number>`count(${eb.ref('person.number')})::int`.as('numbers'),
      ])
      .groupBy(['person.kind', 'person.place', 'person.state'])
      .execute(),
  )

/** how many people of each kind have an account of theirs bound to each door */
const boundByKind = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('UserAuthBinding as b')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 'b.tenantId').onRef('u.id', '=', 'b.userId'),
      )
      .where('b.tenantId', '=', tenantId)
      .where('b.revokedAt', 'is', null)
      .where('u.deletedAt', 'is', null)
      .select((eb) => [
        'b.authProviderId as door',
        eb.ref('u.userTypeId').$castTo<string>().as('kind'),
        sql<number>`count(distinct ${eb.ref('u.id')})::int`.as('people'),
      ])
      .groupBy(['b.authProviderId', 'u.userTypeId'])
      .execute(),
  )

/** how many people of each kind are signed in through each door now */
const insideByKind = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Session as s')
      .innerJoin('User as u', (join) =>
        join.onRef('u.tenantId', '=', 's.tenantId').onRef('u.id', '=', 's.userId'),
      )
      .where('s.tenantId', '=', tenantId)
      .where('s.expiresAt', '>', sql<Date>`now()`)
      .select((eb) => [
        's.authProviderId as door',
        eb.ref('u.userTypeId').$castTo<string>().as('kind'),
        sql<number>`count(distinct ${eb.ref('u.id')})::int`.as('people'),
      ])
      .groupBy(['s.authProviderId', 'u.userTypeId'])
      .execute(),
  )

const makeNone = () =>
  Object.fromEntries(PERSON_STATES.map((state) => [state, 0])) as Record<PersonState, number>

export const makeTypeFacts = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const drivers = yield* LoginDrivers
  const waysIn = yield* makeWaysIn

  return Effect.fn('Iam.typeFacts')(function* (tenantId: string) {
    return yield* withDb(
      Effect.gen(function* () {
        const ways = yield* waysIn(tenantId)
        const doors = new Map((yield* providerRows(tenantId)).map((row) => [row.id, row]))
        const bound = yield* boundByKind(tenantId)
        const inside = yield* insideByKind(tenantId)

        const kinds = new Map<
          string,
          {
            readonly standing: Map<string, number>
            readonly states: Record<PersonState, number>
            withEmail: number
            withNumber: number
          }
        >()
        for (const row of yield* peopleByKind(tenantId, ways)) {
          let kind = kinds.get(row.kind)
          if (kind === undefined) {
            kind = { standing: new Map(), states: makeNone(), withEmail: 0, withNumber: 0 }
            kinds.set(row.kind, kind)
          }
          kind.standing.set(row.place, (kind.standing.get(row.place) ?? 0) + row.people)
          kind.states[row.state] += row.people
          kind.withEmail += row.mails
          kind.withNumber += row.numbers
        }

        const doorFacts = []
        for (const way of ways) {
          const door = doors.get(way.id)!
          const driver = (yield* drivers.forType(door.type))?.driver
          const by = (rows: typeof bound) =>
            new Map(rows.filter((row) => row.door === way.id).map((row) => [row.kind, row.people]))
          const [bindings, sessions] = [by(bound), by(inside)]
          doorFacts.push({
            id: way.id,
            code: door.code,
            name: door.name,
            icon: iconOf(door.icon, driver?.icon),
            by: way.by,
            everybody: way.takes === null,
            userTypeIds: way.takes ?? [],
            people: [...new Set([...bindings.keys(), ...sessions.keys()])].map((userTypeId) => ({
              userTypeId,
              bound: bindings.get(userTypeId) ?? 0,
              signedIn: sessions.get(userTypeId) ?? 0,
            })),
          })
        }
        return {
          ways: doorFacts,
          factsOf: (userTypeId: string) => {
            const kind = kinds.get(userTypeId)
            return {
              standing: [...(kind?.standing ?? [])].map(([orgTypeId, people]) => ({
                orgTypeId,
                people,
              })),
              states: kind?.states ?? makeNone(),
              withEmail: kind?.withEmail ?? 0,
              withNumber: kind?.withNumber ?? 0,
            }
          },
        }
      }),
    ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
  })
})
