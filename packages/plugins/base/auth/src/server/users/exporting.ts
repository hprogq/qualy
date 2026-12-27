import { Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest } from '@qualy/api-kit/schema'
import { isZone } from '@qualy/date-format/days'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import { type AuthorizationScope, type Principal, scopeCoverage } from '@qualy/rbac-contract'
import { makeWorkbook } from '@qualy/spreadsheet'
import {
  column,
  EXPORTED_MOST,
  type ExportColumn,
  filesAtOnce,
  momentsIn,
  writeSheet,
} from '@qualy/spreadsheet/sheets'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { UsersExported } from '../../actions.ts'
import type { EXPORTED } from '../../api/people.ts'
import { actorOf } from '../audit-actor.ts'
import { db } from '../db.ts'
import type { UsersDeps } from './deps.ts'
import { cameAt, type PeopleSought, READING, type SoughtPeople } from './table.ts'
import type * as M from '#messages'

// People as a file: whom the table lists, in the order it lists them, with as
// much of them as is asked for. Taking it out is an act of its own.

const m = messageRefs<typeof M>(import.meta.url)

type ExportedOfPerson = (typeof EXPORTED)[number]

const STATES = {
  active: text(m.state_active),
  never: text(m.state_never),
  shut: text(m.state_shut),
  disabled: text(m.state_disabled),
} as const

/**
 * The units people stand at and the ones above them, as far up as the reader
 * reaches, and the kinds of unit those are from the top down.
 */
const standingUnits = Effect.fnUntraced(function* (
  tenantId: string,
  read: AuthorizationScope,
  places: readonly string[],
  /** only of people at this unit and below it */
  unitId: string | undefined,
) {
  const units = yield* db.query((k) =>
    k
      .selectFrom('OrgNode as a')
      .innerJoin('OrgType as t', (join) =>
        join.onRef('t.tenantId', '=', 'a.tenantId').onRef('t.id', '=', 'a.orgTypeId'),
      )
      .select(['a.id', 'a.name', 'a.parentId', 'a.depth', 't.id as typeId', 't.name as typeName'])
      .where('a.tenantId', '=', tenantId)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom(sql<{ way: string }>`unnest(${[...places]}::ltree[])`.as<'p'>(sql`p(way)`))
            .select(sql`1`.as('one'))
            .where(sql<boolean>`a.path @> p.way`)
            .$if(unitId !== undefined, (q) =>
              q.where(
                sql<boolean>`p.way <@ (select u.path from org_nodes u
                  where u.tenant_id = ${tenantId} and u.id = ${unitId}::uuid)`,
              ),
            ),
        ),
      )
      .where((eb) =>
        scopeCoverage(read, {
          id: eb.ref('a.id'),
          tenantId: eb.ref('a.tenantId'),
          path: eb.ref('a.path'),
        }),
      )
      .orderBy('a.depth')
      .orderBy('t.sortOrder')
      .execute(),
  )
  const byId = new Map(units.map((unit) => [unit.id, unit]))
  const levels = new Map(units.map(({ typeId, typeName }) => [typeId, typeName]))
  /** what a unit stands under of one kind, itself among them */
  const named = (unitId: string, typeId: string) => {
    const names: string[] = []
    for (let at = byId.get(unitId); at !== undefined; at = byId.get(at.parentId ?? '')) {
      if (at.typeId === typeId) names.unshift(at.name)
    }
    return names.length === 0 ? null : names.join(' / ')
  }
  return { levels: [...levels], named }
})

export const makePeopleExport = (
  { withDb, audit }: UsersDeps,
  seek: PeopleSought,
  /** what the tenant calls the number people are known by */
  numberWord: (tenantId: string, locale: SupportedLocale) => Effect.Effect<string>,
) => ({
  /** the people asked for as a workbook; null where the caller may read nobody */
  exportPeople: Effect.fn('Iam.users.export')(function* (
    principal: Principal,
    asked: SoughtPeople & { readonly says: readonly ExportedOfPerson[]; readonly zone: string },
    locale: SupportedLocale,
  ) {
    const { tenantId } = principal
    if (!isZone(asked.zone)) {
      return yield* new BadRequest({ message: `not a time zone: ${asked.zone}` })
    }
    const found = yield* seek(principal, asked)
    if (found === null) return null
    const { scope, rolesOf } = found
    const say = (said: Text) => render(said, { locale })
    const moment = momentsIn(asked.zone)
    const told = new Set(asked.says)
    const number = yield* numberWord(tenantId, locale)
    return yield* filesAtOnce
      .withPermit(
        Effect.gen(function* () {
          const book = makeWorkbook()
          const rows = yield* withDb(
            transaction(
              Effect.gen(function* () {
                const { page: read, people } = yield* found.opened
                const page = yield* read({ page: 1, limit: EXPORTED_MOST, focus: null })
                type Person = Effect.Success<ReturnType<typeof people>>[number]
                const units = told.has('unit')
                  ? yield* standingUnits(
                      tenantId,
                      scope.read,
                      page.places.map(({ place }) => place),
                      asked.unitId,
                    )
                  : null
                const when = (
                  key: ExportedOfPerson,
                  ...columns: readonly ExportColumn<Person>[]
                ): readonly ExportColumn<Person>[] => (told.has(key) ? columns : [])
                const columns: readonly ExportColumn<Person>[] = [
                  column(say(text(m.field_personName)), 'text', 12, (row) => row.displayName),
                  column(number, 'text', 16, (row) => row.businessNo),
                  ...when(
                    'email',
                    column(say(text(m.users_email)), 'text', 28, (row) => row.email),
                  ),
                  ...when(
                    'type',
                    column(say(text(m.field_userType)), 'text', 12, (row) => row.typeName),
                  ),
                  ...(units === null
                    ? []
                    : [
                        ...units.levels.map(([typeId, name]) =>
                          column<Person>(name, 'text', 18, (row) =>
                            units.named(row.unitId, typeId),
                          ),
                        ),
                        column<Person>(say(text(m.people_unit)), 'text', 22, (row) => row.unitName),
                      ]),
                  ...when(
                    'roles',
                    column(say(text(m.users_roles)), 'text', 18, (row) =>
                      rolesOf(row.id)
                        .map(({ name }) => name)
                        .join('、'),
                    ),
                  ),
                  ...when(
                    'last',
                    column(say(text(m.users_lastSignIn)), 'moment', 17, (row) => {
                      const at = cameAt(row.lastSignInAt)
                      return moment(at === null ? null : Date.parse(at))
                    }),
                  ),
                  ...when(
                    'state',
                    column(say(text(m.users_columnStatus)), 'text', 10, (row) =>
                      say(STATES[row.state]),
                    ),
                  ),
                ]
                yield* writeSheet(
                  book,
                  say(text(m.users_title)),
                  columns,
                  page.rows.map(({ id }) => id),
                  people,
                )
                return page.rows.length
              }),
              READING,
            ),
          )
          const bytes = yield* Effect.promise(() => book.finish())
          yield* withDb(
            transaction(
              Effect.gen(function* () {
                yield* audit.record(UsersExported, {
                  tenantId,
                  actor: yield* actorOf(tenantId, principal),
                  details: { rows },
                })
              }),
            ),
          )
          return bytes
        }),
      )
      .pipe(Effect.catchTag('QueryFailed', Effect.die))
  }),
})
