import { Effect } from 'effect'
import { HttpServerResponse } from 'effect/http'
import { requestLocale } from '@qualy/api-kit/locale'
import { CurrentUser } from '@qualy/auth-contract/session'
import { listed } from '../../api/shared.ts'
import type { FindingsOf, FoundLine } from '../../round-claims/checking.ts'
import type { ClaimLine } from '../../round-claims/lines.ts'
import { Assessment } from '../index.ts'
import { handlersOf } from './handler.ts'
import { columnWire, isoOf, parseInstant } from './wire.ts'

export const claimWire = (claim: ClaimLine) => ({
  ...claim,
  filedAt: new Date(claim.filedAt).toISOString(),
  dueAt: isoOf(claim.dueAt),
  decidedAt: isoOf(claim.decidedAt),
  waitingSince: isoOf(claim.waitingSince),
})

const foundWire = ({ filedAt, determinedAt, ...claim }: FoundLine) => ({
  ...claim,
  filedAt: new Date(filedAt).toISOString(),
  determinedAt: isoOf(determinedAt),
})

/** how many are asked for; what is no number asks for as many as usual */
const countOf = (said: string | undefined): number | undefined => {
  const many = Number(said)
  return Number.isInteger(many) && many > 0 ? many : undefined
}

const findingsWire = (findings: FindingsOf | null) =>
  findings === null
    ? null
    : {
        many: findings.many,
        open: findings.open,
        items: findings.items.map((finding) => ({
          ...finding,
          claims: finding.claims.map(foundWire),
          checked:
            finding.checked === null
              ? null
              : { ...finding.checked, at: new Date(finding.checked.at).toISOString() },
        })),
      }

export const roundClaimHandlers = handlersOf({
  getClaimContents: Effect.fn('assessment.getClaimContents.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getClaimContents(
      principal.tenantId,
      params.batchId,
      { people: listed(query.people) },
      principal,
    )
  }),

  listClaims: Effect.fn('assessment.listClaims.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const page = yield* assessment.listClaims(
      principal.tenantId,
      params.batchId,
      { ...query, people: listed(query.people) },
      yield* requestLocale,
      principal,
    )
    return {
      ...page,
      items: page.items.map(claimWire),
      fields: page.fields.map(columnWire),
    }
  }),

  getClaim: Effect.fn('assessment.getClaim.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const claim = yield* assessment.getClaim(
      principal.tenantId,
      params.batchId,
      params.entryId,
      principal,
    )
    return { claim: claimWire(claim) }
  }),

  returnClaims: Effect.fn('assessment.returnClaims.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      results: yield* assessment.returnClaims(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      ),
    }
  }),

  reopenClaims: Effect.fn('assessment.reopenClaims.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return {
      results: yield* assessment.reopenClaims(
        principal.tenantId,
        params.batchId,
        payload,
        principal,
      ),
    }
  }),

  exportClaims: Effect.fn('assessment.exportClaims.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { since } = payload
    const bytes = yield* assessment.exportClaims(
      principal.tenantId,
      params.batchId,
      { ...payload, since: since === undefined ? undefined : yield* parseInstant(since) },
      yield* requestLocale,
      principal,
    )
    return HttpServerResponse.uint8Array(bytes, {
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      headers: { 'x-content-type-options': 'nosniff', 'cache-control': 'private, no-store' },
    })
  }),

  findClaimants: Effect.fn('assessment.findClaimants.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.findClaimants(
      principal.tenantId,
      params.batchId,
      { ...query, people: listed(query.people) },
      principal,
    )
  }),

  listRoundActs: Effect.fn('assessment.listRoundActs.handler')(function* ({ params, query }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const { since, ...asked } = query
    const page = yield* assessment.listRoundActs(
      principal.tenantId,
      params.batchId,
      {
        ...asked,
        people: listed(query.people),
        ...(since === undefined ? {} : { since: yield* parseInstant(since) }),
      },
      yield* requestLocale,
      principal,
    )
    return {
      ...page,
      items: page.items.map((act) => ({ ...act, at: new Date(act.at).toISOString() })),
      // what was done is told whole, whichever question it was about
      fields: [],
    }
  }),

  getRoundFindings: Effect.fn('assessment.getRoundFindings.handler')(function* ({ params }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    return yield* assessment.getRoundFindings(
      principal.tenantId,
      params.batchId,
      yield* requestLocale,
      principal,
    )
  }),

  getQuestionFindings: Effect.fn('assessment.getQuestionFindings.handler')(function* ({
    params,
    query,
  }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    const found = yield* assessment.getQuestionFindings(
      principal.tenantId,
      params.batchId,
      params.itemId,
      {
        ...{ on: query.on, by: query.by?.split(',') },
        ...{ people: listed(query.people), limit: countOf(query.limit) },
      },
      yield* requestLocale,
      principal,
    )
    return {
      ...found,
      by: found.by.map(columnWire),
      on: found.on.map(columnWire),
      differ: findingsWire(found.differ),
      again: findingsWire(found.again),
      files: findingsWire(found.files),
      moved: found.moved?.map((one) => ({ ...one, claims: one.claims.map(foundWire) })) ?? null,
    }
  }),

  checkFinding: Effect.fn('assessment.checkFinding.handler')(function* ({ params, payload }) {
    const assessment = yield* Assessment
    const principal = yield* CurrentUser
    yield* assessment.checkFinding(
      principal.tenantId,
      params.batchId,
      payload,
      yield* requestLocale,
      principal,
    )
    return { ok: true } as const
  }),
})
