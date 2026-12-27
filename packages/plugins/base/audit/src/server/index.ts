import { Effect, Layer } from 'effect'
import { HttpApiBuilder } from 'effect/http-api'
import { HttpServerResponse } from 'effect/http'
import { Api } from '@qualy/api-kit/plugin'
import { requestLocale } from '@qualy/api-kit/locale'
import { isZone } from '@qualy/date-format/days'
import { CurrentUser } from '@qualy/auth-contract/session'
import { Rbac } from '@qualy/rbac-contract/effect'
import { type Audit, AuditActionCatalog } from '@qualy/audit-contract/effect'
import { type Orm, withDatabase } from '@qualy/plugin-database/server'
import { auditApiGroup } from '../api.ts'
import { exportTrail } from './exporting.ts'
import { makeTrail } from './trail.ts'
import { writerLayer } from './writer.ts'

// The read side of the trail. The writer lives in writer.ts and depends on
// nothing above the database; these handlers are allowed to know auth and
// rbac, because reading the log is an administrative act somebody must be
// authorized for. That asymmetry is the contract's whole point.

export const serviceLayer: Layer.Layer<Audit, never, Orm | AuditActionCatalog> = writerLayer

const local = Api.local(auditApiGroup)

/** the trail for whoever may read it, in their language and by their calendar */
const opened = Effect.fnUntraced(function* (zone = 'UTC') {
  const rbac = yield* Rbac
  const as = yield* CurrentUser
  yield* rbac.require(as, 'audit.event.read')
  const locale = yield* requestLocale
  return {
    as,
    locale,
    // a zone nobody can read is refused where the days are counted
    trail: makeTrail(yield* AuditActionCatalog, locale, isZone(zone) ? zone : 'UTC'),
    withDb: yield* withDatabase,
  }
})

export const auditApiHandlers = HttpApiBuilder.group(local, 'audit', (handlers) =>
  handlers
    .handle(
      'listAuditActs',
      Effect.fn('audit.listAuditActs.handler')(function* ({ query }) {
        const { as, trail, withDb } = yield* opened(query.zone)
        return yield* withDb(trail.acts(as.tenantId, query))
      }),
    )
    .handle(
      'getAuditAct',
      Effect.fn('audit.getAuditAct.handler')(function* ({ params, query }) {
        const { as, trail, withDb } = yield* opened(query.zone)
        return { act: yield* withDb(trail.act(as.tenantId, params.eventId)) }
      }),
    )
    .handle(
      'listAuditActTargets',
      Effect.fn('audit.listAuditActTargets.handler')(function* ({ params, query }) {
        const { as, trail, withDb } = yield* opened()
        return yield* withDb(trail.targets(as.tenantId, params.eventId, query))
      }),
    )
    .handle(
      'summarizeAudit',
      Effect.fn('audit.summarizeAudit.handler')(function* ({ query }) {
        const { as, trail, withDb } = yield* opened()
        return yield* withDb(trail.summary(as.tenantId, query))
      }),
    )
    .handle(
      'listAuditAreas',
      Effect.fn('audit.listAuditAreas.handler')(function* () {
        const { trail } = yield* opened()
        return { areas: trail.areas }
      }),
    )
    .handle(
      'listSignIns',
      Effect.fn('audit.listSignIns.handler')(function* ({ query }) {
        const { as, trail, withDb } = yield* opened()
        return yield* withDb(trail.signIns(as.tenantId, query))
      }),
    )
    .handle(
      'summarizeSignIns',
      Effect.fn('audit.summarizeSignIns.handler')(function* ({ query }) {
        const { as, trail, withDb } = yield* opened()
        return yield* withDb(trail.signInDays(as.tenantId, query.zone))
      }),
    )
    .handle(
      'exportAudit',
      Effect.fn('audit.exportAudit.handler')(function* ({ payload }) {
        const { as, trail, locale, withDb } = yield* opened(payload.zone)
        const bytes = yield* withDb(exportTrail(trail, as, payload, locale))
        return HttpServerResponse.uint8Array(bytes, {
          contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
        })
      }),
    ),
)
