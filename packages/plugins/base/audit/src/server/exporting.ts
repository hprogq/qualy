import { Clock, Effect } from 'effect'
import { deviceWords } from '@qualy/auth-contract/user-agent'
import { Audit } from '@qualy/audit-contract/effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import { makeWorkbook } from '@qualy/spreadsheet'
import {
  column,
  EXPORTED_MOST,
  type ExportColumn,
  filesAtOnce,
  momentsIn,
  writeSheet,
} from '@qualy/spreadsheet/sheets'
import { BadRequest } from '@qualy/api-kit/schema'
import { narrowingsOf } from '@qualy/table'
import { render, text, type Text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import { ACT_COLUMNS, LATEST_FIRST, readActs } from './acts-db.ts'
import { TrailExported } from '../actions.ts'
import { read } from './db.ts'
import { periodOf } from './period.ts'
import { readSignIns, SIGN_IN_COLUMNS, signInsOf } from './sign-ins-db.ts'
import type { AskedActs, Trail } from './trail.ts'
import type * as M from '#messages'

// The trail as a file: what is listed, under what it is narrowed to, a row to
// each act or attempt. Taking it out is an act of its own.

const m = messageRefs<typeof M>(import.meta.url)

const REASONS: Readonly<Record<string, Text>> = {
  success: text(m.outcome_success),
  denied: text(m.outcome_denied),
  failure: text(m.outcome_failure),
  'invalid-credentials': text(m.reason_invalidCredentials),
  'binding-not-found': text(m.reason_bindingNotFound),
  'user-not-found': text(m.reason_userNotFound),
  'user-disabled': text(m.reason_userDisabled),
  'user-deleted': text(m.reason_userDeleted),
  'user-type-disabled': text(m.reason_userTypeDisabled),
  'tenant-disabled': text(m.reason_tenantDisabled),
  'external-rejected': text(m.reason_externalRejected),
  'external-unavailable': text(m.reason_externalUnavailable),
  'external-invalid': text(m.reason_externalInvalid),
  'provider-unavailable': text(m.reason_providerUnavailable),
  'audience-excluded': text(m.reason_audienceExcluded),
}

interface AskedFile extends Pick<AskedActs, 'zone' | 'from' | 'to' | 'area' | 'search' | 'filter'> {
  readonly ledger: 'acts' | 'sign-ins'
  readonly sources: boolean
}

export const exportTrail = Effect.fn('audit.export')(function* (
  trail: Trail,
  as: Principal,
  asked: AskedFile,
  locale: SupportedLocale,
) {
  const audit = yield* Audit
  const say = (said: Text) => render(said, { locale })
  const { tenantId } = as
  const { from, until } = yield* periodOf(asked, yield* Clock.currentTimeMillis)
  const narrowings = narrowingsOf(
    asked.filter,
    asked.ledger === 'acts' ? ACT_COLUMNS : SIGN_IN_COLUMNS,
  )
  if (narrowings === null) return yield* new BadRequest({ message: 'not a filter' })
  const whole = { narrowings, order: LATEST_FIRST, page: 1, limit: EXPORTED_MOST, focus: null }
  const moment = momentsIn(asked.zone)
  const outcomeOf = (outcome: string, reason: string | null) => {
    const said = REASONS[outcome === 'success' ? 'success' : (reason ?? outcome)]
    return said === undefined ? (reason ?? outcome) : say(said)
  }
  return yield* filesAtOnce.withPermit(
    Effect.gen(function* () {
      const book = makeWorkbook()
      const rows = yield* transaction(
        Effect.gen(function* () {
          if (asked.ledger === 'sign-ins') {
            const page = yield* read((k) =>
              readSignIns(k, { tenantId, from, until, search: asked.search ?? '' }, whole),
            )
            type Attempt = Awaited<ReturnType<typeof signInsOf>>[number]
            const doors = yield* read((k) =>
              k
                .selectFrom('AuthProvider')
                .select(['id', 'name'])
                .where('tenantId', '=', tenantId)
                .execute(),
            )
            const doorName = new Map(doors.map(({ id, name }) => [id, name]))
            const columns: readonly ExportColumn<Attempt>[] = [
              column(say(text(m.column_time)), 'moment', 17, (row) =>
                moment(new Date(row.occurredAt).getTime()),
              ),
              column(say(text(m.column_user)), 'text', 12, (row) => row.userName),
              column(say(text(m.column_userNumber)), 'text', 14, (row) => row.businessNo),
              column(
                say(text(m.column_door)),
                'text',
                14,
                (row) => doorName.get(row.providerId) ?? null,
              ),
              column(say(text(m.column_outcome)), 'text', 14, (row) =>
                outcomeOf(row.outcome, row.reasonCode),
              ),
              ...(asked.sources
                ? [
                    column<Attempt>(say(text(m.column_device)), 'text', 18, (row) =>
                      deviceWords(row.userAgent),
                    ),
                    column<Attempt>(say(text(m.column_ip)), 'text', 16, (row) => row.clientIp),
                  ]
                : []),
            ]
            yield* writeSheet(
              book,
              say(text(m.signIns_title)),
              columns,
              page.rows.map(({ id }) => id),
              (ids) =>
                Effect.map(
                  read((k) => signInsOf(k, tenantId, ids)),
                  (found) => {
                    const byId = new Map(found.map((row) => [row.id, row]))
                    return ids.flatMap((id) => byId.get(id) ?? [])
                  },
                ),
            )
            return page.rows.length
          }
          const page = yield* read((k) =>
            readActs(k, trail.scope(tenantId, asked, { from, until }), whole),
          )
          type Act = Effect.Success<ReturnType<Trail['views']>>[number]
          const columns: readonly ExportColumn<Act>[] = [
            column(say(text(m.column_time)), 'moment', 17, (row) => moment(Date.parse(row.at))),
            column(say(text(m.column_actor)), 'text', 12, (row) => row.actor.name),
            column(
              say(text(m.column_action)),
              'text',
              18,
              (row) => row.actionName ?? row.actionCode,
            ),
            column(say(text(m.column_target)), 'text', 26, (row) => row.targets.join('、')),
            column(say(text(m.column_targets)), 'number', 8, (row) => row.many),
            column(say(text(m.column_changes)), 'text', 26, (row) =>
              row.changes
                .map(({ name, from: was, to: is }) =>
                  was === null && is === null ? name : `${name}: ${was ?? ''} → ${is ?? ''}`,
                )
                .join('; '),
            ),
            column(say(text(m.column_outcome)), 'text', 10, (row) =>
              outcomeOf(row.outcome, row.reasonCode),
            ),
            ...(asked.sources
              ? [column<Act>(say(text(m.column_ip)), 'text', 16, (row) => row.clientIp)]
              : []),
          ]
          yield* writeSheet(
            book,
            say(text(m.acts_title)),
            columns,
            page.rows.map(({ id }) => id),
            (ids) => trail.views(tenantId, ids),
          )
          return page.rows.length
        }),
        { isolation: 'repeatable read', readOnly: true },
      )
      const bytes = yield* Effect.promise(() => book.finish())
      yield* audit.record(TrailExported, {
        tenantId,
        actor: { kind: 'user', userId: as.userId },
        details: {
          ledger: asked.ledger,
          rows,
          from: from.toISOString(),
          until: until.toISOString(),
        },
      })
      return bytes
    }),
  )
})
