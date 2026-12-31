import { Clock, Context, Effect, Layer } from 'effect'
import type { Audit } from '@qualy/audit-contract/effect'
import {
  AssessmentClaims,
  AssessmentConfigurationAccess,
  AssessmentItemCandidates,
} from '@qualy/plugin-assessment/plugin'
import type { Orm } from '@qualy/plugin-database/server'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import type { Secrets } from '@qualy/plugin-secrets/plugin'
import type { Storage } from '@qualy/plugin-storage/server'
import type { Principal } from '@qualy/rbac-contract'
import { type AccessDenied, Rbac } from '@qualy/rbac-contract/effect'
import { CharterNotFound } from '../errors.ts'
import { wordsOf } from '../search/words.ts'
import { type BindingMethods, makeBinding } from './binding.ts'
import { namesOf } from '../dictionaries/db.ts'
import { type UsesSeen, usesSeen } from '../uses.ts'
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
import { picturesAmong, picturesOf } from './drawing.ts'
import { type EditingMethods, makeEditing } from './editing.ts'
import { type ImportingMethods, makeImporting } from './importing.ts'
import {
  type Asked,
  type CharterLine,
  findInCharters,
  type FoundCharter,
  listCharters,
  listPending,
  type Order,
  overviewOf,
  type Paged,
  type PendingCharter,
  usesByKey,
  usesOf,
  type Within,
} from './library.ts'
import { placed } from './places.ts'
import { makeProposing, type ProposingMethods } from './proposing.ts'
import { type Paragraph, paragraphsOf } from './paragraphs.ts'
import { makePublishing, type PublishingMethods } from './publishing.ts'
import { makeRoundReach } from './round-reach.ts'
import { makeSharing, type SharingMethods } from './sharing.ts'
import { shelf } from './access.ts'
import { makeTidying, type TidyingMethods } from './tidying.ts'
import { makeWriting, type WritingMethods } from './writing.ts'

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
  /** what is in force is not before a day that is still to come */
  readonly upcoming: boolean
  /** how large the files are that the reader may open, by what each is known by in the store */
  readonly sizes: ReadonlyMap<string, number>
  /** who published them, by how they are called now */
  readonly names: ReadonlyMap<string, string>
  readonly uses: number
  readonly shares: number
  /** whether a model may be asked for any of it */
  readonly assisted: boolean
}

export interface EditionContent {
  readonly edition: EditionRow
  readonly clauses: readonly (ClauseRow & { readonly uses: number })[]
  readonly doubts: readonly DoubtRow[]
  /** the paragraphs of a file most of which has no numbers; none for any other */
  readonly paragraphs: readonly Paragraph[]
  readonly pages: readonly (Pick<PageRow, 'number' | 'width' | 'height' | 'unclear'> & {
    /** whether models read it: it brought no words of its own */
    readonly read: boolean
    /** what it looks like, as a file; null until it was drawn */
    readonly pictureId: string | null
  })[]
}

type Uses = UsesSeen<Effect.Success<ReturnType<typeof usesOf>>[number]>

export interface ReadingMethods {
  readonly overview: (
    as: Principal,
  ) => Effect.Effect<Effect.Success<ReturnType<typeof overviewOf>>, AccessDenied>
  readonly list: (
    as: Principal,
    asked: Asked & Within & { readonly order?: Order | undefined },
  ) => Effect.Effect<Paged<CharterLine>, AccessDenied>
  /** what is in force and has these words in its name or in its clauses, with the clauses */
  readonly seek: (
    as: Principal,
    asked: Asked & Within & { readonly sought: string },
  ) => Effect.Effect<Paged<FoundCharter> & { readonly clauses: number }, AccessDenied>
  /** what was brought in and nobody has published yet */
  readonly pending: (
    as: Principal,
    asked: Asked & { readonly search?: string | undefined; readonly order?: Order | undefined },
  ) => Effect.Effect<Paged<PendingCharter>, AccessDenied>
  /** what it is called, and in which edition */
  readonly glance: (
    as: Principal,
    charterId: string,
  ) => Effect.Effect<{ readonly name: string; readonly version?: string }, CharterNotFound>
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
  /** the file of an edition, for its keepers; null for anybody else */
  readonly original: (
    as: Principal,
    charterId: string,
    editionId: string,
  ) => Effect.Effect<string | null>
  /** which of some files are pictures of a page of a charter, in an edition of it this person may read */
  readonly pictures: (
    as: Principal,
    charterId: string,
    asked: readonly string[],
  ) => Effect.Effect<readonly string[]>
  /** what became of the clauses of one edition in another; those that stayed only where they are asked for */
  readonly compare: (
    as: Principal,
    charterId: string,
    asked: { readonly from: string; readonly to: string; readonly all: boolean },
  ) => Effect.Effect<readonly { readonly change: Change; readonly uses: number }[], CharterNotFound>
  readonly uses: (as: Principal, charterId: string) => Effect.Effect<Uses, CharterNotFound>
}

/** the day it is, as a charter says when it begins to hold */
const today = Effect.map(Clock.currentTimeMillis, (now) => new Date(now).toISOString().slice(0, 10))

export class Charters extends Context.Service<
  Charters,
  ReadingMethods &
    ImportingMethods &
    EditingMethods &
    WritingMethods &
    PublishingMethods &
    SharingMethods &
    TidyingMethods &
    BindingMethods &
    ProposingMethods
>()('@qualy/plugin-assessment-basis/Charters') {}

