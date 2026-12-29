import { Effect } from 'effect'
import { pageNumber, pageSize } from '@qualy/api-kit/schema'
import type { AttachmentMeta } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { courseEventsOf, latestRoundsOf } from '../entry/course-db.ts'
import { entryRevisionOf } from '../entry/db.ts'
import { identityPartsOf, type LinePart, lineOf, tellingPartsOf } from '../entry/identity.ts'
import { ReviewNotFound } from '../errors.ts'
import { revisionOf } from '../item/db.ts'
import type { ScoringRuntimeCatalog } from '../plugin.ts'
import { claimWorthsOf } from '../scoring/claim-worths.ts'
import { dieQuery } from '../server/context.ts'
import { instanceOf, type ReviewInstanceDetailRow } from './db.ts'
import type { ReviewDeps } from './deps.ts'
import { closenessOf } from './likeness.ts'
import {
  answeredAsksOf,
  filesOfClaims,
  type HandedFile,
  otherClaimsOf,
  type OtherClaimRow,
} from './others-db.ts'
import type { OtherOrder, OtherState } from './other-states.ts'
import type { ReviewStanding } from './standing.ts'
import { walkOf } from './walk.ts'

// The other claims of the person whose claim is being judged, for the reader
// to see whether one of them is the same activity handed in again. Read while
// the claim is theirs to judge, and never what was said of them (§32.122).

export interface OtherClaim {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  /** the round it was handed in in; null for the one this claim is in */
  readonly batch: { readonly id: string; readonly name: string } | null
  readonly name: readonly LinePart[]
  /** what tells it from another of the same name: a level, a place, a day */
  readonly telling: readonly LinePart[]
  readonly state: OtherState
  /** what it counts for by itself; null where it counts for nothing, or nobody can say now */
  readonly worth: string | null
  readonly done: number
  readonly total: number
  readonly submittedAt: number
  /** whether a file of the judged claim was handed in with this one, too */
  readonly sameFile: boolean
}

export interface OtherClaimPage {
  readonly items: readonly OtherClaim[]
  readonly page: number
  readonly pageSize: number
  /** how many there are for these words, and how many in all */
  readonly total: number
  readonly all: number
  /** the rounds they were handed in in, the latest first, and how many in each */
  readonly batches: readonly {
    readonly id: string
    readonly name: string
    readonly many: number
  }[]
  /** the files of the judged claim that were handed in with another, and with which */
  readonly shared: readonly { readonly attachmentId: string; readonly entryId: string }[]
}

export interface OtherFiling extends OtherClaim {
  readonly form: { readonly itemType: string; readonly formConfig: unknown }
  readonly payload: unknown
  readonly note: string | null
  /** what was handed in when more was asked for, a piece to each thing asked */
  readonly later: readonly {
    readonly label: string
    /** what was written; null where files were asked for */
    readonly text: string | null
    readonly files: readonly string[]
  }[]
  readonly files: readonly (HandedFile & {
    /** whether the judged claim came with the same file */
    readonly same: boolean
  })[]
}

