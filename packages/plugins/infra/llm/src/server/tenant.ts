import { Clock, Context, Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { HttpApiBuilder } from 'effect/http-api'
import { Api } from '@qualy/api-kit/plugin'
import { encodeQueryCursor, readQueryCursor } from '@qualy/api-kit'
import { cursorUnusable, pageSize, type BadRequest } from '@qualy/api-kit/schema'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { Db } from '@qualy/plugin-database/plugin'
import { QueryFailed, transaction, withDatabase, type Orm } from '@qualy/plugin-database/server'
import { entities as orgEntities } from '@qualy/plugin-org/db'
import { entities as authEntities } from '@qualy/plugin-auth/db'
import type { Principal } from '@qualy/rbac-contract'
import { Rbac, type AccessDenied } from '@qualy/rbac-contract/effect'
import {
  TenantDetailsUpdated,
  TenantDisabled,
  TenantEnabled,
  TenantReconfirmed,
} from '../actions.ts'
import { llmApiGroup } from '../api.ts'
import { entities } from '../db/entities.ts'
import { MANAGE } from '../permissions.ts'
import { LlmPurposeCatalog } from '../plugin.ts'
import {
  LlmTenantConfirmationNotFound,
  LlmTenantDetailsInvalid,
  LlmTenantNotEnabled,
  LlmTenantNoticeChanged,
  LlmTenantUnavailable,
} from '../tenant-errors.ts'
import { LlmConfig } from './config.ts'
import {
  TERMS_VERSION,
  bodyDigest,
  checkDetails,
  discloseFor,
  noticeBody,
  renderNotice,
  type Blocker,
  type RenderedNotice,
  type TenantDetails,
} from './disclosure.ts'

// The tenant switch, as its administrators use it.
//
// Turning models on is a confirmation of one notice: the person reads it
// with their details filled in, and what is kept is that body, its digest,
// the facts behind it and who confirmed it when. The switch row says what is
// in force; the confirmations say what was agreed, and are never rewritten.
// Every change takes the tenant's row lock, checks the permission again on
// that connection, and records its audit event in the same transaction.

const closure = [...orgEntities, ...authEntities, ...entities] as const
const db = Db.scope(closure)

export type ConfirmationKind = 'enable' | 'reconfirm' | 'update'

export interface ConfirmationSummary {
  readonly id: string
  readonly kind: ConfirmationKind
  readonly termsVersion: string
  readonly locale: string
  readonly confirmedAt: string
  readonly confirmedBy: { readonly userId: string; readonly displayName: string }
  readonly endedAt: string | null
  readonly endReason: 'disabled' | 'superseded' | null
}

export interface TenantAiView {
  readonly state: 'off' | 'on' | 'needs-confirmation'
  readonly environment: 'production' | 'development'
  readonly sample: boolean
  readonly blockers: readonly Blocker[]
  readonly current: ConfirmationSummary | null
  readonly prefill: TenantDetails
}

export class LlmTenantAdmin extends Context.Service<
  LlmTenantAdmin,
  {
    readonly view: (as: Principal) => Effect.Effect<TenantAiView, AccessDenied>
    readonly preview: (
      as: Principal,
      details: TenantDetails,
      locale: SupportedLocale,
    ) => Effect.Effect<
      { readonly notice: RenderedNotice; readonly digest: string },
      LlmTenantDetailsInvalid | LlmTenantUnavailable | AccessDenied
    >
    readonly enable: (
      as: Principal,
      details: TenantDetails,
      digest: string,
      locale: SupportedLocale,
    ) => Effect.Effect<
      TenantAiView,
      LlmTenantDetailsInvalid | LlmTenantUnavailable | LlmTenantNoticeChanged | AccessDenied
    >
    readonly updateDetails: (
      as: Principal,
      details: TenantDetails,
      digest: string,
      locale: SupportedLocale,
    ) => Effect.Effect<
      TenantAiView,
      LlmTenantDetailsInvalid | LlmTenantNotEnabled | LlmTenantNoticeChanged | AccessDenied
    >
    readonly disable: (as: Principal) => Effect.Effect<TenantAiView, AccessDenied>
    readonly confirmations: (
      as: Principal,
      page: { readonly cursor?: string | undefined; readonly limit?: string | undefined },
    ) => Effect.Effect<
      { readonly items: readonly ConfirmationSummary[]; readonly nextCursor: string | null },
      AccessDenied | BadRequest
    >
    readonly confirmation: (
      as: Principal,
      id: string,
    ) => Effect.Effect<
      { readonly confirmation: ConfirmationSummary; readonly body: string },
      LlmTenantConfirmationNotFound | AccessDenied
    >
  }
>()('@qualy/plugin-llm/LlmTenantAdmin') {}

const iso = (value: unknown): string => new Date(value as string | Date).toISOString()

export const lockTenant = (tenantId: string) =>
  db.query((k) =>
    k
      .selectFrom('Tenant')
      .select(sql<number>`1`.as('locked'))
      .where('id', '=', tenantId)
      .forUpdate()
      .execute(),
  )

const switchRow = (tenantId: string, lock: boolean) =>
  db.query((k) => {
    const query = k
      .selectFrom('LlmTenantSwitch')
      .select(['enabled', 'generation', 'scopeDigest', 'confirmationId'])
      .where('tenantId', '=', tenantId)
    return (lock ? query.forUpdate() : query).executeTakeFirst()
  })

const summaryColumns = [
  'c.id',
  'c.kind',
  'c.termsVersion',
  'c.locale',
  'c.confirmedAt',
  'c.confirmedByUserId',
  'c.endedAt',
  'c.endReason',
  'u.displayName',
] as const

type SummaryRow = {
  id: string
  kind: string
  termsVersion: string
  locale: string
  confirmedAt: unknown
  confirmedByUserId: string
  endedAt: unknown
  endReason: string | null
  displayName: string | null
}

const summaryOf = (row: SummaryRow): ConfirmationSummary => ({
  id: String(row.id),
  kind: row.kind as ConfirmationKind,
  termsVersion: row.termsVersion,
  locale: row.locale,
  confirmedAt: iso(row.confirmedAt),
  confirmedBy: {
    userId: String(row.confirmedByUserId),
    displayName: row.displayName ?? String(row.confirmedByUserId),
  },
  endedAt: row.endedAt === null ? null : iso(row.endedAt),
  endReason: row.endReason as ConfirmationSummary['endReason'],
})

const PAGE_QUERY = 'llm-tenant-confirmations'

export const make = Effect.gen(function* () {
  const settings = yield* LlmConfig
  const catalog = yield* LlmPurposeCatalog
  const rbac = yield* Rbac
  const audit = yield* Audit
  const withDb = yield* withDatabase
  const disclosure = discloseFor(settings, catalog)

  // a database that cannot answer is not a refusal anybody decided
  const usable = <A, E>(effect: Effect.Effect<A, E | QueryFailed, Orm>) =>
    Effect.catchIf(
      withDb(effect),
      (error): error is QueryFailed => error instanceof QueryFailed,
      Effect.die,
    )

  const summaryById = (tenantId: string, id: string) =>
    db.query((k) =>
      k
        .selectFrom('LlmTenantConfirmation as c')
        .leftJoin('User as u', (join) =>
          join.onRef('u.id', '=', 'c.confirmedByUserId').onRef('u.tenantId', '=', 'c.tenantId'),
        )
        .select([...summaryColumns, 'c.body'])
        .where('c.tenantId', '=', tenantId)
        .where('c.id', '=', id)
        .executeTakeFirst(),
    )

  /** the switch as an administrator sees it */
  const viewOf = (tenantId: string) =>
    Effect.gen(function* () {
      const row = yield* switchRow(tenantId, false)
      const state: TenantAiView['state'] =
        !catalog.length || row?.enabled !== true
          ? 'off'
          : row.scopeDigest === disclosure.scopeDigest
            ? 'on'
            : 'needs-confirmation'
      const current =
        catalog.length && row?.enabled === true && row.confirmationId !== null
          ? yield* summaryById(tenantId, String(row.confirmationId))
          : undefined
      const latest = yield* db.query((k) =>
        k
          .selectFrom('LlmTenantConfirmation')
          .select(['disclosure'])
          .where('tenantId', '=', tenantId)
          .orderBy('confirmedAt', 'desc')
          .orderBy('id', 'desc')
          .limit(1)
          .executeTakeFirst(),
      )
      const tenant = yield* db.query((k) =>
        k.selectFrom('Tenant').select(['name']).where('id', '=', tenantId).executeTakeFirst(),
      )
      const said = latest?.disclosure as
        | { institution?: { legalName?: string }; department?: string; contact?: string }
        | undefined
      // the display name is a starting point, unless it is one an install
      // or a demo would have given anybody
      const displayName = tenant?.name ?? ''
      const prefill: TenantDetails = {
        legalName:
          said?.institution?.legalName ??
          (checkDetails({ legalName: displayName, department: 'x', contact: 'xxx' }).ok
            ? displayName
            : ''),
        department: said?.department ?? '',
        contact: said?.contact ?? '',
      }
      return {
        state,
        environment: settings.environment,
        sample: disclosure.sample,
        blockers: disclosure.blockers,
        current: current === undefined ? null : summaryOf(current),
        prefill,
      } satisfies TenantAiView
    })

  const checked = (
    details: TenantDetails,
  ): Effect.Effect<TenantDetails, LlmTenantDetailsInvalid> => {
    const result = checkDetails(details)
    return result.ok
      ? Effect.succeed(result.value)
      : Effect.fail(new LlmTenantDetailsInvalid({ field: result.field }))
  }

  const rendered = (details: TenantDetails, locale: SupportedLocale) => {
    const { notice, facts } = renderNotice(disclosure, details, locale)
    const body = noticeBody(notice)
    return { notice, facts, body, digest: bodyDigest(body) }
  }

  /** the open confirmation ended, if there is one; its id */
  const endOpen = (tenantId: string, reason: 'disabled' | 'superseded', at: Date) =>
    db
      .query((k) =>
        k
          .updateTable('LlmTenantConfirmation')
          .set({ endedAt: at, endReason: reason })
          .where('tenantId', '=', tenantId)
          .where('endedAt', 'is', null)
          .returning(['id'])
          .executeTakeFirst(),
      )
      .pipe(Effect.map((row) => (row === undefined ? null : String(row.id))))

  const record = (input: {
    tenantId: string
    kind: ConfirmationKind
    generation: number
    locale: SupportedLocale
    body: string
    digest: string
    facts: Record<string, unknown>
    as: Principal
    at: Date
  }) =>
    db
      .query((k) =>
        k
          .insertInto('LlmTenantConfirmation')
          .values({
            tenantId: input.tenantId,
            kind: input.kind,
            generation: input.generation,
            termsVersion: TERMS_VERSION,
            locale: input.locale,
            body: input.body,
            bodyDigest: input.digest,
            scopeDigest: disclosure.scopeDigest,
            disclosure: sql`${JSON.stringify(input.facts)}::jsonb` as never,
            confirmedByUserId: input.as.userId,
            confirmedAt: input.at,
          })
          .returning(['id'])
          .executeTakeFirstOrThrow(),
      )
      .pipe(Effect.map((row) => String(row.id)))

  const view: LlmTenantAdmin['Service']['view'] = (as) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      return yield* usable(viewOf(as.tenantId))
    })

  const preview: LlmTenantAdmin['Service']['preview'] = (as, input, locale) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      if (disclosure.blockers.length > 0) return yield* new LlmTenantUnavailable()
      const details = yield* checked(input)
      const { notice, digest } = rendered(details, locale)
      return { notice, digest }
    })

  const enable: LlmTenantAdmin['Service']['enable'] = (as, input, digest, locale) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      if (disclosure.blockers.length > 0) return yield* new LlmTenantUnavailable()
      const details = yield* checked(input)
      const shown = rendered(details, locale)
      if (shown.digest !== digest) return yield* new LlmTenantNoticeChanged()
      return yield* usable(
        transaction(
          Effect.gen(function* () {
            yield* lockTenant(as.tenantId)
            yield* rbac.require(as, MANAGE)
            const row = yield* switchRow(as.tenantId, true)
            const at = new Date(yield* Clock.currentTimeMillis)
            // already on under this very notice: what was asked is an update
            const unchanged = row?.enabled === true && row.scopeDigest === disclosure.scopeDigest
            const kind: ConfirmationKind = unchanged
              ? 'update'
              : row?.enabled === true
                ? 'reconfirm'
                : 'enable'
            const generation = unchanged ? row.generation : (row?.generation ?? 0) + 1
            yield* endOpen(as.tenantId, 'superseded', at)
            const confirmationId = yield* record({
              tenantId: as.tenantId,
              kind,
              generation,
              locale,
              body: shown.body,
              digest: shown.digest,
              facts: { tenantId: as.tenantId, ...shown.facts },
              as,
              at,
            })
            const values = {
              enabled: true,
              generation,
              termsVersion: TERMS_VERSION,
              scopeDigest: disclosure.scopeDigest,
              confirmationId,
              changedAt: at,
              changedByUserId: as.userId,
            }
            yield* db.query((k) =>
              k
                .insertInto('LlmTenantSwitch')
                .values({ tenantId: as.tenantId, ...values })
                .onConflict((conflict) => conflict.column('tenantId').doUpdateSet(values))
                .execute(),
            )
            yield* audit.record(
              kind === 'enable'
                ? TenantEnabled
                : kind === 'reconfirm'
                  ? TenantReconfirmed
                  : TenantDetailsUpdated,
              {
                tenantId: as.tenantId,
                actor: { kind: 'user', userId: as.userId },
                target: { id: as.tenantId },
                details: { generation, confirmationId, termsVersion: TERMS_VERSION },
              },
            )
            return yield* viewOf(as.tenantId)
          }),
        ),
      )
    })

  const updateDetails: LlmTenantAdmin['Service']['updateDetails'] = (as, input, digest, locale) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      if (!catalog.length) return yield* new LlmTenantNotEnabled()
      const details = yield* checked(input)
      const shown = rendered(details, locale)
      if (shown.digest !== digest) return yield* new LlmTenantNoticeChanged()
      return yield* usable(
        transaction(
          Effect.gen(function* () {
            yield* lockTenant(as.tenantId)
            yield* rbac.require(as, MANAGE)
            const row = yield* switchRow(as.tenantId, true)
            // contact details are updated under the notice in force; a
            // changed scope is confirmed again, not updated around
            if (row?.enabled !== true || row.scopeDigest !== disclosure.scopeDigest) {
              return yield* new LlmTenantNotEnabled()
            }
            const at = new Date(yield* Clock.currentTimeMillis)
            yield* endOpen(as.tenantId, 'superseded', at)
            const confirmationId = yield* record({
              tenantId: as.tenantId,
              kind: 'update',
              generation: row.generation,
              locale,
              body: shown.body,
              digest: shown.digest,
              facts: { tenantId: as.tenantId, ...shown.facts },
              as,
              at,
            })
            yield* db.query((k) =>
              k
                .updateTable('LlmTenantSwitch')
                .set({ confirmationId, changedAt: at, changedByUserId: as.userId })
                .where('tenantId', '=', as.tenantId)
                .execute(),
            )
            yield* audit.record(TenantDetailsUpdated, {
              tenantId: as.tenantId,
              actor: { kind: 'user', userId: as.userId },
              target: { id: as.tenantId },
              details: { generation: row.generation, confirmationId, termsVersion: TERMS_VERSION },
            })
            return yield* viewOf(as.tenantId)
          }),
        ),
      )
    })

  const disable: LlmTenantAdmin['Service']['disable'] = (as) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      // With no legacy model purposes the old switch is permanently off.
      if (!catalog.length) return yield* usable(viewOf(as.tenantId))
      return yield* usable(
        transaction(
          Effect.gen(function* () {
            yield* lockTenant(as.tenantId)
            yield* rbac.require(as, MANAGE)
            const row = yield* switchRow(as.tenantId, true)
            // off is off: turning it off again changes nothing and records nothing
            if (row?.enabled === true) {
              const at = new Date(yield* Clock.currentTimeMillis)
              const generation = row.generation + 1
              const ended = yield* endOpen(as.tenantId, 'disabled', at)
              yield* db.query((k) =>
                k
                  .updateTable('LlmTenantSwitch')
                  .set({
                    enabled: false,
                    generation,
                    scopeDigest: null,
                    confirmationId: null,
                    changedAt: at,
                    changedByUserId: as.userId,
                  })
                  .where('tenantId', '=', as.tenantId)
                  .execute(),
              )
              yield* audit.record(TenantDisabled, {
                tenantId: as.tenantId,
                actor: { kind: 'user', userId: as.userId },
                target: { id: as.tenantId },
                details: { generation, confirmationId: ended, termsVersion: null },
              })
            }
            return yield* viewOf(as.tenantId)
          }),
        ),
      )
    })

  const confirmations: LlmTenantAdmin['Service']['confirmations'] = (as, page) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      const size = pageSize(page.limit, 20)
      const after = readQueryCursor(page.cursor, PAGE_QUERY, ['timestamp', 'uuid'])
      if (after === null) return yield* cursorUnusable()
      const rows = yield* usable(
        db.query((k) => {
          let query = k
            .selectFrom('LlmTenantConfirmation as c')
            .leftJoin('User as u', (join) =>
              join.onRef('u.id', '=', 'c.confirmedByUserId').onRef('u.tenantId', '=', 'c.tenantId'),
            )
            .select(summaryColumns)
            .where('c.tenantId', '=', as.tenantId)
          if (after !== undefined) {
            const [at, id] = after as [string, string]
            query = query.where(
              sql<boolean>`(c.confirmed_at, c.id) < (${new Date(at)}::timestamptz, ${id}::uuid)`,
            )
          }
          return query
            .orderBy('c.confirmedAt', 'desc')
            .orderBy('c.id', 'desc')
            .limit(size + 1)
            .execute()
        }),
      )
      const items = rows.slice(0, size).map((row) => summaryOf(row as SummaryRow))
      const last = items.at(-1)
      return {
        items,
        nextCursor:
          rows.length > size && last !== undefined
            ? encodeQueryCursor(PAGE_QUERY, [last.confirmedAt, last.id])
            : null,
      }
    })

  const confirmation: LlmTenantAdmin['Service']['confirmation'] = (as, id) =>
    Effect.gen(function* () {
      yield* rbac.require(as, MANAGE)
      const row = yield* usable(summaryById(as.tenantId, id))
      if (row === undefined) return yield* new LlmTenantConfirmationNotFound()
      return { confirmation: summaryOf(row), body: row.body }
    })

  return LlmTenantAdmin.of({
    view,
    preview,
    enable,
    updateDetails,
    disable,
    confirmations,
    confirmation,
  })
})

