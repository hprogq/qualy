import { Effect } from 'effect'
import { sql } from 'kysely'
import { DEFAULT_PAGE_SIZE } from '@qualy/api-kit'
import { pageNumber, pageSize, pageWindow } from '@qualy/api-kit/schema'
import { Audit } from '@qualy/audit-contract/effect'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { NormalizedAtomicSchema, NormalizedInputSchema } from '@qualy/value-schema'
import { FormulaVersionInfoChanged } from '../../actions.ts'
import { db } from '../db.ts'
import {
  FormulaFunctionNotFound,
  FormulaReleaseNameTaken,
  FormulaVersionInfoConflict,
  FormulaVersionNotFound,
  FormulaVersionUnrunnable,
} from '../errors.ts'
import { FormulaRuntimeStore } from '../runtime-store.ts'
import { actorOf, type Authority } from './authority.ts'
import type { EvaluatedCase, EvaluationCaseInput, Evaluator } from './evaluator.ts'
import { versionDetailDto, versionViewDto, type VersionRow } from './rows.ts'

/** a published version tried: its frozen contract, and what it answered */
export interface VersionEvaluation {
  readonly contractSha256: string
  readonly inputSchema: NormalizedInputSchema
  readonly outputSchema: NormalizedAtomicSchema
  readonly results: readonly EvaluatedCase[]
}

/** one published version with the publisher's name a screen shows */
export const versionRow = (
  tenantId: string,
  where:
    | { readonly functionId: string; readonly versionNo: number }
    | { readonly versionId: string },
) =>
  db
    .query((k) => {
      const query = k
        .selectFrom('FormulaVersion as v')
        // LEFT: publishing carries no foreign key to the publisher
        .leftJoin('User as u', (join) =>
          join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.publishedBy'),
        )
        // LEFT twice: whoever last rewrote the label need not be the
        // publisher, and either row may be gone
        .leftJoin('User as m', (join) =>
          join.onRef('m.tenantId', '=', 'v.tenantId').onRef('m.id', '=', 'v.metadataUpdatedBy'),
        )
        .selectAll('v')
        .select(['u.displayName as publishedByName', 'm.displayName as metadataUpdatedByName'])
        .where('v.tenantId', '=', tenantId)
      return (
        'versionId' in where
          ? query.where('v.id', '=', where.versionId)
          : query
              .where('v.functionId', '=', where.functionId)
              .where('v.versionNo', '=', where.versionNo)
      ).executeTakeFirst()
    })
    .pipe(
      Effect.orDie,
      Effect.map((row) => (row === undefined ? undefined : (row as unknown as VersionRow))),
    )

