import { Context, Data, Effect, Layer } from 'effect'
import { sql } from 'kysely'
import { withDatabase } from '@qualy/plugin-database/server'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { RUNTIME_REF_KIND } from '../scoring/ref.ts'
import { query, type Scoped } from './db.ts'

// What a question may be scored by - a read model of facts, and only facts.
//
// Deliberately no principal. Two different questions used to be tangled
// here and are now apart: whether a person may create a binding at all is
// an authoring question with an actor, answered beside the compiler by the
// authoring policy; whether a version is a thing that can be bound is a
// property of rows, answered here. A caller that needs the author-scoped
// view passes an author's id as DATA - a column to filter on, not an
// identity to authorize.
//
// Deliberately not the runtime store either: what is offered here is about
// a function's CURRENT state, which historical replay must never consult.
// The two answers part ways on the same row - an archived function still
// resolves, and stops being newly bindable - and that divergence is the
// point.

export interface BindableFormulaVersion {
  readonly versionId: string
  readonly functionId: string
  readonly functionName: string
  readonly functionDescription: string | null
  readonly versionNo: number
  readonly releaseName: string
  /** what the author said this publication changed, for whoever chooses between them */
  readonly releaseNotes: string | null
  readonly publishedAt: Date
  /** what it has to be told about a record */
  readonly parameters: NormalizedInputSchema
}

/** the version a question is scored by, and a newer one of the same formula where there is one */
export interface BoundFormula extends Omit<BindableFormulaVersion, 'parameters'> {
  readonly itemId: string
  readonly later: {
    readonly versionId: string
    readonly versionNo: number
    readonly releaseName: string
  } | null
}

/** where a page of the offer ends, in the order it is read in */
export type BindableKey = Pick<BindableFormulaVersion, 'functionName' | 'versionNo' | 'versionId'>

/** one page of what an author may newly bind */
export interface BindablePage {
  readonly items: readonly BindableFormulaVersion[]
  /** the last row's ordering key, for the caller to encode */
  readonly last: BindableKey | null
  readonly more: boolean
}

export type NotBindableReason = 'version-not-found' | 'function-archived'

export class FormulaNotBindable extends Data.TaggedError('ASSESSMENT_FORMULA_NOT_BINDABLE')<{
  readonly versionId: string
  readonly reason: NotBindableReason
}> {}

/** why there is nothing of a formula to point a question at */
export type NotOfferedReason =
  | 'function-not-found'
  | 'function-archived'
  | 'never-published'
  | 'version-not-found'

export class FormulaNotOffered extends Data.TaggedError('ASSESSMENT_FORMULA_NOT_OFFERED')<{
  readonly reason: NotOfferedReason
}> {}

export class BindableFormulaCatalog extends Context.Service<
  BindableFormulaCatalog,
  {
    /**
     * The published versions one author may point a question at.
     *
     * `authorUserId` is a filter, not a principal: this service authorizes
     * nobody, and its caller has already established whose list this is.
     */
    readonly listForBatch: (
      tenantId: string,
      authorUserId: string,
      page?: { readonly limit?: number; readonly after?: BindableKey | undefined },
    ) => Effect.Effect<BindablePage>
    /**
     * One of those by its formula, for a caller that was told which: the
     * version of that number, or the newest there is. The author is a filter
     * here as well, so somebody else's formula reads as absent.
     */
    readonly offeredOf: (
      tenantId: string,
      authorUserId: string,
      functionId: string,
      versionNo?: number,
    ) => Effect.Effect<BindableFormulaVersion, FormulaNotOffered>
    /**
     * One exact version as a question's history, not as an option.
     *
     * A question already bound to a version keeps showing it however its
     * function has changed since - so this read asks for none of that, and
     * answers separately whether the same version could still be bound
     * anew. It never proves the version is executable: that is the runtime
     * store's answer, and finally the save's.
     */
    readonly currentBinding: (
      tenantId: string,
      versionId: string,
      viewerUserId: string,
    ) => Effect.Effect<{
      readonly version: BindableFormulaVersion
      readonly bindableForNew: boolean
    } | null>
    /**
     * What each question of a round is scored by, where that is a formula,
     * with the newest version there is - as far as whoever asks could have the
     * question go by it.
     */
    readonly boundIn: (
      tenantId: string,
      batchId: string,
      viewerUserId: string,
    ) => Effect.Effect<readonly BoundFormula[]>
    /**
     * What a NEW binding needs, asked of rows this holds.
     *
     * Still principal-free, and it stays that way: this runs inside the
     * calculator's compile, which by the frozen contract knows nothing
     * about who is asking. What it proves is that the version exists and
     * that its function is still open to new configuration.
     */
    readonly requireBindable: (
      tenantId: string,
      versionId: string,
    ) => Effect.Effect<void, FormulaNotBindable>
  }