export const tenantLayer: Layer.Layer<
  LlmTenantAdmin,
  never,
  LlmConfig | LlmPurposeCatalog | Rbac | Audit | Orm
> = Layer.effect(LlmTenantAdmin, make)

// --- api ---

const local = Api.local(llmApiGroup)

export const llmApiHandlers = HttpApiBuilder.group(local, 'llm', (handlers) =>
  handlers
    .handle(
      'getTenantAi',
      Effect.fn('llm.getTenantAi.handler')(function* () {
        return yield* (yield* LlmTenantAdmin).view(yield* CurrentUser)
      }),
    )
    .handle(
      'previewTenantNotice',
      Effect.fn('llm.previewTenantNotice.handler')(function* ({ payload }) {
        return yield* (yield* LlmTenantAdmin).preview(
          yield* CurrentUser,
          payload,
          yield* requestLocale,
        )
      }),
    )
    .handle(
      'enableTenantAi',
      Effect.fn('llm.enableTenantAi.handler')(function* ({ payload }) {
        return yield* (yield* LlmTenantAdmin).enable(
          yield* CurrentUser,
          payload.details,
          payload.digest,
          yield* requestLocale,
        )
      }),
    )
    .handle(
      'updateTenantAiDetails',
      Effect.fn('llm.updateTenantAiDetails.handler')(function* ({ payload }) {
        return yield* (yield* LlmTenantAdmin).updateDetails(
          yield* CurrentUser,
          payload.details,
          payload.digest,
          yield* requestLocale,
        )
      }),
    )
    .handle(
      'disableTenantAi',
      Effect.fn('llm.disableTenantAi.handler')(function* () {
        return yield* (yield* LlmTenantAdmin).disable(yield* CurrentUser)
      }),
    )
    .handle(
      'listTenantAiConfirmations',
      Effect.fn('llm.listTenantAiConfirmations.handler')(function* ({ query }) {
        return yield* (yield* LlmTenantAdmin).confirmations(yield* CurrentUser, query)
      }),
    )
    .handle(
      'getTenantAiConfirmation',
      Effect.fn('llm.getTenantAiConfirmation.handler')(function* ({ params }) {
        return yield* (yield* LlmTenantAdmin).confirmation(yield* CurrentUser, params.id)
      }),
    ),
)
