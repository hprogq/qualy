import { Effect } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { transaction, type QueryFailed } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import type { Storage } from '@qualy/plugin-storage/server'
import { oneBatch } from '../batch/db.ts'
import type { FieldColumn } from '../claims-table/columns.ts'
import { type QuestionColumns, questionColumnsIn } from '../claims-table/versions-db.ts'
import type { LinePart } from '../entry/identity.ts'
import { BatchNotFound, BatchReadOnly, FindingChanged, ItemNotFound } from '../errors.ts'
import { dieQuery } from '../server/context.ts'
import type { ClaimScope } from './claims-db.ts'
import type { FindingKind } from './finding-kinds.ts'
import {
  checkedIn,
  claimsBesideAnother,
  claimsMoved,
  claimsNamedAlike,
  filesHandedIn,
  noteChecked,
  type Pair,
  uncheck,
} from './findings-db.ts'
import {
  checkOf,
  comparable,
  determinedDifferently,
  filedAgain,
  type Finding,
  handedInTwice,
  pairOf,
  raisedByItself,
  usualPair,
} from './findings.ts'
import { foundClaimRows, type FoundClaimRow } from './found-claims-db.ts'
import type { RoundClaimsDeps } from './asking.ts'

// What is worth another look in a round, over all its questions at once or in
// one of them, and somebody noting that they have looked.

export interface CheckingDeps extends RoundClaimsDeps {
  readonly storage: Pick<typeof Storage.Service, 'alike' | 'metadataMany'>
}

/** how much there is to look at of one kind on a question, with a few of them by name */
export interface FoundOn {
  readonly itemId: string
  readonly many: number
  readonly names: readonly string[]
}

export interface RoundFindings {
  readonly differ: readonly FoundOn[]
  readonly again: readonly FoundOn[]
  readonly files: readonly FoundOn[]
  readonly moved: readonly FoundOn[]
  /** how many files are handed in with several claims, each counted once whichever questions they are on */
  readonly sharedFiles: number
}

/** a claim something was found in */
export interface FoundLine {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  readonly status: string
  readonly participantId: string
  readonly participantName: string
  readonly unitName: string | null
  readonly name: readonly LinePart[]
  readonly filedAt: number
  /** what it says in the field that is compared, and what was filed there where that is something else */
  readonly said: string | null
  readonly was: string | null
  readonly why: string | null
  readonly byName: string | null
  readonly determinedAt: number | null
}

export interface FindingView {
  readonly key: string
  readonly stamp: string
  /** the words the claims say alike, or the file's name */
  readonly name: string
  readonly values: readonly { readonly said: string; readonly many: number }[]
  readonly many: number
  readonly people: number
  /** the claims to look at: where determinations differ, the ones that are not as most are */
  readonly claims: readonly FoundLine[]
  /** how many more of those there are than are listed */
  readonly more: number
  readonly checked: { readonly at: number; readonly byName: string | null } | null
}

export interface FindingsOf {
  /** the largest first; the ones looked at already after those that were not */
  readonly items: readonly FindingView[]
  readonly many: number
}

export interface QuestionFindings {
  /** what claims are laid together by and compared in, and what may be chosen for either */
  readonly pair: { readonly by: string; readonly on: string } | null
  readonly by: readonly FieldColumn[]
  readonly on: readonly FieldColumn[]
  /** how many names more than one claim has; null where nothing can be compared */
  readonly compared: number | null
  /** how many of those names were determined differently, raised by itself or not */
  readonly differing: number | null
  /** claims are only raised by themselves where most names agree; chosen fields always show what they find */
  readonly differ: FindingsOf | null
  readonly again: FindingsOf | null
  readonly files: FindingsOf | null
  /** the claims determined as something else than was filed, field by field */
  readonly moved:
    | readonly {
        readonly column: string
        readonly many: number
        readonly claims: readonly FoundLine[]
      }[]
    | null
  /** each claim counted once */
  readonly movedClaims: number
}

export interface FindingsRequest {
  readonly by?: string | undefined
  readonly on?: string | undefined
  readonly people?: readonly string[] | undefined
}