export interface OtherMethods {
  /**
   * Some of the other claims, by their ids, as far as this reader may see
   * them: for whoever has something to say of one beside the judged claim.
   */
  readonly otherClaims: (
    tenantId: string,
    instanceId: string,
    entryIds: readonly string[],
    as: Principal,
  ) => Effect.Effect<ReadonlyMap<string, OtherClaim>, ReviewNotFound, ScoringRuntimeCatalog>
  readonly listOtherClaims: (
    tenantId: string,
    instanceId: string,
    request: {
      readonly page?: string | undefined
      readonly limit?: string | undefined
      readonly search?: string | undefined
      readonly order?: OtherOrder | undefined
      /** only those of one round */
      readonly batchId?: string | undefined
    },
    as: Principal,
  ) => Effect.Effect<OtherClaimPage, ReviewNotFound, ScoringRuntimeCatalog>
  readonly getOtherClaim: (
    tenantId: string,
    instanceId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<OtherFiling, ReviewNotFound, ScoringRuntimeCatalog>
  /** the files that may be opened with it, for whoever may read it */
  readonly otherClaimFiles: (
    tenantId: string,
    instanceId: string,
    entryId: string,
    as: Principal,
  ) => Effect.Effect<readonly string[], ReviewNotFound>
}

/** how many a page of them holds, unless somebody says */
const PAGE = 30

/** the most of what tells two apart one line has room for */
const TELLING = 3

/** what makes two stored files one: what they hold and how much of it, whatever they are called */
const contentOf = (meta: AttachmentMeta) =>
  `${meta.integrityAlgorithm}:${meta.integrityValue}:${meta.size}`

const answersOf = (row: Pick<OtherClaimRow, 'payload' | 'formConfig'>): readonly string[] => {
  const fields = (row.formConfig as { fields?: unknown } | null | undefined)?.fields
  const payload = (row.payload ?? {}) as Record<string, unknown>
  return (Array.isArray(fields) ? fields : []).flatMap((field: unknown) => {
    const { key, type, options } = field as {
      key?: string
      type?: string
      options?: readonly { value?: string; label?: string }[]
    }
    const said = key === undefined ? undefined : payload[key]
    if (type === 'attachment' || type === 'boolean') return []
    if (typeof said === 'number') return [String(said)]
    if (typeof said !== 'string' || said.trim() === '') return []
    return [
      type === 'choice'
        ? (options?.find((option) => option.value === said)?.label ?? said)
        : said.trim(),
    ]
  })
}

export const makeOtherMethods = (deps: ReviewDeps, { mayRead }: ReviewStanding): OtherMethods => {
  const { withDb } = deps

  /** what the judged claim says of itself, to put the others in order by */
  const judgedWords = Effect.fnUntraced(function* (tenantId: string, row: ReviewInstanceDetailRow) {
    const revision = yield* entryRevisionOf(tenantId, row.revisionId)
    const form = yield* revisionOf(tenantId, row.itemRevisionId)
    const claim = {
      payload: revision?.payload,
      formConfig: form?.formConfig,
      displayConfig: form?.displayConfig,
    }
    return {
      name: identityPartsOf(claim)[0]?.value ?? row.itemTitle,
      said: [row.itemTitle, ...answersOf(claim)],
    }
  })

  /**
   * The round, and how far its reader may look around it: whoever judges it
   * sees everything this person handed in, in earlier rounds too; whoever
   * runs the round sees what is in it, as they do everywhere else.
   */
  const reach = Effect.fnUntraced(function* (tenantId: string, instanceId: string, as: Principal) {
    const row = yield* dieQuery(withDb(instanceOf(tenantId, instanceId)))
    if (row === null || row.subjectUserId === as.userId) return yield* new ReviewNotFound()
    if (yield* dieQuery(withDb(mayRead(tenantId, row, as)))) return { row, batchId: undefined }
    if (yield* deps.rosterReach(as, tenantId, row.batchId)) return { row, batchId: row.batchId }
    return yield* new ReviewNotFound()
  })

  const claimsBeside = (
    tenantId: string,
    { row, batchId }: { row: ReviewInstanceDetailRow; batchId: string | undefined },
    entryId?: string,
  ) =>
    otherClaimsOf({
      tenantId,
      userId: row.subjectUserId,
      besides: row.entryId,
      // the others are none of the business of whoever only runs this one
      batchIds: batchId === undefined ? undefined : [batchId],
      entryId,
    })

  /** which files of the judged claim are also among these claims', by what the files hold */
  const sharedWith = Effect.fnUntraced(function* (
    tenantId: string,
    row: ReviewInstanceDetailRow,
    claims: readonly OtherClaimRow[],
  ) {
    const files = yield* filesOfClaims(tenantId, [row, ...claims])
    const metadata = yield* deps.storage.metadataMany({
      tenantId,
      attachmentIds: [
        ...new Set([...files.values()].flat().map(({ attachmentId }) => attachmentId)),
      ],
    })
    const contents = new Map(metadata.map((meta) => [meta.id, contentOf(meta)]))
    const own = new Map(
      (files.get(row.entryId) ?? []).flatMap(({ attachmentId }) => {
        const content = contents.get(attachmentId)
        return content === undefined ? [] : [[content, attachmentId] as const]
      }),
    )
    return {
      files,
      /** the judged claim's own copy of a file, where it has one */
      ownOf: (attachmentId: string) => own.get(contents.get(attachmentId) ?? ''),
    }
  })

  const said = Effect.fnUntraced(function* (
    tenantId: string,
    row: ReviewInstanceDetailRow,
    claims: readonly OtherClaimRow[],
    sameFile: (entryId: string) => boolean,
  ) {
    const ids = claims.map(({ entryId }) => entryId)
    const rounds = yield* latestRoundsOf({ tenantId, entryIds: ids })
    const events = yield* courseEventsOf(
      tenantId,
      rounds.map(({ id }) => id),
    )
    const walks = new Map(
      rounds.map((round) => [
        round.entryId,
        walkOf({ ...round, events: events.get(round.id) ?? [] }).steps,
      ]),
    )
    const worths = yield* claimWorthsOf(tenantId, ids)
    return claims.map((claim): OtherClaim => {
      const steps = walks.get(claim.entryId) ?? []
      return {
        entryId: claim.entryId,
        itemId: claim.itemId,
        itemTitle: claim.itemTitle,
        batch: claim.batchId === row.batchId ? null : { id: claim.batchId, name: claim.batchName },
        name: lineOf(identityPartsOf(claim)),
        telling: tellingPartsOf(claim, TELLING),
        state: claim.state,
        worth: worths.get(claim.entryId) ?? null,
        done: steps.filter((step) => step.state === 'done').length,
        total: steps.length,
        submittedAt: claim.submittedAt,
        sameFile: sameFile(claim.entryId),
      }
    })
  })

  const otherClaims: OtherMethods['otherClaims'] = Effect.fn('Assessment.otherClaims')(
    function* (tenantId, instanceId, entryIds, as) {
      if (entryIds.length === 0) return new Map()
      const reading = yield* reach(tenantId, instanceId, as)
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const claims = (yield* claimsBeside(tenantId, reading)).filter(({ entryId }) =>
              entryIds.includes(entryId),
            )
            const { files, ownOf } = yield* sharedWith(tenantId, reading.row, claims)
            const lines = yield* said(tenantId, reading.row, claims, (entryId) =>
              (files.get(entryId) ?? []).some(({ attachmentId }) => ownOf(attachmentId)),
            )
            return new Map(lines.map((line) => [line.entryId, line]))
          }),
        ),
      )
    },
  )

  const listOtherClaims: OtherMethods['listOtherClaims'] = Effect.fn('Assessment.listOtherClaims')(
    function* (tenantId, instanceId, request, as) {
      const reading = yield* reach(tenantId, instanceId, as)
      const { row } = reading
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const claims = yield* claimsBeside(tenantId, reading)
            const { files, ownOf } = yield* sharedWith(tenantId, row, claims)
            const shared = claims.flatMap(({ entryId }) =>
              (files.get(entryId) ?? []).flatMap((file) => {
                const attachmentId = ownOf(file.attachmentId)
                return attachmentId === undefined ? [] : [{ attachmentId, entryId }]
              }),
            )
            const same = new Set(shared.map(({ entryId }) => entryId))
            const wordsOf = (claim: OtherClaimRow) => [claim.itemTitle, ...answersOf(claim)]
            const sought = (request.search ?? '').trim().toLowerCase()
            const within =
              request.batchId === undefined
                ? claims
                : claims.filter(({ batchId }) => batchId === request.batchId)
            const batches = new Map<string, { id: string; name: string; many: number }>()
            for (const { batchId: id, batchName: name } of claims)
              batches.set(id, { id, name, many: (batches.get(id)?.many ?? 0) + 1 })
            const found =
              sought === ''
                ? within
                : within.filter((claim) =>
                    [...wordsOf(claim), claim.batchName].some((text) =>
                      text.toLowerCase().includes(sought),
                    ),
                  )
            const judged = yield* judgedWords(tenantId, row)
            const near = closenessOf(judged, claims.map(wordsOf))
            const closeness = new Map(claims.map(({ entryId }, at) => [entryId, near[at]!]))
            // they come the latest first, and stay so among those equally close
            const ordered =
              request.order === 'latest'
                ? found
                : found.toSorted(
                    (a, b) =>
                      Number(same.has(b.entryId)) - Number(same.has(a.entryId)) ||
                      closeness.get(b.entryId)! - closeness.get(a.entryId)!,
                  )
            const limit = pageSize(request.limit, PAGE)
            const page = pageNumber(request.page)
            return {
              items: yield* said(
                tenantId,
                row,
                ordered.slice((page - 1) * limit, page * limit),
                (entryId) => same.has(entryId),
              ),
              page,
              pageSize: limit,
              total: ordered.length,
              all: claims.length,
              batches: [...batches.values()],
              shared,
            }
          }),
        ),
      )
    },
  )

  const getOtherClaim: OtherMethods['getOtherClaim'] = Effect.fn('Assessment.getOtherClaim')(
    function* (tenantId, instanceId, entryId, as) {
      const reading = yield* reach(tenantId, instanceId, as)
      const { row } = reading
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const claim = (yield* claimsBeside(tenantId, reading, entryId))[0]
            if (claim === undefined) return yield* new ReviewNotFound()
            const { files, ownOf } = yield* sharedWith(tenantId, row, [claim])
            const handed = (files.get(entryId) ?? []).map((file) => ({
              ...file,
              same: ownOf(file.attachmentId) !== undefined,
            }))
            const later = (yield* answeredAsksOf(tenantId, entryId)).flatMap(
              ({ requirements, payload }) =>
                requirements.map(({ key, label, kind }) => {
                  const given = ((payload ?? {}) as Record<string, unknown>)[key]
                  return {
                    label,
                    text: kind === 'text' ? (typeof given === 'string' ? given : '') : null,
                    files: Array.isArray(given) ? given.map(String) : [],
                  }
                }),
            )
            const [line] = yield* said(tenantId, row, [claim], () => handed.some((f) => f.same))
            return {
              ...line!,
              form: { itemType: claim.itemType, formConfig: claim.formConfig },
              payload: claim.payload,
              note: claim.note,
              later,
              files: handed,
            }
          }),
        ),
      )
    },
  )

  const otherClaimFiles: OtherMethods['otherClaimFiles'] = Effect.fn('Assessment.otherClaimFiles')(
    function* (tenantId, instanceId, entryId, as) {
      const reading = yield* reach(tenantId, instanceId, as)
      return yield* dieQuery(
        withDb(
          Effect.gen(function* () {
            const claims = yield* claimsBeside(tenantId, reading, entryId)
            const files = yield* filesOfClaims(tenantId, claims)
            return [...files.values()].flat().map(({ attachmentId }) => attachmentId)
          }),
        ),
      )
    },
  )

  return { otherClaims, listOtherClaims, getOtherClaim, otherClaimFiles }
}
