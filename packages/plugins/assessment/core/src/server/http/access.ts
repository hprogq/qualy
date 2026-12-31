import { Effect } from 'effect'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { requestLocale } from '@qualy/api-kit/locale'
import { HttpServerResponse } from 'effect/http'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import { CurrentUser } from '@qualy/auth-contract/session'
import { listed } from '../../api/shared.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { parseInstant } from './wire.ts'

const pageOf = (query: {
  readonly page?: string | undefined
  readonly limit?: string | undefined
}) => ({ page: pageNumber(query.page), limit: pageSize(query.limit, DEFAULT_PAGE_SIZE) })

/** a list that is narrowed by nothing is not narrowed */
const some = <T extends string>(value: T | readonly T[] | undefined) =>
  value === undefined ? undefined : (listed(value) as T[])

/** a workbook for whoever asked for it, and for nobody's cache */
const workbook = (bytes: Uint8Array) =>
  HttpServerResponse.uint8Array(bytes, {
    contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
  })

/** when something runs out, as a form sends it; null is never */
const untilOf = (until: string | null) =>
  until === null ? Effect.succeed(null) : parseInstant(until)

export const accessHandlers = handlersOf({
  getAccess: Effect.fn('assessment.getAccess.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getAccess(principal.tenantId, params.batchId, query.unitId, principal)
  }),

  countAccess: Effect.fn('assessment.countAccess.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.countAccess(principal.tenantId, params.batchId, principal)
  }),

  listAccessPeople: Effect.fn('assessment.listAccessPeople.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { missing: _missing, ...page } = yield* assessment.listAccessPeople(
      principal.tenantId,
      params.batchId,
      {
        unitId: query.unitId,
        search: query.search,
        state: query.state,
        roleIds: some(query.roleIds),
        codes: some(query.codes),
        lasting: query.lasting,
      },
      pageOf(query),
      principal,
    )
    return page
  }),

  findAccessPeople: Effect.fn('assessment.findAccessPeople.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listAccessPeople(
      principal.tenantId,
      params.batchId,
      { numbers: payload.numbers, unitId: payload.unitId },
      pageOf({
        page: payload.page === undefined ? undefined : String(payload.page),
        limit: payload.limit === undefined ? undefined : String(payload.limit),
      }),
      principal,
    )
  }),

  getAccessPerson: Effect.fn('assessment.getAccessPerson.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getAccessPerson(
      principal.tenantId,
      params.batchId,
      params.userId,
      principal,
    )
  }),

  listAccessChanges: Effect.fn('assessment.listAccessChanges.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listAccessChanges(
      principal.tenantId,
      params.batchId,
      {
        unitId: query.unitId,
        search: query.search,
        state: query.state,
        kind: query.kind,
        roleIds: some(query.roleIds),
      },
      pageOf(query),
      principal,
    )
  }),

  previewAccessChanges: Effect.fn('assessment.previewAccessChanges.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewAccessChanges(
      principal.tenantId,
      params.batchId,
      { act: payload.act, changes: payload.changes },
      principal,
    )
  }),

  decideAccessChanges: Effect.fn('assessment.decideAccessChanges.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.decideAccessChanges(
      principal.tenantId,
      params.batchId,
      { act: payload.act, changes: payload.changes, reason: payload.reason },
      principal,
    )
  }),

  listTemporaryAccess: Effect.fn('assessment.listTemporaryAccess.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listTemporaryAccess(
      principal.tenantId,
      params.batchId,
      { unitId: query.unitId, search: query.search, state: query.state },
      pageOf(query),
      principal,
    )
  }),

  appointmentOptions: Effect.fn('assessment.appointmentOptions.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.appointmentOptions(principal.tenantId, params.batchId, principal)
  }),

  planAppointments: Effect.fn('assessment.planAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.planAppointments(
      principal.tenantId,
      params.batchId,
      {
        who: payload.who,
        roleId: payload.roleId,
        at: payload.at,
        validUntil: yield* untilOf(payload.until),
        note: payload.note,
        from: payload.from,
      },
      principal,
    )
  }),

  makeAppointments: Effect.fn('assessment.makeAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.makeAppointments(
      principal.tenantId,
      params.batchId,
      {
        who: payload.who,
        roleId: payload.roleId,
        at: payload.at,
        validUntil: yield* untilOf(payload.until),
        note: payload.note,
        from: payload.from,
      },
      principal,
    )
  }),

  extendAppointments: Effect.fn('assessment.extendAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.extendAppointments(
      principal.tenantId,
      params.batchId,
      { appointments: payload.appointments, validUntil: yield* untilOf(payload.until) },
      principal,
    )
  }),

  revokeAppointments: Effect.fn('assessment.revokeAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.revokeAppointments(
      principal.tenantId,
      params.batchId,
      payload,
      principal,
    )
  }),

  turnAccess: Effect.fn('assessment.turnAccess.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.turnAccess(principal.tenantId, params.batchId, payload, principal)
  }),

  previewTurn: Effect.fn('assessment.previewTurn.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewTurn(principal.tenantId, params.batchId, payload, principal)
  }),
  tellAppointments: Effect.fn('assessment.tellAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.tellAppointments(
      principal.tenantId,
      params.batchId,
      payload.appointments,
      principal,
    )
  }),

  listDuties: Effect.fn('assessment.listDuties.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listDuties(
      principal.tenantId,
      params.batchId,
      { unitId: query.unitId, search: query.search, standing: query.standing },
      pageOf(query),
      principal,
    )
  }),

  listVacancies: Effect.fn('assessment.listVacancies.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      steps: yield* assessment.listVacancies(principal.tenantId, params.batchId, principal),
    }
  }),

  getDuty: Effect.fn('assessment.getDuty.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getDuty(principal.tenantId, params.batchId, params.dutyId, principal)
  }),

  listAccessActs: Effect.fn('assessment.listAccessActs.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.listAccessActs(principal.tenantId, params.batchId, query, principal)
  }),

  getAccessAct: Effect.fn('assessment.getAccessAct.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getAccessAct(
      principal.tenantId,
      params.batchId,
      params.actId,
      principal,
    )
  }),

  previewAppointmentImport: Effect.fn('assessment.previewAppointmentImport.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.previewAppointmentImport(
      principal.tenantId,
      params.batchId,
      { filename: payload.filename, bytes: Buffer.from(payload.content, 'base64') },
      principal,
    )
  }),

  importAppointments: Effect.fn('assessment.importAppointments.handler')(function* ({
    params,
    payload,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.importAppointments(
      principal.tenantId,
      params.batchId,
      {
        filename: payload.filename,
        bytes: Buffer.from(payload.content, 'base64'),
        skipFaults: payload.skipFaults,
      },
      principal,
    )
  }),

  appointmentTemplate: Effect.fn('assessment.appointmentTemplate.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return workbook(
      yield* assessment.appointmentTemplate(
        principal.tenantId,
        params.batchId,
        query.kind,
        yield* requestLocale,
        principal,
      ),
    )
  }),

  exportAccess: Effect.fn('assessment.exportAccess.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return workbook(
      yield* assessment.exportAccess(
        principal.tenantId,
        params.batchId,
        payload,
        yield* requestLocale,
        principal,
      ),
    )
  }),
})