export interface CheckingMethods {
  readonly getRoundFindings: (
    tenantId: string,
    batchId: string,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<RoundFindings, BatchNotFound | AccessDenied>
  readonly getQuestionFindings: (
    tenantId: string,
    batchId: string,
    itemId: string,
    request: FindingsRequest,
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<QuestionFindings, BatchNotFound | ItemNotFound | AccessDenied>
  /** notes that somebody has looked at a finding as they saw it, or takes the note back */
  readonly checkFinding: (
    tenantId: string,
    batchId: string,
    input: {
      readonly itemId: string
      readonly kind: FindingKind
      readonly finding: string
      readonly stamp: string
      readonly by?: string | undefined
      readonly on?: string | undefined
      readonly checked: boolean
    },
    locale: SupportedLocale,
    as: Principal,
  ) => Effect.Effect<
    void,
    BatchNotFound | BatchReadOnly | ItemNotFound | AccessDenied | FindingChanged
  >
}

/** as many findings of a kind as a page lists, and as many claims under one */
const LISTED = 100
const CLAIMS = 50
/** a few by name, where only how many there are is told */
const NAMED = 4

/** what a claim says in a column, by the versions it was filed and determined under */
const saidIn = (field: FieldColumn, claim: FoundClaimRow) => {
  const at = (kept: 'held' | 'judged', revisionId: string | undefined) =>
    field[kept].find((one) => one.revisionId === revisionId)?.at
  const text = (record: unknown, key: string | undefined): string | null => {
    const value = key === undefined ? null : (record as Record<string, unknown> | null)?.[key]
    return value === null || value === undefined || value === '' || typeof value === 'object'
      ? null
      : String(value).trim()
  }
  const filed = text(claim.payload, at('held', claim.revisionId))
  const now = text(claim.determined?.values, at('judged', claim.determined?.revisionId))
  const same =
    filed === now ||
    (field.kind === 'number' && filed !== null && now !== null && Number(filed) === Number(now))
  return { said: now ?? filed, was: now === null || same ? null : filed }
}

export const makeChecking = (deps: CheckingDeps): CheckingMethods => {
  const { withDb, storage } = deps

  /** the round, for a reader who may read claims in it at all, and whose they read */
  const readerOf = Effect.fnUntraced(function* (tenantId: string, batchId: string, as: Principal) {
    const batch = yield* dieQuery(withDb(oneBatch(tenantId, batchId)))
    if (batch === null) return yield* new BatchNotFound()
    return { batch, reach: yield* deps.wholeReadingOf(tenantId, batchId, as) }
  })

  const wholeScope = (
    tenantId: string,
    batchId: string,
    reach: ClaimScope['reach'],
  ): ClaimScope => ({ tenantId, batchId, reach, itemId: null, people: [], search: '' })

  /** what is raised by itself in every question of the round */
  const filesOf = (scope: ClaimScope) =>
    Effect.gen(function* () {
      const files = yield* filesHandedIn(scope)
      const shared = yield* storage.alike({
        tenantId: scope.tenantId,
        attachmentIds: [...new Set(files.map(({ attachmentId }) => attachmentId))],
      })
      return handedInTwice(files, shared)
    })

  const fileNames = (tenantId: string, findings: readonly Finding[]) =>
    Effect.gen(function* () {
      const ids = findings.flatMap(({ attachmentId }) =>
        attachmentId === null ? [] : [attachmentId],
      )
      const held =
        ids.length === 0 ? [] : yield* storage.metadataMany({ tenantId, attachmentIds: ids })
      return new Map(held.map(({ id, filename }) => [id, filename]))
    })

  const getRoundFindings: CheckingMethods['getRoundFindings'] = Effect.fn(
    'Assessment.getRoundFindings',
  )(function* (tenantId, batchId, locale, as) {
    const { reach } = yield* readerOf(tenantId, batchId, as)
    const scope = wholeScope(tenantId, batchId, reach)
    return yield* dieQuery(
      withDb(
        Effect.gen(function* () {
          const questions = yield* questionColumnsIn(tenantId, batchId, null, locale)
          const byItem = new Map(questions.map((question) => [question.itemId, question]))
          const checked = yield* checkedIn(tenantId, batchId)
          const isOpen = (finding: Finding) => checkOf(finding, checked) === null
          const pairs = questions.flatMap((question): [string, Pair][] => {
            const pair = usualPair(question)
            return pair === null ? [] : [[question.itemId, pair]]
          })
          const alike = yield* claimsNamedAlike(
            scope,
            pairs.map(([, pair]) => pair),
          )
          const differing = new Map(
            pairs.flatMap(([itemId, pair]) => {
              const groups = alike.filter((group) => group.itemId === itemId)
              const found = determinedDifferently(itemId, pair, groups)
              return raisedByItself(groups.length, found.length)
                ? [[itemId, found.filter(isOpen)] as const]
                : []
            }),
          )
          const again = filedAgain(yield* claimsBesideAnother(scope), byItem).filter(isOpen)
          const files = (yield* filesOf(scope)).filter(isOpen)
          const moved = (yield* claimsMoved(scope, questions, NAMED)).filter(
            ({ column }) => column === null,
          )
          const named = yield* foundClaimRows(tenantId, [
            ...new Set([
              ...questions.flatMap(({ itemId }) =>
                again
                  .filter(({ itemIds }) => itemIds.includes(itemId))
                  .slice(0, NAMED)
                  .map(({ claims }) => claims[0]!.id),
              ),
              ...moved.flatMap(({ claimIds }) => claimIds),
            ]),
          ])
          const filename = yield* fileNames(tenantId, files)
          const on = (
            findingsOf: (itemId: string) => readonly Finding[],
            nameOf: (finding: Finding) => string | undefined,
          ) =>
            questions.flatMap(({ itemId }): readonly FoundOn[] => {
              const found = findingsOf(itemId)
              const names = new Set(found.flatMap((finding) => nameOf(finding) ?? []))
              return found.length === 0
                ? []
                : [{ itemId, many: found.length, names: [...names].slice(0, NAMED) }]
            })
          const touching = (findings: readonly Finding[]) => (itemId: string) =>
            findings.filter(({ itemIds }) => itemIds.includes(itemId))
          return {
            differ: on(
              (itemId) => differing.get(itemId) ?? [],
              ({ name }) => name ?? undefined,
            ),
            again: on(touching(again), ({ claims }) => named.get(claims[0]!.id)?.participantName),
            files: on(touching(files), ({ attachmentId }) => filename.get(attachmentId ?? '')),
            moved: questions.flatMap(({ itemId }): readonly FoundOn[] => {
              const here = moved.find((one) => one.itemId === itemId)
              return here === undefined
                ? []
                : [
                    {
                      itemId,
                      many: here.many,
                      names: [
                        ...new Set(
                          here.claimIds.flatMap((id) => named.get(id)?.name[0]?.value ?? []),
                        ),
                      ],
                    },
                  ]
            }),
            sharedFiles: files.length,
          }
        }),
      ),
    )
  })

  /** what is found in one question, whoever's claims are looked at */
  const foundIn = (
    scope: ClaimScope,
    question: QuestionColumns,
    request: Pick<FindingsRequest, 'by' | 'on'>,
  ) =>
    Effect.gen(function* () {
      const { itemId } = question
      const here = { ...scope, itemId }
      const pair = pairOf(question, request)
      const chosen = request.by !== undefined || request.on !== undefined
      const alike = pair === null ? [] : yield* claimsNamedAlike(here, [pair])
      const differing = pair === null ? [] : determinedDifferently(itemId, pair, alike)
      return {
        pair,
        compared: pair === null ? null : alike.length,
        differing: pair === null ? null : differing.length,
        differ:
          pair === null || !(chosen || raisedByItself(alike.length, differing.length))
            ? []
            : differing,
        again: filedAgain(yield* claimsBesideAnother(here), new Map([[itemId, question]])),
        // a file may be handed in here and with a claim on another question
        files: (yield* filesOf(scope)).filter(({ itemIds }) => itemIds.includes(itemId)),
      }
    })

  const oneQuestion = (
    tenantId: string,
    batchId: string,
    itemId: string,
    locale: SupportedLocale,
  ) =>
    Effect.gen(function* () {
      const [question] = yield* questionColumnsIn(tenantId, batchId, itemId, locale)
      return question ?? (yield* new ItemNotFound())
    })

  const getQuestionFindings: CheckingMethods['getQuestionFindings'] = Effect.fn(
    'Assessment.getQuestionFindings',
  )(function* (tenantId, batchId, itemId, request, locale, as) {
    const { reach } = yield* readerOf(tenantId, batchId, as)
    const people = request.people ?? []
    const scope = wholeScope(tenantId, batchId, reach)
    return yield* dieQuery(
      withDb(
        Effect.gen(function* () {
          const question = yield* oneQuestion(tenantId, batchId, itemId, locale)
          const { fields } = question
          const found = yield* foundIn(scope, question, request)
          const checked = yield* checkedIn(tenantId, batchId)
          const moved = yield* claimsMoved({ ...scope, itemId, people }, [question], CLAIMS)
          const { by, on } = comparable(fields)
          const everything = [found.differ, found.again, found.files]
          // whose claims are in what was found decides which of it concerns
          // the people asked about
          const rows = yield* foundClaimRows(tenantId, [
            ...new Set([
              ...everything.flatMap((findings) =>
                findings.flatMap(({ claims }) => claims.map(({ id }) => id)),
              ),
              ...moved.flatMap(({ claimIds }) => claimIds),
            ]),
          ])
          const concerns = ({ claims }: Finding) =>
            people.length === 0 ||
            claims.some(({ id }) => people.includes(rows.get(id)?.participantId ?? ''))
          const filename = yield* fileNames(tenantId, found.files)
          const line = (id: string, field: FieldColumn | null): readonly FoundLine[] => {
            const row = rows.get(id)
            if (row === undefined) return []
            const { payload: _, revisionId: __, determined, participantUserId, ...claim } = row
            return [
              {
                ...claim,
                ...(field === null ? { said: null, was: null } : saidIn(field, row)),
                why: determined?.why ?? null,
                // whoever judged a claim of the reader's own is not theirs to be told here
                byName: participantUserId === as.userId ? null : (determined?.byName ?? null),
                determinedAt: determined?.at ?? null,
              },
            ]
          }
          const view = (finding: Finding): FindingView => {
            const [most, ...others] = finding.values
            const listed = most === undefined ? finding.claims : others.flatMap((one) => one.claims)
            const note = checkOf(finding, checked)
            return {
              key: finding.key,
              stamp: finding.stamp,
              name: finding.name ?? filename.get(finding.attachmentId ?? '') ?? '',
              values: finding.values.map(({ said, claims }) => ({ said, many: claims.length })),
              many: finding.claims.length,
              people: new Set(finding.claims.map(({ id }) => rows.get(id)?.participantId)).size,
              claims: listed
                .slice(0, CLAIMS)
                .flatMap(({ id }) =>
                  line(id, finding.kind === 'differ' ? (found.pair?.on ?? null) : null),
                ),
              more: Math.max(0, listed.length - CLAIMS),
              checked: note === null ? null : { at: note.checkedAt, byName: note.byName },
            }
          }
          const views = (findings: readonly Finding[]): FindingsOf => {
            const concerned = findings.filter(concerns).map(view)
            return {
              items: [
                ...concerned.filter((one) => one.checked === null),
                ...concerned.filter((one) => one.checked !== null),
              ].slice(0, LISTED),
              many: concerned.length,
            }
          }
          const files = fields.some(({ kind }) => kind === 'files')
          return {
            pair: found.pair === null ? null : { by: found.pair.by.key, on: found.pair.on.key },
            by,
            on,
            compared: found.compared,
            differing: found.differing,
            differ: found.pair === null ? null : views(found.differ),
            again: views(found.again),
            files: files ? views(found.files) : null,
            moved:
              on.length === 0
                ? null
                : on.flatMap((field) => {
                    const here = moved.find(({ column }) => column === field.key)
                    return here === undefined
                      ? []
                      : [
                          {
                            column: field.key,
                            many: here.many,
                            claims: here.claimIds.flatMap((id) => line(id, field)),
                          },
                        ]
                  }),
            movedClaims: moved.find(({ column }) => column === null)?.many ?? 0,
          }
        }),
      ),
    )
  })

  const checkFinding: CheckingMethods['checkFinding'] = Effect.fn('Assessment.checkFinding')(
    function* (tenantId, batchId, input, locale, as) {
      return yield* withDb(
        transaction(
          Effect.gen(function* () {
            const batch = yield* oneBatch(tenantId, batchId)
            if (batch === null) return yield* new BatchNotFound()
            // what is noted is noted for everybody who answers for the round,
            // so it is theirs to note who run it
            yield* deps.requireRosterReach(as, tenantId, batchId)
            if (batch.status === 'archived') return yield* new BatchReadOnly()
            const { kind, finding: key } = input
            if (!input.checked) {
              yield* uncheck({ tenantId, batchId, kind, finding: key })
              return
            }
            // worked out again rather than believed: only what somebody saw
            // may be noted as seen. Nothing is locked for it - a claim that
            // joins the finding meanwhile is not covered, and raises it again
            const question = yield* oneQuestion(tenantId, batchId, input.itemId, locale)
            const found = yield* foundIn(wholeScope(tenantId, batchId, undefined), question, input)
            const seen = found[kind].find((one) => one.key === key)
            if (seen === undefined || seen.stamp !== input.stamp) return yield* new FindingChanged()
            yield* noteChecked({
              tenantId,
              batchId,
              kind,
              finding: key,
              covers: seen.claims.map(({ fact }) => fact),
              checkedBy: as.userId,
            })
          }),
        ).pipe(Effect.catchTag('QueryFailed', (error: QueryFailed) => Effect.die(error))),
      )
    },
  )

  return { getRoundFindings, getQuestionFindings, checkFinding }
}
