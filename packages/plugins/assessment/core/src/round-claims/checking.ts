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
import { type FindingKind, FINDINGS_LISTED, FINDINGS_MOST } from './finding-kinds.ts'
import {
  agreementIn,
  checkedIn,
  claimsBesideAnother,
  claimsMoved,
  claimsNamedAlike,
  filesHandedIn,
  type Laid,
  noteChecked,
  uncheck,
} from './findings-db.ts'
import {
  callsForALook,
  checkOf,
  chosenBy,
  comparable,
  determinedDifferently,
  filedAgain,
  type Finding,
  handedInTwice,
  usualOn,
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

/** the same of claims determined differently: in which field, and whether it asks for a look by itself */
export interface DifferOn extends FoundOn {
  readonly on: string
  readonly calls: boolean
}

export interface RoundFindings {
  /** the ones that ask for a look before those that do not */
  readonly differ: readonly DifferOn[]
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
  /** whose name the claims share, or the file's */
  readonly name: string
  /** what they say in each field they were laid together by, as most of them write it */
  readonly words: readonly string[]
  /** the other ways it was written, as far as there are not too many, and how many there are */
  readonly others: readonly (readonly string[])[]
  readonly ways: number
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
  /** the largest first, as many as were asked for; then as many of the ones looked at already */
  readonly items: readonly FindingView[]
  readonly many: number
  /** those nobody has looked at, listed or not: how many they are, and the claims and people in them */
  readonly open: { readonly many: number; readonly claims: number; readonly people: number }
}

export interface QuestionFindings {
  /** how claims are compared; null where the question has nothing to lay them together by, or nothing determined */
  readonly compared: {
    readonly by: readonly string[]
    readonly on: string
    /** whether what differs there asks for a look by itself */
    readonly calls: boolean
    /**
     * Every field they may be compared in: how many names more than one claim
     * has, and how many of those were determined differently in it.
     */
    readonly fields: readonly {
      readonly column: string
      readonly compared: number
      readonly differing: number
    }[]
  } | null
  /** what may be chosen for either */
  readonly by: readonly FieldColumn[]
  readonly on: readonly FieldColumn[]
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
  readonly by?: readonly string[] | undefined
  readonly on?: string | undefined
  readonly people?: readonly string[] | undefined
  /** as many of each kind as are listed, and as many of those looked at already */
  readonly limit?: number | undefined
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
      readonly by?: readonly string[] | undefined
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

/** as many claims as are listed under a finding */
const CLAIMS = 50
/** a few by name, where only how many there are is told */
const NAMED = 4
/** and as many other ways of writing one of them, for its claims to be found by all of them */
const WAYS = 20

/** a value of a field as it is read: what may be chosen has words of its own */
const wordOf = (field: FieldColumn, said: string): string =>
  field.options.find(({ value }) => value === said)?.label ?? said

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
          const laid = questions.flatMap((question): readonly Laid[] => {
            const by = chosenBy(question, undefined)
            const { on } = comparable(question.fields)
            return by === null || on.length === 0 ? [] : [{ itemId: question.itemId, by, on }]
          })
          const agreements = yield* agreementIn(scope, laid)
          const compared = laid.flatMap(({ itemId, by, on }) => {
            const here = agreements.filter((one) => one.itemId === itemId)
            const field = usualOn(on, here)
            const told = here.find(({ column }) => column === field?.key)
            return field === null || told === undefined || told.differing === 0
              ? []
              : [{ itemId, by, on: field, calls: callsForALook(told) }]
          })
          const alike = yield* claimsNamedAlike(
            scope,
            compared.map(({ itemId, by, on }) => ({ itemId, by, on: [on] })),
          )
          const differ = compared.flatMap(({ itemId, calls, ...fields }): readonly DifferOn[] => {
            const found = determinedDifferently(
              itemId,
              fields,
              alike.filter((group) => group.itemId === itemId),
            ).filter(isOpen)
            const names = new Set(
              found.map(({ words }) =>
                words.map((said, at) => wordOf(fields.by[at]!, said)).join(', '),
              ),
            )
            return found.length === 0
              ? []
              : [
                  {
                    itemId,
                    many: found.length,
                    names: [...names].slice(0, NAMED),
                    on: fields.on.name,
                    calls,
                  },
                ]
          })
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
            differ: [
              ...differ.filter(({ calls }) => calls),
              ...differ.filter(({ calls }) => !calls),
            ],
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
      const by = chosenBy(question, request.by)
      const { on } = comparable(question.fields)
      const agreements = by === null ? [] : yield* agreementIn(here, [{ itemId, by, on }])
      const field = on.find(({ key }) => key === request.on) ?? usualOn(on, agreements)
      const comparison = by === null || field === null ? null : { by, on: field }
      const told = (key: string) =>
        agreements.find(({ column }) => column === key) ?? { compared: 0, differing: 0 }
      const alike =
        comparison === null || told(comparison.on.key).differing === 0
          ? []
          : yield* claimsNamedAlike(here, [{ itemId, by: comparison.by, on: [comparison.on] }])
      return {
        comparison,
        compared:
          comparison === null
            ? null
            : {
                by: comparison.by.map(({ key }) => key),
                on: comparison.on.key,
                calls: callsForALook(told(comparison.on.key)),
                fields: on.map(({ key }) => {
                  const { compared, differing } = told(key)
                  return { column: key, compared, differing }
                }),
              },
        differ: comparison === null ? [] : determinedDifferently(itemId, comparison, alike),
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
          const most = Math.min(request.limit ?? FINDINGS_LISTED, FINDINGS_MOST)
          // of what was found, what concerns the people asked about, and of that
          // as much as is listed: only those claims are read
          const listed = (findings: readonly Finding[]) => {
            const concerned = findings
              .filter(
                ({ claims }) =>
                  people.length === 0 || claims.some(({ person }) => people.includes(person)),
              )
              .map((finding) => ({ finding, note: checkOf(finding, checked) }))
            const open = concerned.filter(({ note }) => note === null)
            const noted = concerned.filter(({ note }) => note !== null)
            return {
              listed: [...open.slice(0, most), ...noted.slice(0, most)],
              many: concerned.length,
              open: open.map(({ finding }) => finding),
            }
          }
          const differ = listed(found.differ)
          const again = listed(found.again)
          const shared = listed(found.files)
          /** where determinations differ, the claims that are not as most are */
          const oddIn = ({ claims, values: [most, ...others] }: Finding) =>
            most === undefined ? claims : others.flatMap((one) => one.claims)
          const rows = yield* foundClaimRows(tenantId, [
            ...new Set([
              ...[differ, again, shared].flatMap((kind) =>
                kind.listed.flatMap(({ finding }) =>
                  oddIn(finding)
                    .slice(0, CLAIMS)
                    .map(({ id }) => id),
                ),
              ),
              ...moved.flatMap(({ claimIds }) => claimIds),
            ]),
          ])
          const filename = yield* fileNames(
            tenantId,
            shared.listed.map(({ finding }) => finding),
          )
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
          const view = ({ finding, note }: (typeof differ.listed)[number]): FindingView => {
            const odd = oddIn(finding)
            return {
              key: finding.key,
              stamp: finding.stamp,
              name: finding.name ?? filename.get(finding.attachmentId ?? '') ?? '',
              words: finding.words,
              others: finding.others.slice(0, WAYS),
              ways: finding.others.length,
              values: finding.values.map(({ said, claims }) => ({ said, many: claims.length })),
              many: finding.claims.length,
              people: new Set(finding.claims.map(({ person }) => person)).size,
              claims: odd
                .slice(0, CLAIMS)
                .flatMap(({ id }) =>
                  line(id, finding.kind === 'differ' ? (found.comparison?.on ?? null) : null),
                ),
              more: Math.max(0, odd.length - CLAIMS),
              checked: note === null ? null : { at: note.checkedAt, byName: note.byName },
            }
          }
          const views = ({ listed: items, many, open }: ReturnType<typeof listed>): FindingsOf => ({
            items: items.map(view),
            many,
            open: {
              many: open.length,
              claims: open.reduce((sum, finding) => sum + oddIn(finding).length, 0),
              people: new Set(open.map(({ claims }) => claims[0]?.person)).size,
            },
          })
          const files = fields.some(({ kind }) => kind === 'files')
          return {
            compared: found.compared,
            by,
            on,
            differ: found.comparison === null ? null : views(differ),
            again: views(again),
            files: files ? views(shared) : null,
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
