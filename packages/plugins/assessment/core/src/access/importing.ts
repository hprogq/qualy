import { Clock, Effect } from 'effect'
import { sql } from 'kysely'
import { transaction } from '@qualy/plugin-database/server'
import type { SupportedLocale } from '@qualy/i18n-contract'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied, RoleToGive } from '@qualy/rbac-contract/effect'
import { readWorkbook, SpreadsheetUnreadable } from '@qualy/spreadsheet'
import { type MessageRef, render, text } from '@qualy/text'
import { messageRefs } from '@qualy/text/node'
import type * as M from '#messages'
import type { BatchAuthority } from '../batch/authority.ts'
import { oneBatch } from '../batch/db.ts'
import { db, msOrNull } from '../db/sql.ts'
import {
  AccessInvalid,
  AdministrativeImportBusy,
  type BatchNotFound,
  BatchReadOnly,
} from '../errors.ts'
import { BATCH_STAFF_CODES } from '../permissions.ts'
import { peopleByNumbers } from '../roster/candidates-db.ts'
import { BATCH_MANAGE } from '../server/configuration-access.ts'
import { dieQuery, type ServiceContext } from '../server/context.ts'
import {
  type AppointingMethods,
  MAX_APPOINTMENTS,
  reachesDown,
  type RoleRefusal,
} from './appointing.ts'
import { byNeed } from './duties.ts'
import type { Staff } from './staff.ts'
import { drawTemplate, type Headings, readLines } from './workbook.ts'

// Appointments brought in as a list, where the people, their roles and their
// units differ from line to line. Each line is held against the round as it is
// now - the person by their number, the role and the unit by their names - and
// what is wrong with one is said beside it. Bringing them in reads the file
// again under the round's lock: what was looked at is not trusted, only shown.

// this package's messages, by name (docs/adr/0011-i18n-paraglide.md)
const m = messageRefs<typeof M>(import.meta.url)

export type ImportFault =
  | 'no-person'
  | 'other-name'
  | 'no-role'
  | 'no-unit'
  | 'which-unit'
  | 'bad-until'
  | 'twice'
  | NonNullable<RoleRefusal>

export interface ImportedRow {
  readonly line: number
  readonly number: string
  readonly name: string
  readonly role: string
  readonly unit: string
  readonly result: 'new' | 'standing' | 'fault'
  readonly fault: ImportFault | null
}

export interface ImportFile {
  readonly filename: string
  readonly bytes: Uint8Array
}

type Refused =
  | BatchNotFound
  | BatchReadOnly
  | AccessInvalid
  | AccessDenied
  | AdministrativeImportBusy

