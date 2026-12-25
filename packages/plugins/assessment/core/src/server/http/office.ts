import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import type { OfficeAct } from '../../office/acts.ts'
import type { RecordLine } from '../../office/lines.ts'
import type { TargetPerson } from '../../office/targets.ts'
import type { RecordingAct } from '../../round-claims/claims-db.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { claimWire } from './round-claims.ts'
import { columnWire } from './wire.ts'

const iso = (ms: number) => new Date(ms).toISOString()

const recordWire = (record: RecordLine) => ({
  ...record,
  ...claimWire(record),
  recordedAt: iso(record.recordedAt),
  act: record.act === null ? null : { ...record.act, at: iso(record.act.at) },
})

const personWire = ({ held, ...person }: TargetPerson) => ({ ...person, has: held.onItem })

const actWire = <Act extends OfficeAct>(act: Act) => ({ ...act, at: iso(act.at) })

/** `record:<id>` or `import:<id>`, held to that shape by the contract */
const actOf = (said: string | undefined): RecordingAct | undefined => {
  if (said === undefined) return undefined
  const [by, id] = said.split(':') as [RecordingAct['by'], string]
  return { by, id }
}

export const officeHandlers = handlersOf({
  getOfficeContents: Effect.fn('assessment.getOfficeContents.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getOfficeContents(principal.tenantId, params.batchId, principal)
  }),

  countBesideRecords: Effect.fn('assessment.countBesideRecords.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.countBesideRecords(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
  }),

  listOfficeRecords: Effect.fn('assessment.listOfficeRecords.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listOfficeRecords(
      principal.tenantId,
      params.batchId,
      { ...query, act: actOf(query.act) },
      yield* requestLocale,
      principal,
    )
    return { ...page, items: page.items.map(recordWire), fields: page.fields.map(columnWire) }
  }),

  getOfficeRecord: Effect.fn('assessment.getOfficeRecord.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const record = yield* assessment.getOfficeRecord(
      principal.tenantId,
      params.batchId,
      params.entryId,
      principal,
    )
    return { record: recordWire(record) }
  }),

  listUnrecorded: Effect.fn('assessment.listUnrecorded.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listUnrecorded(
      principal.tenantId,
      params.batchId,
      { ...query, itemId: params.itemId },
      principal,
    )
    return { ...page, items: page.items.map(personWire) }
  }),

  listRevokedRecords: Effect.fn('assessment.listRevokedRecords.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listRevokedRecords(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return { ...page, items: page.items.map((row) => ({ ...row, at: iso(row.at) })) }
  }),

  listOfficeActs: Effect.fn('assessment.listOfficeActs.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listOfficeActs(
      principal.tenantId,
      params.batchId,
      query,
      principal,
    )
    return { ...page, items: page.items.map(actWire) }
  }),

  getOfficeAct: Effect.fn('assessment.getOfficeAct.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const act = yield* assessment.getOfficeAct(
      principal.tenantId,
      params.batchId,
      params.actId,
      yield* requestLocale,
      principal,
    )
    return { ...actWire(act), fields: act.fields.map(columnWire) }
  }),

  getRecordTargets: Effect.fn('assessment.getRecordTargets.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getRecordTargets(
      principal.tenantId,
      params.batchId,
      params.itemId,
      principal,
    )
  }),

  findRecordTargets: Effect.fn('assessment.findRecordTargets.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.findRecordTargets(
      principal.tenantId,
      params.batchId,
      params.itemId,
      query,
      principal,
    )
    return { ...found, people: found.people.map(personWire) }
  }),

  findRecordTargetsByNumber: Effect.fn('assessment.findRecordTargetsByNumber.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.findRecordTargetsByNumber(
      principal.tenantId,
      params.batchId,
      params.itemId,
      payload.numbers,
      principal,
    )
    return { ...found, people: found.people.map(personWire) }
  }),

  previewRecordTargets: Effect.fn('assessment.previewRecordTargets.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewRecordTargets(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  recordForPeople: Effect.fn('assessment.recordForPeople.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.recordForPeople(principal.tenantId, params.batchId, payload, principal)
  }),

  revokeRecords: Effect.fn('assessment.revokeRecords.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.revokeRecords(principal.tenantId, params.batchId, payload, principal)
  }),

  exportOfficeRecords: Effect.fn('assessment.exportOfficeRecords.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const bytes = yield* assessment.exportOfficeRecords(
      principal.tenantId,
      params.batchId,
      { ...payload, act: actOf(payload.act) },
      yield* requestLocale,
      principal,
    )
    return HttpServerResponse.uint8Array(bytes, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  }),
})