>()('@qualy/plugin-assessment-formula/BindableFormulaCatalog') {}

/** every published version with the function it is one of, whatever state that is in */
const versionsOf = (k: Scoped, tenantId: string) =>
  k
    .selectFrom('FormulaVersion as v')
    .innerJoin('FormulaFunction as f', (join) =>
      join.onRef('f.tenantId', '=', 'v.tenantId').onRef('f.id', '=', 'v.functionId'),
    )
    .select([
      'v.id as versionId',
      'v.functionId as functionId',
      'f.name as functionName',
      'f.description as functionDescription',
      'v.versionNo as versionNo',
      'v.releaseName as releaseName',
      'v.releaseNotes as releaseNotes',
      'v.publishedAt as publishedAt',
      'v.parameters as parameters',
    ])
    .where('v.tenantId', '=', tenantId)

const make = Effect.gen(function* () {
  const withDb = yield* withDatabase
  const read = <A>(run: (k: Scoped) => Promise<A>) => withDb(query(run))

  return BindableFormulaCatalog.of({
    listForBatch: Effect.fnUntraced(function* (tenantId, authorUserId, page) {
      const size = Math.max(1, page?.limit ?? 50)
      const after = page?.after
      const rows = yield* read((k) => {
        const offered = versionsOf(k, tenantId)
          .where('f.createdBy', '=', authorUserId)
          .where('f.archivedAt', 'is', null)
        // The ordering runs in two directions - names up, versions down - so
        // a row-value comparison would be asking postgres the wrong question.
        // Spelled out per key instead, which is what a mixed-direction keyset
        // actually means. The version id closes it: two functions may share a
        // name, and without a unique last key a page boundary would drop rows
        // or repeat them.
        const beyond =
          after === undefined
            ? offered
            : offered.where(
                sql<boolean>`(
                  f.name > ${after.functionName}
                  or (f.name = ${after.functionName} and v.version_no < ${after.versionNo})
                  or (f.name = ${after.functionName} and v.version_no = ${after.versionNo}
                      and v.id > ${after.versionId}::uuid)
                )`,
              )
        return beyond
          .orderBy('f.name')
          .orderBy('v.versionNo', 'desc')
          .orderBy('v.id')
          .limit(size + 1)
          .execute()
      })
      const items = rows.slice(0, size)
      return { items, last: items.at(-1) ?? null, more: rows.length > size }
    }),

    offeredOf: Effect.fnUntraced(function* (tenantId, authorUserId, functionId, versionNo) {
      const holder = yield* read((k) =>
        k
          .selectFrom('FormulaFunction')
          .select('archivedAt')
          .where('tenantId', '=', tenantId)
          .where('id', '=', functionId)
          .where('createdBy', '=', authorUserId)
          .executeTakeFirst(),
      )
      if (holder === undefined)
        return yield* new FormulaNotOffered({ reason: 'function-not-found' })
      if (holder.archivedAt !== null) {
        return yield* new FormulaNotOffered({ reason: 'function-archived' })
      }
      const version = yield* read((k) => {
        const published = versionsOf(k, tenantId).where('v.functionId', '=', functionId)
        return (
          versionNo === undefined
            ? published.orderBy('v.versionNo', 'desc').limit(1)
            : published.where('v.versionNo', '=', versionNo)
        ).executeTakeFirst()
      })
      if (version === undefined) {
        return yield* new FormulaNotOffered({
          reason: versionNo === undefined ? 'never-published' : 'version-not-found',
        })
      }
      return version
    }),

    currentBinding: Effect.fnUntraced(function* (tenantId, versionId, viewerUserId) {
      const row = yield* read((k) =>
        versionsOf(k, tenantId)
          .select(['f.archivedAt as archivedAt', 'f.createdBy as createdBy'])
          .where('v.id', '=', versionId)
          .executeTakeFirst(),
      )
      if (row === undefined) return null
      const { archivedAt, createdBy, ...version } = row
      // whether THIS viewer could bind the same version afresh today: a
      // policy snapshot beside a historical fact, and nothing more
      return { version, bindableForNew: archivedAt === null && createdBy === viewerUserId }
    }),

    boundIn: Effect.fnUntraced(function* (tenantId, batchId, viewerUserId) {
      // by the compiled plan of each question: what is run, and not what was typed
      const { rows } = yield* read((k) =>
        sql<Omit<BoundFormula, 'publishedAt'> & { readonly publishedAt: Date }>`
          select i.id as "itemId", v.id as "versionId", f.id as "functionId",
            f.name as "functionName", f.description as "functionDescription",
            v.version_no as "versionNo", v.release_name as "releaseName",
            v.release_notes as "releaseNotes", v.published_at as "publishedAt",
            case when l.version_no > v.version_no then jsonb_build_object(
              'versionId', l.id, 'versionNo', l.version_no, 'releaseName', l.release_name)
            end as later
          from assessment_items i
          join assessment_item_revisions r
            on r.tenant_id = i.tenant_id and r.id = i.current_revision_id
          join assessment_formula_versions v on v.tenant_id = i.tenant_id
            and v.id::text = r.scoring_plan #>> '{calculator,runtimeRef,id}'
          join assessment_formula_functions f on f.tenant_id = v.tenant_id and f.id = v.function_id
          left join lateral (
            select n.id, n.version_no, n.release_name from assessment_formula_versions n
             where n.tenant_id = f.tenant_id and n.function_id = f.id
               and f.archived_at is null and f.created_by = ${viewerUserId}
             order by n.version_no desc limit 1) l on true
          where i.tenant_id = ${tenantId} and i.batch_id = ${batchId}
            and r.scoring_plan #>> '{calculator,runtimeRef,kind}' = ${RUNTIME_REF_KIND}
          order by i.sort_order, i.id`.execute(k),
      )
      return rows
    }),

    requireBindable: Effect.fnUntraced(function* (tenantId, versionId) {
      // Judged on a row it LOCKS: this runs inside the item save's
      // transaction, and the function's liveness is read FOR SHARE, so an
      // archive serializes after the ItemRevision commit instead of racing it.
      const holder = yield* read((k) =>
        k
          .selectFrom('FormulaFunction as f')
          .select('f.archivedAt as archivedAt')
          .where('f.tenantId', '=', tenantId)
          .where('f.id', '=', (eb) =>
            eb
              .selectFrom('FormulaVersion as v')
              .select('v.functionId')
              .where('v.tenantId', '=', tenantId)
              .where('v.id', '=', versionId),
          )
          .forShare()
          .executeTakeFirst(),
      )
      if (holder === undefined) {
        return yield* new FormulaNotBindable({ versionId, reason: 'version-not-found' })
      }
      if (holder.archivedAt !== null) {
        return yield* new FormulaNotBindable({ versionId, reason: 'function-archived' })
      }
    }),
  })
})

export const bindingCatalogLayer = Layer.effect(BindableFormulaCatalog, make)
