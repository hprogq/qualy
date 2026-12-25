import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Audit } from '@qualy/audit-contract/effect'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import { makeWorkbook } from '@qualy/spreadsheet'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import { AccessExported } from '../actions.ts'
import type { BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import type { BatchNotFound, ExportTooLarge } from '../errors.ts'
import {
  column,
  type ExportColumn,
  filesAtOnce,
  momentsIn,
  tooLarge,
  writeSheet,
} from '../files/sheets.ts'
import { BATCH_STAFF_CODES, permissions as catalog } from '../permissions.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import type { ActKind, StaffAct } from './acts.ts'
import { type ChosenStaff, staffChosen } from './choosing.ts'
import { byNeed, type Duty } from './duties.ts'
import { judgedBy } from './duties-db.ts'
import { headingsIn, unitPaths } from './importing.ts'
import {
  keptDuties,
  keptTemporary,
  type StaffRow,
  staffRows,
  type TemporaryRow,
  temporaryRows,
} from './listing.ts'
import type { Staff } from './staff.ts'
import type { Views } from './views.ts'

// The staff of a round as a workbook: who may do what and by which of their
// assignments, whom the round brought in, who reviews at which step, and what
// was done about any of it - each a sheet, as was asked for.
//
// The sheet of temporary appointments is one another round can be given: it
// has the columns a list brought in has to have (workbook.ts). That a copy
// left the system is in the trail (§18); who was in it is not.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

export interface AccessExportRequest {
  readonly whom: ChosenStaff
  readonly people: boolean
  readonly temporary: boolean
  readonly duties: boolean
  readonly acts: boolean
}

export interface AccessExportingMethods {
  readonly exportAccess: (
    tenantId: string,
    batchId: string,
    request: AccessExportRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<Uint8Array, BatchNotFound | AccessDenied | ExportTooLarge>
}

const ACT_WORD: Readonly<Record<ActKind, MessageRef>> = {
  'taken-on': m.access_actTakenOn,
  accepted: m.access_actAccepted,
  refused: m.access_actRefused,
  reopened: m.access_actReopened,
  appointed: m.access_actAppointed,
  extended: m.access_actExtended,
  dismissed: m.access_actDismissed,
  'handed-over': m.access_actHandedOver,
  off: m.access_actOff,
  on: m.access_actOn,
  ended: m.access_actEnded,
  revoked: m.access_actRevoked,
  expired: m.access_actExpired,
  narrowed: m.access_actNarrowed,
}

/** what each capability is called, as the catalog has it */
const NAMES = new Map(catalog.map(({ code, name }): [string, typeof name] => [code, name]))
const nameOf = (code: string, locale: SupportedLocale) => {
  const name = NAMES.get(code)
  return name === undefined ? code : render(name, { locale })
}

/** what is written has been read already */
const asRead = <T>(rows: readonly T[]) => Effect.succeed(rows)

export const makeAccessExportingMethods = (
  {
    withDb,
    audit,
    businessNoLabel,
  }: ServiceContext & {
    readonly audit: Pick<typeof Audit.Service, 'record'>
    readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
  },
  {
    readStaff,
    readActs,
    viewsOf,
  }: {
    readonly readStaff: (
      tenantId: string,
      batchId: string,
      as: Principal,
    ) => Effect.Effect<Staff, never, never>
    readonly readActs: (tenantId: string, batchId: string) => Effect.Effect<readonly StaffAct[]>
    readonly viewsOf: (
      tenantId: string,
      staff: Staff,
      acts: readonly StaffAct[],
      as: Principal,
    ) => Effect.Effect<Views>
  },
  { requireBatchAdministration }: BatchAuthority,
): AccessExportingMethods => ({
  exportAccess: Effect.fn('Assessment.exportAccess')(
    function* (tenantId, batchId, request, locale, as) {
      yield* requireBatchAdministration(tenantId, batchId, as)
      const staff = yield* readStaff(tenantId, batchId, as)
      const batch = (yield* dieQuery(withDb(oneBatch(tenantId, batchId))))!
      const told = request.acts ? yield* readActs(tenantId, batchId) : []
      const views = yield* viewsOf(tenantId, staff, told, as)
      const say = (ref: MessageRef) => render(text(ref), { locale })
      const number = yield* businessNoLabel(tenantId, locale)
      const headings = headingsIn(locale, number)
      const moment = momentsIn(batch.timezone)
      const comma = say(m.access_listJoin)
      const permissions = (codes: readonly string[]) =>
        codes.map((code) => nameOf(code, locale)).join(comma)
      const paths = unitPaths(staff)
      const unit = (id: string | null) =>
        id === null
          ? say(m.access_everywhere)
          : (paths.get(id)?.join(' / ') ?? views.unitName(id) ?? say(m.access_unitUnnamed))

      // a copy of a unit is of everything there; one of some people, of what is theirs
      const { unitId, ...sought } = 'every' in request.whom ? request.whom.every : {}
      const some =
        !('every' in request.whom) ||
        (request.whom.except ?? []).length > 0 ||
        Object.values(sought).some((one) => one !== undefined)
      const chosen = new Set(staffChosen(staff, request.whom))
      const rows = staffRows(staff).filter(({ userId }) => chosen.has(userId))
      const temporary = keptTemporary(staff, temporaryRows(staff), { unitId }).filter(
        ({ holding }) => !some || chosen.has(holding.userId),
      )
      const duties = keptDuties(staff, { unitId })
        .filter(({ reviewers }) => !some || reviewers.some(({ userId }) => chosen.has(userId)))
        .toSorted(byNeed)
      const acts =
        some || unitId !== undefined
          ? told
              .map((act) => ({
                ...act,
                parts: act.parts.filter((part) => chosen.has(part.userId)),
              }))
              .filter(({ parts }) => parts.length > 0)
          : told
      yield* tooLarge(rows.length + temporary.length + duties.length + acts.length)
      const judged = yield* dieQuery(
        withDb(
          judgedBy(
            tenantId,
            batchId,
            rows.map(({ userId }) => userId),
          ),
        ),
      )
      const waitingOf = (userId: string) =>
        staff.duties
          .filter(({ reviewers }) => reviewers.some((one) => one.userId === userId))
          .reduce((sum, { waiting }) => sum + waiting, 0)
      const reasonOf = new Map(
        staff.denials.map(({ userId, code, reason }) => [`${userId}/${code}`, reason]),
      )

      const people: readonly ExportColumn<StaffRow>[] = [
        column(headings.name, 'text', 12, ({ userId }) => views.person(userId).name),
        column(number, 'text', 14, ({ userId }) => views.person(userId).businessNo),
        column(say(m.access_columnType), 'text', 10, ({ userId }) => views.person(userId).type),
        column(headings.role, 'text', 30, ({ holdings }) =>
          holdings
            .map(({ roleName, orgNodeId, origin }) =>
              [
                `${roleName} ${unit(orgNodeId)}`,
                ...(origin === 'explicit' ? [say(m.access_markTemporary)] : []),
              ].join(' '),
            )
            .join('\n'),
        ),
        ...BATCH_STAFF_CODES.map((code) =>
          column<StaffRow>(nameOf(code, locale), 'text', 10, (row) => {
            const mark = row.marks.get(code)
            return mark === undefined
              ? null
              : mark === 'off'
                ? [say(m.access_markOff), reasonOf.get(`${row.userId}/${code}`) ?? '']
                    .filter((part) => part !== '')
                    .join(' ')
                : say(
                    {
                      held: m.access_markHeld,
                      temporary: m.access_markTemporary,
                      offered: m.access_markOffered,
                      refused: m.access_markRefused,
                    }[mark],
                  )
          }),
        ),
        column(headings.until, 'text', 18, ({ until }) => moment(until) ?? say(m.access_open)),
        column(say(m.access_columnWaiting), 'number', 8, ({ userId }) => waitingOf(userId)),
        column(
          say(m.access_columnJudged),
          'number',
          8,
          ({ userId }) => judged.get(userId)?.many ?? 0,
        ),
      ]
      // the columns and the order of a list that is brought in, so that it can be
      const appointments: readonly ExportColumn<TemporaryRow>[] = [
        column(
          headings.number,
          'text',
          14,
          ({ holding }) => views.person(holding.userId).businessNo,
        ),
        column(headings.role, 'text', 18, ({ holding }) => holding.roleName),
        column(headings.unit, 'text', 28, ({ holding }) => unit(holding.orgNodeId)),
        column(headings.name, 'text', 12, ({ holding }) => views.person(holding.userId).name),
        column(headings.until, 'text', 18, ({ holding }) => moment(holding.validUntil)),
        column(headings.note, 'text', 28, ({ holding }) => holding.note),
      ]
      const STANDING: Record<Duty['standing'], MessageRef> = {
        vacant: m.access_dutyVacant,
        ending: m.access_dutyEnding,
        single: m.access_dutySingle,
        staffed: m.access_dutyStaffed,
      }
      const posts: readonly ExportColumn<Duty>[] = [
        column(headings.unit, 'text', 28, (duty) => unit(duty.unitId)),
        column(say(m.access_columnStep), 'text', 22, ({ step }) => step.labels.join(comma)),
        column(say(m.access_columnReviewers), 'text', 24, ({ reviewers }) =>
          reviewers.map(({ userId }) => views.person(userId).name).join(comma),
        ),
        column(say(m.access_columnStanding), 'text', 12, ({ standing }) => say(STANDING[standing])),
        column(say(m.access_columnPeople), 'number', 8, (duty) => duty.people),
        column(say(m.access_columnWaiting), 'number', 8, ({ waiting }) => waiting),
        column(say(m.access_columnSince), 'text', 18, ({ since }) => moment(since)),
      ]
      const record: readonly ExportColumn<{ act: StaffAct; at: number }>[] = [
        column(say(m.access_columnAt), 'text', 18, ({ act }) => moment(act.at)),
        column(
          say(m.access_columnBy),
          'text',
          12,
          ({ act }) => views.told(act, 0).by ?? say(m.access_bySystem),
        ),
        column(say(m.access_columnAct), 'text', 14, ({ act }) => say(ACT_WORD[act.kind])),
        column(
          headings.name,
          'text',
          12,
          ({ act, at }) => views.person(act.parts[at]!.userId).name,
        ),
        column(number, 'text', 14, ({ act, at }) => views.person(act.parts[at]!.userId).businessNo),
        column(headings.role, 'text', 18, ({ act, at }) => act.parts[at]!.roleName),
        column(headings.unit, 'text', 24, ({ act, at }) => {
          const part = act.parts[at]!
          return part.roleName === null ? null : unit(part.orgNodeId)
        }),
        column(say(m.access_columnPermissions), 'text', 24, ({ act, at }) =>
          permissions(act.parts[at]!.codes),
        ),
        column(headings.until, 'text', 18, ({ act, at }) => moment(act.parts[at]!.until)),
        column(headings.note, 'text', 28, ({ act }) => act.note),
      ]

      return yield* filesAtOnce.withPermits(1)(
        Effect.gen(function* () {
          const book = makeWorkbook()
          if (request.people)
            yield* writeSheet(book, say(m.access_sheetPeople), people, rows, asRead)
          if (request.temporary) {
            yield* writeSheet(book, say(m.access_sheetList), appointments, temporary, asRead)
          }
          if (request.duties)
            yield* writeSheet(book, say(m.access_sheetDuties), posts, duties, asRead)
          if (request.acts) {
            yield* writeSheet(
              book,
              say(m.access_sheetActs),
              record,
              acts.flatMap((act) => act.parts.map((_, at) => ({ act, at }))),
              asRead,
            )
          }
          const bytes = yield* Effect.promise(() => book.finish())
          yield* audit.record(AccessExported, {
            tenantId,
            actor: { kind: 'user', userId: as.userId },
            target: { id: batchId, label: batch.name },
            details: {
              people: request.people ? rows.length : 0,
              temporary: request.temporary ? temporary.length : 0,
              duties: request.duties,
              acts: request.acts,
            },
          })
          return bytes
        }),
      )
    },
  ),
})
