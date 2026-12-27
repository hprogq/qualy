import { Clock, Effect } from 'effect'
import { sql } from 'kysely'
import { BadRequest, likeContains, pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import type { RegisteredAuditAction } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import { narrowingsOf, orderOf } from '@qualy/table'
import {
  ACT_COLUMNS,
  actsByCode,
  actsByDay,
  actsOf,
  type ActScope,
  LATEST_FIRST,
  readActs,
} from './acts-db.ts'
import { type ActionWords, wordsOf } from './actions.ts'
import { type Db, read } from './db.ts'
import { periodOf } from './period.ts'
import { namesOf, readSignIns, SIGN_IN_COLUMNS, signInsByDay, signInsOf } from './sign-ins-db.ts'

// What is asked of the trail, worked out: the days, the columns narrowed, a
// page of acts with what each of them was.

/** as many rows as a page of a table holds */
const ROWS = 50
const READING = { isolation: 'repeatable read', readOnly: true } as const

export interface AskedRows {
  readonly zone: string
  readonly from?: string | undefined
  readonly to?: string | undefined
  readonly search?: string | undefined
  readonly filter?: string | undefined
  readonly sort?: string | undefined
  readonly focus?: string | undefined
  readonly page?: string | undefined
  readonly limit?: string | undefined
}

export interface AskedActs extends AskedRows {
  readonly area?: string | undefined
  readonly kinds?: string | undefined
  readonly targetKind?: string | undefined
  readonly targetId?: string | undefined
  readonly actorId?: string | undefined
}

const rowsAsked = Effect.fnUntraced(function* (asked: AskedRows, columns: ReadonlySet<string>) {
  const narrowings = narrowingsOf(asked.filter, columns)
  if (narrowings === null) return yield* new BadRequest({ message: 'not a filter' })
  return {
    narrowings,
    order: orderOf(asked.sort, columns, LATEST_FIRST),
    page: pageNumber(asked.page),
    limit: pageSize(asked.limit, ROWS),
    focus: asked.focus ?? null,
  }
})

/** which acts these are of, whatever the columns narrow them to */
const scopeOf = (
  tenantId: string,
  asked: Omit<AskedActs, 'zone'>,
  words: ActionWords,
  { from, until }: { readonly from: Date; readonly until: Date },
): ActScope => {
  const kinds = (asked.kinds ?? '').split(',').filter((kind) => kind !== '')
  return {
    tenantId,
    from,
    until,
    codes: asked.area === undefined && kinds.length === 0 ? null : words.codesIn(asked.area, kinds),
    search: asked.search ?? '',
    target:
      asked.targetKind === undefined || asked.targetId === undefined
        ? undefined
        : { kind: asked.targetKind, id: asked.targetId },
    actorId: asked.actorId,
  }
}

/** since ever, where something in particular is asked about and no days are named */
const EVER = new Date(0)
const isParticular = ({ kinds, targetId, actorId }: Omit<AskedActs, 'zone'>): boolean =>
  (kinds ?? '') !== '' || targetId !== undefined || actorId !== undefined

type ActRow = Awaited<ReturnType<ReturnType<typeof actsOf>['execute']>>[number]

const actView = (row: ActRow, words: ActionWords) => ({
  id: row.id,
  at: new Date(row.occurredAt).toISOString(),
  actionCode: row.actionCode,
  actionName: words.nameOf(row.actionCode),
  areaId: words.areaOf(row.actionCode),
  actor: {
    kind: row.actorKind as 'user' | 'system' | 'service' | 'anonymous',
    id: row.actorUserId,
    name: row.actorName,
  },
  targets: [...(row.targets ?? [])],
  many: row.many,
  outcome: row.outcome as 'success' | 'denied' | 'failure',
  reasonCode: row.reasonCode,
  clientIp: row.clientIp,
  // what one thing was changed in; of several each has its own
  changes: row.many === 1 ? words.changesOf(row.actionCode, row.details) : [],
})
export type ActView = ReturnType<typeof actView>

/** these acts, in the order they are named in */
const actViews = Effect.fnUntraced(function* (
  tenantId: string,
  ids: readonly string[],
  words: ActionWords,
) {
  if (ids.length === 0) return []
  const found = yield* read((k) => actsOf(k, tenantId, ids).execute())
  const byId = new Map(found.map((row) => [row.id, row]))
  return ids.flatMap((id) => {
    const row = byId.get(id)
    return row === undefined ? [] : [actView(row, words)]
  })
})

export const makeTrail = (
  catalog: readonly RegisteredAuditAction[],
  locale: SupportedLocale,
  zone: string,
) => {
  const words = wordsOf(catalog, locale, zone)

  /** a page of the acts, with what the columns hold */
  const acts = Effect.fn('audit.acts')(function* (tenantId: string, asked: AskedActs) {
    const period = yield* periodOf(asked, yield* Clock.currentTimeMillis)
    const from = (asked.from ?? '') === '' && isParticular(asked) ? EVER : period.from
    const rows = yield* rowsAsked(asked, ACT_COLUMNS)
    return yield* transaction(
      Effect.gen(function* () {
        const page = yield* read((k) =>
          readActs(k, scopeOf(tenantId, asked, words, { from, until: period.until }), rows),
        )
        const items = yield* actViews(
          tenantId,
          page.rows.map(({ id }) => id),
          words,
        )
        const codes = new Set([
          ...items.map(({ actionCode }) => actionCode),
          ...(page.facts.find(({ column }) => column === 'act')?.values ?? []).map(
            ({ key }) => key,
          ),
        ])
        return {
          total: page.total,
          page: page.page,
          pageSize: rows.limit,
          facts: page.facts,
          firstId: page.firstId,
          at: page.at,
          items,
          actions: [...codes].flatMap((code) => {
            const name = words.nameOf(code)
            return name === null ? [] : [{ code, name }]
          }),
        }
      }),
      READING,
    )
  })

  /** one of them whole, with what the same person did around it */
  const act = Effect.fn('audit.act')(function* (tenantId: string, eventId: string) {
    return yield* transaction(
      Effect.gen(function* () {
        const [row] = yield* read((k) => actsOf(k, tenantId, [eventId]).execute())
        if (row === undefined) return null
        const more = yield* read((k) =>
          k
            .selectFrom('AuditEvent')
            .select([
              'targetId',
              'source',
              'requestId',
              'traceId',
              'userAgent',
              'actorUserId',
              'occurredAt',
            ])
            .where('tenantId', '=', tenantId)
            .where('id', '=', eventId)
            .executeTakeFirstOrThrow(),
        )
        const near =
          more.actorUserId === null
            ? []
            : yield* read((k) =>
                k
                  .selectFrom('AuditEvent as e')
                  .select([sql<string>`min(${sql.ref('e.id')}::text)::uuid`.as('id')])
                  .where('e.tenantId', '=', tenantId)
                  .where('e.actorUserId', '=', more.actorUserId)
                  .where(
                    sql<boolean>`${sql.ref('e.occurred_at')} between ${more.occurredAt}::timestamptz - interval '2 days'
                      and ${more.occurredAt}::timestamptz + interval '2 days'`,
                  )
                  .where(
                    sql<boolean>`(${sql.ref('e.request_id')}, ${sql.ref('e.action_code')})
                      is distinct from (${more.requestId}::uuid, ${row.actionCode}::text)`,
                  )
                  .where('e.id', '<>', eventId)
                  .groupBy([
                    sql`coalesce(${sql.ref('e.request_id')}, ${sql.ref('e.id')})`,
                    'e.actionCode',
                    'e.outcome',
                    'e.reasonCode',
                  ])
                  .orderBy(
                    sql`min(abs(extract(epoch from ${sql.ref('e.occurred_at')} - ${more.occurredAt}::timestamptz)))`,
                  )
                  .limit(5)
                  .execute(),
              )
        const beside = yield* actViews(
          tenantId,
          near.map(({ id }) => id),
          words,
        )
        return {
          ...actView(row, words),
          targetKind: row.targetKind,
          targetId: row.many === 1 ? more.targetId : null,
          source: more.source as 'http' | 'job' | 'cli' | 'system',
          requestId: more.requestId,
          traceId: more.traceId,
          userAgent: more.userAgent,
          details: row.details,
          near: beside.toSorted((one, other) => other.at.localeCompare(one.at)),
        }
      }),
      READING,
    )
  })

  /** everything an act was done to, a page at a time */
  const targets = Effect.fn('audit.targets')(function* (
    tenantId: string,
    eventId: string,
    asked: {
      readonly page?: string | undefined
      readonly limit?: string | undefined
      readonly search?: string | undefined
    },
  ) {
    const size = pageSize(asked.limit, ROWS)
    return yield* transaction(
      Effect.gen(function* () {
        const sought = asked.search?.trim() ?? ''
        const matching = (k: Db) =>
          k
            .selectFrom('AuditEvent as p')
            .innerJoin('AuditEvent as e', (join) =>
              join
                .onRef('e.tenantId', '=', 'p.tenantId')
                .onRef('e.actionCode', '=', 'p.actionCode')
                .onRef('e.outcome', '=', 'p.outcome')
                .on(
                  sql<boolean>`(${sql.ref('e.id')} = ${sql.ref('p.id')}
                    or ${sql.ref('e.request_id')} = ${sql.ref('p.request_id')})`,
                )
                .on(
                  sql<boolean>`${sql.ref('e.occurred_at')} between ${sql.ref('p.occurred_at')} - interval '1 hour'
                    and ${sql.ref('p.occurred_at')} + interval '1 hour'`,
                ),
            )
            .where('p.tenantId', '=', tenantId)
            .where('p.id', '=', eventId)
            .$if(sought !== '', (q) => q.where('e.targetLabel', 'ilike', likeContains(sought)))
        const { count } = yield* read((k) =>
          matching(k)
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow(),
        )
        const window = pageWindow(pageNumber(asked.page), size, Number(count))
        const rows = yield* read((k) =>
          matching(k)
            .select(['e.id', 'e.targetId', 'e.targetLabel', 'e.actionCode', 'e.details'])
            .orderBy('e.id')
            .limit(size)
            .offset(window.offset)
            .execute(),
        )
        return {
          items: rows.map((row) => ({
            id: row.id,
            targetId: row.targetId,
            name: row.targetLabel,
            changes: words.changesOf(row.actionCode, row.details),
          })),
          total: Number(count),
          page: window.page,
          pageSize: size,
        }
      }),
      READING,
    )
  })

  /** how much there was on each of the last days, and of each part of the product */
  const summary = Effect.fn('audit.summary')(function* (
    tenantId: string,
    asked: Pick<AskedActs, 'zone' | 'area' | 'kinds' | 'targetKind' | 'targetId' | 'actorId'>,
  ) {
    const { days, from, until } = yield* periodOf(
      { zone: asked.zone },
      yield* Clock.currentTimeMillis,
    )
    return yield* transaction(
      Effect.gen(function* () {
        const of = yield* read((k) =>
          actsByDay(k, scopeOf(tenantId, asked, words, { from, until }), days),
        )
        const codes = yield* read((k) =>
          actsByCode(k, { tenantId, from, until, codes: null, search: '' }),
        )
        const many = new Map<string, number>()
        for (const { code, many: some } of codes) {
          const area = words.areaOf(code)
          if (area !== null) many.set(area, (many.get(area) ?? 0) + some)
        }
        const attempts = yield* read((k) =>
          signInsByDay(k, { tenantId, from, until, search: '' }, days),
        )
        return {
          days: of,
          areas: words.areas
            .map((area) => ({ ...area, many: many.get(area.id) ?? 0 }))
            .filter((area) => area.many > 0),
          signIns: attempts.reduce((sum, day) => sum + day.many, 0),
        }
      }),
      READING,
    )
  })

  const signIns = Effect.fn('audit.signIns')(function* (tenantId: string, asked: AskedRows) {
    const { from, until } = yield* periodOf(asked, yield* Clock.currentTimeMillis)
    const rows = yield* rowsAsked(asked, SIGN_IN_COLUMNS)
    return yield* transaction(
      Effect.gen(function* () {
        const page = yield* read((k) =>
          readSignIns(k, { tenantId, from, until, search: asked.search ?? '' }, rows),
        )
        const ids = page.rows.map(({ id }) => id)
        const found = ids.length === 0 ? [] : yield* read((k) => signInsOf(k, tenantId, ids))
        const byId = new Map(found.map((row) => [row.id, row]))
        const heldBy = (column: string) =>
          (page.facts.find((one) => one.column === column)?.values ?? []).map(({ key }) => key)
        const names = yield* read((k) =>
          namesOf(k, tenantId, heldBy('who'), [
            ...new Set([...heldBy('door'), ...found.map(({ providerId }) => providerId)]),
          ]),
        )
        return {
          total: page.total,
          page: page.page,
          pageSize: rows.limit,
          facts: page.facts,
          firstId: page.firstId,
          at: page.at,
          people: page.people,
          items: ids.flatMap((id) => {
            const row = byId.get(id)
            return row === undefined
              ? []
              : [
                  {
                    id,
                    at: new Date(row.occurredAt).toISOString(),
                    user:
                      row.userId === null || row.userName === null
                        ? null
                        : {
                            id: row.userId,
                            name: row.userName,
                            businessNo: row.businessNo,
                            gone: row.userGone,
                          },
                    doorId: row.providerId,
                    outcome: row.outcome as 'success' | 'failure',
                    reasonCode: row.reasonCode,
                    clientIp: row.clientIp,
                    userAgent: row.userAgent,
                  },
                ]
          }),
          users: names.users,
          doors: names.providers,
        }
      }),
      READING,
    )
  })

  const signInDays = Effect.fn('audit.signInDays')(function* (tenantId: string, zone: string) {
    const { days, from, until } = yield* periodOf({ zone }, yield* Clock.currentTimeMillis)
    return {
      days: yield* read((k) => signInsByDay(k, { tenantId, from, until, search: '' }, days)),
    }
  })

  return {
    areas: words.areas,
    acts,
    act,
    targets,
    summary,
    signIns,
    signInDays,
    scope: (
      tenantId: string,
      asked: Omit<AskedActs, 'zone'>,
      period: { readonly from: Date; readonly until: Date },
    ) => scopeOf(tenantId, asked, words, period),
    views: (tenantId: string, ids: readonly string[]) => actViews(tenantId, ids, words),
  }
}

export type Trail = ReturnType<typeof makeTrail>