/** what was published: read, tried again as it was frozen, and called something else */
export const makeVersions = Effect.fnUntraced(function* (
  { requireAuthor, holdAuthor, authoringRow }: Authority,
  { evaluateCases }: Evaluator,
) {
  const withDb = yield* withDatabase
  const audit = yield* Audit
  const runtimeStore = yield* FormulaRuntimeStore

  const listVersions = Effect.fn('FormulaLibrary.listVersions')(
    function* (
      tenantId: string,
      functionId: string,
      page: { page?: string; limit?: string },
      as: Principal,
    ) {
      yield* authoringRow(tenantId, functionId, as)
      const size = pageSize(page.limit, DEFAULT_PAGE_SIZE)
      const counted = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaVersion')
            .where('tenantId', '=', tenantId)
            .where('functionId', '=', functionId)
            .select((eb) => eb.fn.countAll<string>().as('count'))
            .executeTakeFirstOrThrow(),
        )
        .pipe(Effect.orDie)
      const total = Number(counted.count)
      const window = pageWindow(pageNumber(page.page), size, total)
      const versions = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaVersion as v')
            .leftJoin('User as u', (join) =>
              join.onRef('u.tenantId', '=', 'v.tenantId').onRef('u.id', '=', 'v.publishedBy'),
            )
            .select([
              'v.id as id',
              'v.versionNo as versionNo',
              'v.releaseName as releaseName',
              'v.releaseNotes as releaseNotes',
              'v.contractSha256 as contractSha256',
              'v.runtimeSha256 as runtimeSha256',
              'v.publishedBy as publishedBy',
              'u.displayName as publishedByName',
              'v.publishedAt as publishedAt',
              // the label's own revision: a list this is relabelled from must
              // hand the rewrite the revision it read, or the second rewrite
              // in a row reads as somebody else's
              'v.metadataRevision as metadataRevision',
            ])
            // how wide each publication's audience is, so the list of versions
            // can say it without a request per row
            .select((eb) =>
              eb
                .selectFrom('FormulaShareScope as s')
                .whereRef('s.tenantId', '=', 'v.tenantId')
                .whereRef('s.versionId', '=', 'v.id')
                .select(eb.fn.countAll<number>().as('count'))
                .as('sharedCount'),
            )
            .where('v.tenantId', '=', tenantId)
            .where('v.functionId', '=', functionId)
            .orderBy('v.versionNo', 'desc')
            .limit(size)
            .offset(window.offset)
            .execute(),
        )
        .pipe(Effect.orDie)
      return {
        items: (versions as unknown as VersionRow[]).map(versionViewDto),
        total,
        page: window.page,
        pageSize: size,
      }
    },
    (effect) => transaction(effect, { isolation: 'repeatable read', readOnly: true }),
  )

  /**
   * Rewriting what a publication is called, and why it was made.
   *
   * The whole of the executable record is left alone, and so is the
   * publication itself: the number, the instant and the publisher stay as
   * they were, because none of them is what changed. Only the label moves,
   * under the function's own lock so that the name it takes is still free
   * when it takes it, and with its own revision so two windows cannot
   * silently overwrite one another.
   */
  const updateVersionInfo = Effect.fn('FormulaLibrary.updateVersionInfo')(function* (
    tenantId: string,
    functionId: string,
    versionNo: number,
    request: {
      readonly expectedMetadataRevision: number
      readonly releaseName: string
      readonly releaseNotes: string | null
    },
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const releaseName = request.releaseName.trim()
    const releaseNotes =
      request.releaseNotes === null || request.releaseNotes.trim() === ''
        ? null
        : request.releaseNotes.trim()
    yield* withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          // the function row is the lock every write to this formula takes,
          // so a second window renaming another version cannot take the name
          // between this check and this update
          const locked = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaFunction')
                .select(['createdBy'])
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .forUpdate()
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (locked === undefined) return yield* new FormulaFunctionNotFound()
          yield* requireAuthor(as)
          if (locked.createdBy !== as.userId) return yield* new FormulaFunctionNotFound()
          const version = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaVersion')
                .select(['id', 'metadataRevision', 'releaseName', 'releaseNotes'])
                .where('tenantId', '=', tenantId)
                .where('functionId', '=', functionId)
                .where('versionNo', '=', versionNo)
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (version === undefined) return yield* new FormulaVersionNotFound()
          const held = Number(version.metadataRevision ?? 1)
          if (held !== request.expectedMetadataRevision)
            return yield* new FormulaVersionInfoConflict({ metadataRevision: held })
          const was = version.releaseName ?? null
          const wasNotes = version.releaseNotes ?? null
          // words that did not move are not an act: no revision, no trail row
          if (was === releaseName && wasNotes === releaseNotes) return
          const taken = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaVersion')
                .select('id')
                .where('tenantId', '=', tenantId)
                .where('functionId', '=', functionId)
                .where('releaseName', '=', releaseName)
                .where('id', '!=', version.id)
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (taken !== undefined) return yield* new FormulaReleaseNameTaken()
          yield* db
            .query((k) =>
              k
                .updateTable('FormulaVersion')
                .set({
                  releaseName,
                  releaseNotes,
                  metadataRevision: held + 1,
                  metadataUpdatedAt: sql`now()`,
                  metadataUpdatedBy: as.userId,
                })
                .where('tenantId', '=', tenantId)
                .where('id', '=', version.id)
                .execute(),
            )
            .pipe(Effect.orDie)
          // the version row keeps only the latest words, so the trail is the
          // one account that a publication was ever called something else
          yield* audit.record(FormulaVersionInfoChanged, {
            tenantId,
            actor: actorOf(as),
            target: { id: functionId, label: releaseName },
            details: {
              versionId: version.id,
              versionNo,
              ...(was === releaseName ? {} : { name: { from: was, to: releaseName } }),
              ...(wasNotes === releaseNotes ? {} : { notes: { from: wasNotes, to: releaseNotes } }),
            },
          })
        }),
      ),
    )
    const updated = yield* versionRow(tenantId, { functionId, versionNo })
    if (updated === undefined) return yield* new FormulaVersionNotFound()
    return versionDetailDto(updated)
  })

  const getVersion = Effect.fn('FormulaLibrary.getVersion')(function* (
    tenantId: string,
    functionId: string,
    versionNo: number,
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const version = yield* versionRow(tenantId, { functionId, versionNo })
    if (version === undefined) return yield* new FormulaVersionNotFound()
    return versionDetailDto(version)
  })

  // A published version tried as it was frozen: the stored artifact and
  // contract, re-proven by the runtime store on the way out, never the
  // source compiled again. Behind the same gate as reading the version, and
  // an archived function's versions may still be tried - this writes nothing.
  const evaluateVersion = Effect.fn('FormulaLibrary.evaluateVersion')(function* (
    tenantId: string,
    functionId: string,
    versionNo: number,
    cases: readonly EvaluationCaseInput[],
    as: Principal,
  ) {
    yield* authoringRow(tenantId, functionId, as)
    const found = yield* db
      .query((k) =>
        k
          .selectFrom('FormulaVersion')
          .select('id')
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .where('versionNo', '=', versionNo)
          .executeTakeFirst(),
      )
      .pipe(Effect.orDie)
    if (found === undefined) return yield* new FormulaVersionNotFound()
    const versionId = found.id
    const frozen = yield* runtimeStore.resolve({ tenantId, versionId }).pipe(
      Effect.catchTags({
        ASSESSMENT_FORMULA_RUNTIME_MISSING: () => Effect.fail(new FormulaVersionNotFound()),
        ASSESSMENT_FORMULA_RUNTIME_TAMPERED: (failure) =>
          Effect.logWarning(
            `formula version ${versionId} cannot be tried: its ${failure.field} no longer matches its hash`,
          ).pipe(Effect.andThen(Effect.fail(new FormulaVersionUnrunnable()))),
        ASSESSMENT_FORMULA_RUNTIME_UNSUPPORTED: (failure) =>
          Effect.logWarning(
            `formula version ${versionId} cannot be tried by this build: ${failure.issues.map((issue) => issue.facet).join(', ')}`,
          ).pipe(Effect.andThen(Effect.fail(new FormulaVersionUnrunnable()))),
      }),
    )
    const evaluated = yield* evaluateCases(
      {
        artifact: frozen.runtimeJs,
        runtimeSha256: frozen.runtimeSha256,
        inputSchema: frozen.inputSchema,
        outputSchema: frozen.outputSchema,
      },
      cases,
    )
    return {
      contractSha256: frozen.contractSha256,
      inputSchema: frozen.inputSchema,
      outputSchema: frozen.outputSchema,
      results: evaluated.results,
    } satisfies VersionEvaluation
  })

  return { listVersions, updateVersionInfo, getVersion, evaluateVersion }
})