export interface AccessImportingMethods {
  readonly previewAppointmentImport: (
    tenantId: string,
    batchId: string,
    file: ImportFile,
    as: Principal,
  ) => Effect.Effect<{ readonly rows: readonly ImportedRow[] }, Refused>
  readonly importAppointments: (
    tenantId: string,
    batchId: string,
    asked: ImportFile & { readonly skipFaults: boolean },
    as: Principal,
  ) => Effect.Effect<{ readonly made: number; readonly skipped: number }, Refused>
  readonly appointmentTemplate: (
    tenantId: string,
    batchId: string,
    kind: 'duties' | 'blank',
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<Uint8Array, BatchNotFound | AccessDenied>
}

const say = (ref: MessageRef, locale: SupportedLocale) => render(text(ref), { locale })

/** what stands over each column, in one language; a person's number is called what the institution calls it */
export const headingsIn = (locale: SupportedLocale, businessNo: string): Headings => ({
  number: businessNo,
  name: say(m.access_columnName, locale),
  role: say(m.access_columnRole, locale),
  unit: say(m.access_columnUnit, locale),
  until: say(m.access_columnUntil, locale),
  note: say(m.access_columnNote, locale),
})

/** a day or a day and an hour, as people write them; a day alone lasts until it is over */
const writtenMoment = (words: string): string | null => {
  const parts =
    /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?(?:[T\s]+(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(
      words.trim(),
    )
  if (parts === null) return null
  const [, year, month, day, hour, minute] = parts
  const two = (part: string) => part.padStart(2, '0')
  const date = `${year!}-${two(month!)}-${two(day!)}`
  return hour === undefined ? `${date} 24:00` : `${date} ${two(hour)}:${minute!}`
}

/** the moments these are on the round's own clock; one that is no day there has none */
const momentsOn = (zone: string, written: readonly string[]) =>
  Effect.forEach([...new Set(written)], (words) =>
    db
      .query((k) =>
        sql<{ at: unknown }>`
          select (extract(epoch from (${words}::timestamp at time zone ${zone})) * 1000)::float8 at`.execute(
          k,
        ),
      )
      .pipe(
        Effect.map(({ rows }): [string, number | null] => [words, msOrNull(rows[0]?.at)]),
        // the thirtieth of February
        Effect.catchTag('QueryFailed', () =>
          Effect.succeed<[string, number | null]>([words, null]),
        ),
      ),
  ).pipe(Effect.map((all) => new Map(all)))

interface Judged extends ImportedRow {
  readonly userId: string | null
  readonly unitId: string | null
  readonly roleId: string | null
  readonly validUntil: number | null
  readonly note: string | null
}

const plain = (words: string) => words.replaceAll(/\s+/g, '').toLowerCase()

/** what each unit of the round may be called: by its own name, or by all the names down to it */
export const unitPaths = (staff: Staff) => {
  const of = new Map(staff.units.map((unit) => [unit.id, unit]))
  const path = (id: string): readonly string[] => {
    const unit = of.get(id)
    return unit === undefined
      ? []
      : [...(unit.parentId === null ? [] : path(unit.parentId)), unit.name]
  }
  return new Map(staff.units.map((unit) => [unit.id, path(unit.id)]))
}

export const makeAccessImportingMethods = (
  {
    withDb,
    rbac,
    businessNoLabel,
  }: ServiceContext & {
    readonly businessNoLabel: (tenantId: string, locale: string) => Effect.Effect<string>
  },
  readStaff: (
    tenantId: string,
    batchId: string,
    as: Principal,
  ) => Effect.Effect<Staff, never, never>,
  { appoint }: Pick<AppointingMethods, 'appoint'>,
  { requireBatchAdministration, lockManagedBatch }: BatchAuthority,
): AccessImportingMethods => {
  const headings = (tenantId: string) =>
    Effect.gen(function* () {
      // a file may come from whoever reads the other language
      return [
        headingsIn('zh-CN', yield* businessNoLabel(tenantId, 'zh-CN')),
        headingsIn('en-US', yield* businessNoLabel(tenantId, 'en-US')),
      ]
    })

  const read = Effect.fn('Assessment.readAppointmentFile')(function* (
    tenantId: string,
    { bytes, filename }: ImportFile,
  ) {
    const said = yield* headings(tenantId)
    const found = yield* readWorkbook({
      bytes: Effect.succeed(bytes),
      read: (all) => readLines(all, filename, said),
      refused: (error) => {
        if (error instanceof SpreadsheetUnreadable) {
          return new AccessInvalid({
            reason: error.reason === 'too-many-rows' ? 'too-many' : 'file-unreadable',
          })
        }
        throw error
      },
      busy: () => new AdministrativeImportBusy(),
    })
    if ('missing' in found) return yield* new AccessInvalid({ reason: 'columns-missing' })
    if (found.lines.length > MAX_APPOINTMENTS)
      return yield* new AccessInvalid({ reason: 'too-many' })
    return found.lines
  })

  const judge = Effect.fn('Assessment.judgeAppointmentFile')(function* (
    tenantId: string,
    batchId: string,
    staff: Staff,
    file: ImportFile,
    as: Principal,
  ) {
    const lines = yield* read(tenantId, file)
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    const now = yield* Clock.currentTimeMillis
    const held = yield* rbac.listAuthorizedScope(as, BATCH_MANAGE)
    const people = yield* dieQuery(
      withDb(
        peopleByNumbers(
          tenantId,
          batchId,
          lines.map(({ cells }) => cells.number),
          held,
        ),
      ),
    )
    const roles = new Map(
      (yield* rbac.listRolesToGive({
        tenantId,
        actor: as,
        orgNodeIds: staff.units.map(({ id }) => id),
      })).map((role): [string, RoleToGive] => [plain(role.name), role]),
    )
    // what the units are called, with whatever a list may write differently folded away
    const paths = unitPaths(staff)
    const called = [...paths].map(([id, path]) => [id, path.map(plain)] as const)
    const kindOf = new Map(staff.units.map((unit) => [unit.id, unit.orgTypeId]))
    const found = new Map<string, readonly string[]>()
    const unitsCalled = (words: string, role: RoleToGive) => {
      const key = `${role.id} ${words}`
      const known = found.get(key)
      if (known !== undefined) return known
      const asked = words
        .split(/\s*[/>›]\s*/)
        .filter((part) => part !== '')
        .map(plain)
      const named = called.filter(
        ([, path]) =>
          asked.length > 0 &&
          asked.length <= path.length &&
          asked.every((part, at) => part === path[path.length - asked.length + at]!),
      )
      // two units of one name are told apart by where the role can be held at all
      const fitting = named.filter(([id]) => role.orgTypeIds.includes(kindOf.get(id)!))
      const ids = (fitting.length > 0 ? fitting : named).map(([id]) => id)
      found.set(key, ids)
      return ids
    }
    const times = yield* withDb(
      momentsOn(
        batch!.timezone,
        lines.flatMap(({ cells }) => writtenMoment(cells.until) ?? []),
      ),
    )

    const seen = new Set<string>()
    const judged = lines.map(({ line, cells }): Judged => {
      const person = people.get(cells.number.trim())
      const role = roles.get(plain(cells.role))
      const units = role === undefined ? [] : unitsCalled(cells.unit, role)
      const written = cells.until === '' ? null : writtenMoment(cells.until)
      const validUntil = written === null ? null : (times.get(written) ?? null)
      const given =
        role?.codes.every((code) => (BATCH_STAFF_CODES as readonly string[]).includes(code)) ??
        false
      const key = `${person?.id ?? ''}/${role?.id ?? ''}/${units[0] ?? ''}`
      const fault: ImportFault | null =
        person === undefined
          ? 'no-person'
          : cells.name !== '' && plain(cells.name) !== plain(person.name)
            ? 'other-name'
            : role === undefined
              ? 'no-role'
              : role.allActive || role.codes.length === 0 || !given
                ? 'beyond-batch'
                : role.refusal !== null && role.refusal !== 'org-type'
                  ? role.refusal
                  : units.length === 0
                    ? 'no-unit'
                    : units.length > 1
                      ? 'which-unit'
                      : cells.until !== '' && (validUntil === null || validUntil <= now)
                        ? 'bad-until'
                        : seen.has(key)
                          ? 'twice'
                          : null
      if (fault === null) seen.add(key)
      return {
        line,
        number: cells.number,
        name: person?.name ?? cells.name,
        role: role?.name ?? cells.role,
        unit: units.length === 1 ? (paths.get(units[0]!)?.at(-1) ?? cells.unit) : cells.unit,
        result: fault === null ? 'new' : 'fault',
        fault,
        userId: person?.id ?? null,
        unitId: units.length === 1 ? units[0]! : null,
        roleId: role?.id ?? null,
        validUntil,
        note: cells.note === '' ? null : cells.note.slice(0, 500),
      }
    })

    // and whether each of them can be given it there, and is not there already
    const standing = new Set(
      staff.holdings.flatMap((holding) =>
        reachesDown(staff, holding) &&
        (holding.validUntil === null || holding.validUntil > now) &&
        holding.codes.some((held) => held.standing.is === 'held')
          ? [`${holding.userId}/${holding.roleId}/${holding.orgNodeId!}`]
          : [],
      ),
    )
    const settled = new Map<Judged, Judged>()
    for (const roleId of new Set(judged.flatMap((row) => row.roleId ?? []))) {
      const rows = judged.filter((row) => row.roleId === roleId && row.fault === null)
      const verdicts = yield* rbac.judgeAssignments({
        tenantId,
        actor: as,
        roleId,
        pairs: rows.map((row) => ({ userId: row.userId!, orgNodeId: row.unitId! })),
      })
      rows.forEach((row, index) => {
        const refusal = verdicts[index]
        settled.set(
          row,
          standing.has(`${row.userId!}/${roleId}/${row.unitId!}`)
            ? { ...row, result: 'standing' }
            : refusal == null
              ? row
              : { ...row, result: 'fault', fault: refusal },
        )
      })
    }
    return judged.map((row) => settled.get(row) ?? row)
  })

  return {
    previewAppointmentImport: Effect.fn('Assessment.previewAppointmentImport')(
      function* (tenantId, batchId, file, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const staff = yield* readStaff(tenantId, batchId, as)
        const rows = yield* judge(tenantId, batchId, staff, file, as)
        return {
          rows: rows.map(({ line, number, name, role, unit, result, fault }) => ({
            line,
            number,
            name,
            role,
            unit,
            result,
            fault,
          })),
        }
      },
    ),

    importAppointments: Effect.fn('Assessment.importAppointments')(
      function* (tenantId, batchId, asked, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        return yield* withDb(
          transaction(
            Effect.gen(function* () {
              const locked = yield* lockManagedBatch(tenantId, batchId, as)
              if (locked.status === 'archived') return yield* new BatchReadOnly()
              const staff = yield* readStaff(tenantId, batchId, as)
              const rows = yield* judge(tenantId, batchId, staff, asked, as)
              if (!asked.skipFaults && rows.some(({ result }) => result === 'fault')) {
                return yield* new AccessInvalid({ reason: 'lines-wrong' })
              }
              const due = rows.filter(({ result }) => result === 'new')
              if (due.length === 0) return yield* new AccessInvalid({ reason: 'nothing-left' })
              const carried = new Map<string, readonly string[]>()
              for (const roleId of new Set(due.map((row) => row.roleId!))) {
                carried.set(roleId, yield* rbac.getRolePermissions(tenantId, roleId))
              }
              yield* appoint(
                tenantId,
                batchId,
                due.map(({ userId, unitId, roleId, validUntil, note }) => ({
                  userId: userId!,
                  unitId: unitId!,
                  roleId: roleId!,
                  codes: carried.get(roleId!)!,
                  validUntil,
                  note,
                })),
                as,
              )
              return { made: due.length, skipped: rows.length - due.length }
            }),
          ),
        ).pipe(Effect.catchTag('QueryFailed', (error) => Effect.die(error)))
      },
    ),

    appointmentTemplate: Effect.fn('Assessment.appointmentTemplate')(
      function* (tenantId, batchId, kind, locale, as) {
        yield* requireBatchAdministration(tenantId, batchId, as)
        const staff = yield* readStaff(tenantId, batchId, as)
        const roles = (yield* rbac.listRolesToGive({
          tenantId,
          actor: as,
          orgNodeIds: staff.units.map(({ id }) => id),
        })).filter(
          (role) =>
            role.refusal === null &&
            !role.allActive &&
            role.codes.length > 0 &&
            role.codes.every((code) => (BATCH_STAFF_CODES as readonly string[]).includes(code)),
        )
        const paths = unitPaths(staff)
        const said = (unitId: string) => (paths.get(unitId) ?? []).join(' / ')
        const nameOf = new Map(roles.map(({ id, name }) => [id, name]))
        const lines =
          kind === 'blank'
            ? []
            : staff.duties.toSorted(byNeed).flatMap(({ step, unitId }) => {
                const role = step.roleIds
                  .map((id) => nameOf.get(id))
                  .find((name) => name !== undefined)
                return unitId === null || !paths.has(unitId) || role === undefined
                  ? []
                  : [{ role, unit: said(unitId) }]
              })
        const number = yield* businessNoLabel(tenantId, locale)
        return yield* Effect.promise(() =>
          drawTemplate({
            title: say(m.access_sheetList, locale),
            headings: headingsIn(locale, number),
            choices: {
              title: say(m.access_sheetChoices, locale),
              roles: roles.map(({ name }) => name),
              units: staff.units.map(({ id }) => said(id)),
            },
            lines,
          }),
        )
      },
    ),
  }
}