const make = Effect.gen(function* () {
  const context = yield* libraryContext
  const rbac = yield* Rbac
  const rounds = yield* AssessmentConfigurationAccess
  const { withDb, access, assisted, storage } = context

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
    // what a model proposes for the text is for its keepers to say
    return keeps ? edition : { ...edition, tidying: null, drafts: null }
  })

  const reading: ReadingMethods = {
    overview: Effect.fn('Library.overviewFor')((as) =>
      withDb(Effect.flatMap(access.requireReach(as), (scope) => overviewOf(as.tenantId, scope))),
    ),

    list: Effect.fn('Library.listFor')((as, asked) =>
      withDb(
        Effect.gen(function* () {
          const scope = yield* access.requireReach(as)
          return yield* listCharters(as.tenantId, scope, { ...asked, today: yield* today })
        }),
      ),
    ),

    seek: Effect.fn('Library.seekFor')((as, { sought, ...asked }) =>
      withDb(
        Effect.flatMap(access.requireReach(as), (scope) =>
          findInCharters(as.tenantId, scope, { ...asked, words: wordsOf(sought) }),
        ),
      ),
    ),

    pending: Effect.fn('Library.pendingFor')((as, asked) =>
      withDb(
        Effect.flatMap(access.requireReach(as), (scope) => listPending(as.tenantId, scope, asked)),
      ),
    ),

    glance: Effect.fn('Library.glance')((as, charterId) =>
      withDb(
        Effect.gen(function* () {
          const { charter, keeps } = yield* access.seen(as, charterId)
          const open = charter.currentEditionId ?? (keeps ? charter.draftEditionId : null)
          const edition = open === null ? null : yield* editionOf(as.tenantId, open)
          if (edition === null) return yield* new CharterNotFound()
          return {
            name: edition.title,
            ...(edition.label === null ? {} : { version: edition.label }),
          }
        }),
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
          const current = all.find(({ id }) => id === charter.currentEditionId) ?? null
          const files = keeps
            ? yield* storage.metadataMany({
                tenantId: as.tenantId,
                attachmentIds: [...new Set(all.map(({ attachmentId }) => attachmentId))],
              })
            : []
          return {
            charter: keeps ? charter : { ...charter, draftEditionId: null },
            unit,
            keeps,
            current,
            upcoming: (current?.effectiveOn ?? '') > (yield* today),
            draft: keeps ? (all.find(({ id }) => id === charter.draftEditionId) ?? null) : null,
            editions: keeps ? all : published,
            sizes: new Map(files.map(({ id, size }) => [id, Number(size)])),
            names: yield* namesOf(
              as.tenantId,
              all.flatMap(({ publishedBy }) => (publishedBy === null ? [] : [publishedBy])),
            ),
            uses: new Set(uses.map(({ itemId }) => itemId)).size,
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
          const [clauses, doubts, pages, pictures, uses] = yield* Effect.all([
            clausesIn(as.tenantId, editionId),
            doubtsOf(as.tenantId, editionId),
            pagesOf(as.tenantId, editionId),
            picturesOf(as.tenantId, edition.attachmentId),
            usesByKey(as.tenantId, charterId),
          ])
          return {
            edition,
            clauses: placed(clauses).map((clause) => ({
              ...clause,
              uses: uses.get(clause.key) ?? 0,
            })),
            doubts,
            paragraphs: edition.tidying === null ? [] : paragraphsOf(pages),
            pages: pages.map(({ number, width, height, seen, unclear }) => ({
              number,
              width,
              height,
              unclear,
              read: seen !== null,
              pictureId: pictures.get(number) ?? null,
            })),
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
          const { keeps } = yield* access.seen(as, charterId)
          return keeps ? edition.attachmentId : null
        }).pipe(Effect.catchTag('ASSESSMENT_CHARTER_NOT_FOUND', () => Effect.succeed(null))),
      ),
    ),

    pictures: Effect.fn('Library.pictures')((as, charterId, asked) =>
      withDb(
        Effect.gen(function* () {
          const { keeps } = yield* access.seen(as, charterId)
          return yield* picturesAmong(as.tenantId, charterId, asked, keeps)
        }).pipe(Effect.catchTag('ASSESSMENT_CHARTER_NOT_FOUND', () => Effect.succeed([]))),
      ),
    ),

    compare: Effect.fn('Library.compare')((as, charterId, { from, to, all }) =>
      withDb(
        Effect.gen(function* () {
          yield* readable(as, charterId, from)
          yield* readable(as, charterId, to)
          const [before, after, uses] = yield* Effect.all([
            clausesIn(as.tenantId, from),
            clausesIn(as.tenantId, to),
            usesByKey(as.tenantId, charterId),
          ])
          return changesBetween(placed(before), placed(after))
            .filter(({ kind }) => all || kind !== 'same')
            .map((change) => ({
              change,
              uses: uses.get((change.kind === 'added' ? change.now : change.was).key) ?? 0,
            }))
        }),
      ),
    ),

    uses: Effect.fn('Library.usesFor')((as, charterId) =>
      withDb(
        Effect.gen(function* () {
          yield* access.seen(as, charterId)
          return yield* usesSeen(rounds, as, yield* usesOf(as.tenantId, charterId))
        }),
      ),
    ),
  }

  const items = yield* AssessmentItemCandidates
  const reach = makeRoundReach(context, rounds, items)
  const binding = makeBinding(context, rounds, reach)
  return Charters.of({
    ...reading,
    ...makeImporting(context),
    ...makeEditing(context),
    ...makeWriting(context),
    ...makePublishing(context),
    ...makeSharing(context, rbac),
    ...makeTidying(context),
    ...binding,
    ...makeProposing(context, rounds, reach, items, yield* AssessmentClaims, binding.named),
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
> = Layer.effect(Charters, make)
