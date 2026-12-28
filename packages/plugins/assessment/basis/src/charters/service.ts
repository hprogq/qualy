import { Clock, Context, Effect, Layer } from 'effect'
import { sql } from 'kysely'
import type { Audit } from '@qualy/audit-contract/effect'
import {
  AssessmentClaims,
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
  BasisChanges,
} from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { type AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { CharterNotFound } from '../errors.ts'
import { findClauses } from '../search/finding.ts'
import { type BindingMethods, type FoundClause, makeBinding, quoted } from './binding.ts'
import { type Change, changesBetween } from './changes.ts'
import { libraryContext } from './context.ts'
import {
  type CharterRow,
  type ClauseRow,
  clausesIn,
  type DoubtRow,
  doubtsOf,
  type EditionRow,
  editionOf,
  editionsOf,
  type PageRow,
  pagesOf,
} from './db.ts'
import { type EditingMethods, makeEditing } from './editing.ts'
import { type ImportingMethods, makeImporting } from './importing.ts'
import {
  type Asked,
  type CharterLine,
  type ImportLine,
  listCharters,
  listImports,
  type Need,
  overviewOf,
  type Paged,
  usesByKey,
  usesOf,
} from './library.ts'
import { pictureOf } from './pictures.ts'
import { placed } from './places.ts'
import { makeProposing, type ProposingMethods } from './proposing.ts'
import { makePublishing, type PublishingMethods } from './publishing.ts'
import { makeRoundReach } from './round-reach.ts'
import { makeSharing, type SharingMethods } from './sharing.ts'
import { shelf, thereFor } from './access.ts'
import { makeTidying, type TidyingMethods } from './tidying.ts'

// The library of regulations, as whoever keeps it and whoever refers to it
// uses it.

export interface CharterDetail {
  readonly charter: CharterRow
  readonly unit: { readonly id: string; readonly name: string }
  readonly keeps: boolean
  readonly current: EditionRow | null
  /** what is being worked on; nobody but its keepers is told of it */
  readonly draft: EditionRow | null
  readonly editions: readonly EditionRow[]
  readonly uses: number
  readonly shares: number
  /** whether a model may be asked for any of it */
  readonly assisted: boolean
}

export interface EditionContent {
  readonly edition: EditionRow
  readonly clauses: readonly (ClauseRow & { readonly uses: number })[]
  readonly doubts: readonly DoubtRow[]
  readonly pages: readonly (Omit<PageRow, 'lines' | 'seen'> & {
    /** whether models read it, and somebody has to hold it against its picture */
    readonly read: boolean
  })[]
}

type Uses = Effect.Success<ReturnType<typeof usesOf>>

export interface ReadingMethods {
  readonly overview: (
    as: Principal,
  ) => Effect.Effect<Effect.Success<ReturnType<typeof overviewOf>>, AccessDenied>
  readonly list: (
    as: Principal,
    asked: Asked & {
      readonly unit?: string | undefined
      readonly offered?: boolean | undefined
      readonly search?: string | undefined
    },
  ) => Effect.Effect<Paged<CharterLine>, AccessDenied>
  readonly imports: (
    as: Principal,
    asked: Asked & { readonly need?: Need | undefined },
  ) => Effect.Effect<Paged<ImportLine>, AccessDenied>
  readonly detail: (
    as: Principal,
    charterId: string,
  ) => Effect.Effect<CharterDetail, CharterNotFound>
  readonly content: (
    as: Principal,
    charterId: string,
    editionId: string,
  ) => Effect.Effect<EditionContent, CharterNotFound>
  readonly lines: (
    as: Principal,
    charterId: string,
    editionId: string,
    pages: readonly number[] | undefined,
  ) => Effect.Effect<readonly PageRow[], CharterNotFound>
  /** the file of an edition, for whoever may open the whole of it; null for anybody else */
  readonly original: (
    as: Principal,
    charterId: string,
    editionId: string,
  ) => Effect.Effect<string | null>
  readonly picture: (
    as: Principal,
    charterId: string,
    editionId: string,
    page: number,
    side: number,
  ) => Effect.Effect<string, CharterNotFound>
  readonly compare: (
    as: Principal,
    charterId: string,
    from: string,
    to: string,
  ) => Effect.Effect<readonly { readonly change: Change; readonly uses: number }[], CharterNotFound>
  readonly uses: (as: Principal, charterId: string) => Effect.Effect<Uses, CharterNotFound>
  /** the clauses that answer a question, among all that come to whoever asks */
  readonly search: (
    as: Principal,
    question: string,
  ) => Effect.Effect<readonly FoundClause[], AccessDenied>
}

export class Charters extends Context.Service<
  Charters,
  ReadingMethods &
    ImportingMethods &
    EditingMethods &
    PublishingMethods &
    SharingMethods &
    TidyingMethods &
    BindingMethods &
    ProposingMethods
>()('@qualy/plugin-assessment-basis/Charters') {}

const make = Effect.gen(function* () {
  const context = yield* libraryContext
  const rbac = yield* Rbac
  const { withDb, access, assisted, storage, documents, secrets } = context

  /** an edition as somebody may read it: one nobody published is its keepers' alone */
  const readable = Effect.fnUntraced(function* (
    as: Principal,
    charterId: string,
    editionId: string,
  ) {
    const { keeps } = yield* access.seen(as, charterId)
    const edition = yield* editionOf(as.tenantId, editionId)
    const published = edition?.state === 'published' || edition?.state === 'replaced'
    if (edition === null || edition.charterId !== charterId || (!published && !keeps)) {
      return yield* new CharterNotFound()
    }
    return edition
  })

  const reading: ReadingMethods = {
    overview: Effect.fn('Library.overviewFor')((as) =>
      withDb(Effect.flatMap(access.requireReach(as), (scope) => overviewOf(as.tenantId, scope))),
    ),

    list: Effect.fn('Library.listFor')((as, asked) =>
      withDb(
        Effect.gen(function* () {
          const scope = yield* access.requireReach(as)
          const today = new Date(yield* Clock.currentTimeMillis).toISOString().slice(0, 10)
          return yield* listCharters(as.tenantId, scope, { ...asked, today })
        }),
      ),
    ),

    imports: Effect.fn('Library.importsFor')((as, asked) =>
      withDb(
        Effect.flatMap(access.requireReach(as), (scope) => listImports(as.tenantId, scope, asked)),
      ),
    ),

    detail: Effect.fn('Library.detail')((as, charterId) =>
      withDb(
        Effect.gen(function* () {
          const { charter, unit, keeps } = yield* access.seen(as, charterId)
          const all = yield* editionsOf(as.tenantId, charterId)
          const uses = yield* usesOf(as.tenantId, charterId)
          const shares = yield* shelf.query((k) =>
            k
              .selectFrom('CharterShare')
              .select((eb) => eb.fn.countAll<string>().as('many'))
              .where('tenantId', '=', as.tenantId)
              .where('charterId', '=', charterId)
              .executeTakeFirst(),
          )
          const published = all.filter(({ state }) => state === 'published' || state === 'replaced')
          return {
            charter: keeps ? charter : { ...charter, draftEditionId: null },
            unit,
            keeps,
            current: all.find(({ id }) => id === charter.currentEditionId) ?? null,
            draft: keeps ? (all.find(({ id }) => id === charter.draftEditionId) ?? null) : null,
            editions: keeps ? all : published,
            uses: uses.length,
            shares: Number(shares?.many ?? 0),
            assisted: yield* assisted(as.tenantId),
          } satisfies CharterDetail
        }),
      ),
    ),

    content: Effect.fn('Library.content')((as, charterId, editionId) =>
      withDb(
        Effect.gen(function* () {
          const edition = yield* readable(as, charterId, editionId)
          const [clauses, doubts, pages, uses] = yield* Effect.all([
            clausesIn(as.tenantId, editionId),
            doubtsOf(as.tenantId, editionId),
            pagesOf(as.tenantId, editionId),
            usesByKey(as.tenantId, charterId),
          ])
          return {
            edition,
            clauses: placed(clauses).map((clause) => ({
              ...clause,
              uses: uses.get(clause.key) ?? 0,
            })),
            doubts,
            pages: pages.map(({ lines: _, seen, ...page }) => ({ ...page, read: seen !== null })),
          } satisfies EditionContent
        }),
      ),
    ),

    lines: Effect.fn('Library.lines')((as, charterId, editionId, pages) =>
      withDb(
        Effect.gen(function* () {
          yield* readable(as, charterId, editionId)
          return yield* pagesOf(as.tenantId, editionId, pages)
        }),
      ),
    ),

    original: Effect.fn('Library.original')((as, charterId, editionId) =>
      withDb(
        Effect.gen(function* () {
          const edition = yield* readable(as, charterId, editionId)
          const { charter, keeps } = yield* access.seen(as, charterId)
          return keeps || charter.openOriginal ? edition.attachmentId : null
        }).pipe(Effect.catchTag('ASSESSMENT_CHARTER_NOT_FOUND', () => Effect.succeed(null))),
      ),
    ),

    picture: Effect.fn('Library.pictureFor')(function* (as, charterId, editionId, page, side) {
      const edition = yield* withDb(readable(as, charterId, editionId))
      const jpeg = yield* pictureOf(
        { storage, documents, secrets },
        { tenantId: as.tenantId, edition, page, side },
      )
      if (jpeg === null) return yield* new CharterNotFound()
      return jpeg
    }),

    compare: Effect.fn('Library.compare')((as, charterId, from, to) =>
      withDb(
        Effect.gen(function* () {
          yield* readable(as, charterId, from)
          yield* readable(as, charterId, to)
          const [before, after, uses] = yield* Effect.all([
            clausesIn(as.tenantId, from),
            clausesIn(as.tenantId, to),
            usesByKey(as.tenantId, charterId),
          ])
          return changesBetween(placed(before), placed(after)).map((change) => ({
            change,
            uses: uses.get((change.kind === 'added' ? change.now : change.was).key) ?? 0,
          }))
        }),
      ),
    ),

    uses: Effect.fn('Library.usesFor')((as, charterId) =>
      withDb(Effect.flatMap(access.seen(as, charterId), () => usesOf(as.tenantId, charterId))),
    ),

    search: Effect.fn('Library.search')((as, question) =>
      withDb(
        Effect.gen(function* () {
          const scope = yield* access.requireReach(as)
          const editions = sql`
            select c.current_edition_id from charters c
            join org_nodes n on n.tenant_id = c.tenant_id and n.id = c.org_node_id
            where c.tenant_id = ${as.tenantId} and c.current_edition_id is not null
              and c.withdrawn_at is null
              and ${thereFor(scope, sql.ref('c.id'), {
                id: sql.ref('n.id'),
                tenantId: sql.ref('n.tenant_id'),
                path: sql.ref('n.path'),
              })}`
          const found = yield* findClauses({
            tenantId: as.tenantId,
            editions,
            question,
            most: 20,
            ask: null,
          })
          return yield* quoted(
            as.tenantId,
            found.map(({ clauseId }) => clauseId),
          )
        }),
      ),
    ),
  }

  const rounds = yield* AssessmentConfigurationAccess
  const reach = makeRoundReach(context, rounds, yield* AssessmentItemCandidates)
  return Charters.of({
    ...reading,
    ...makeImporting(context),
    ...makeEditing(context),
    ...makePublishing(context),
    ...makeSharing(context, rbac),
    ...makeTidying(context),
    ...makeBinding(context, rounds, reach, yield* BasisChanges),
    ...makeProposing(context, rounds, reach, yield* AssessmentClaims),
  })
})

export const chartersLayer: Layer.Layer<
  Charters,
  never,
  | Orm
  | Rbac
  | Audit
  | Storage
  | Documents
  | Secrets
  | Llm
  | LlmFeatures
  | AssessmentClaims
  | AssessmentConfigurationAccess
  | AssessmentItemCandidates
  | BasisChanges
> = Layer.effect(Charters, make)
