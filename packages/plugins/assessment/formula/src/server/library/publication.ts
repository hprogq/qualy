import { Effect } from 'effect'
import { sql } from 'kysely'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import { SANDBOX_ABI_VERSION } from '@qualy/plugin-sandbox/engine'
import type { Principal } from '@qualy/rbac-contract'
import type { AccessDenied } from '@qualy/rbac-contract/effect'
import {
  VALUE_SCHEMA_PROFILE_VERSION,
  parameterSchemaAt,
  type NormalizedInputSchema,
} from '@qualy/value-schema'
import { REGEX_PROFILE_VERSION } from '@qualy/value-schema/regex'
import { contractWordsIssues } from '../../contract-words.ts'
import { sha256Hex } from '../contract-identity.ts'
import { db } from '../db.ts'
import {
  FormulaContractInvalid,
  FormulaDraftConflict,
  FormulaFunctionArchived,
  FormulaFunctionNotFound,
  FormulaReleaseNameTaken,
  FormulaVersionUnchanged,
} from '../errors.ts'
import type { Authority } from './authority.ts'
import type { Compiler } from './compiler.ts'
import { versionDetailDto } from './rows.ts'
import { versionRow } from './versions.ts'

/** which draft to publish, by the revision it was read at, and what to call it */
export interface PublishRequest {
  readonly expectedDraftRevision: number
  readonly releaseName: string
  readonly releaseNotes?: string | null
}

/** why a draft that compiles and answers as it should is still not published */
export type PublishRefusal =
  | AccessDenied
  | FormulaFunctionNotFound
  | FormulaFunctionArchived
  | FormulaDraftConflict
  | FormulaReleaseNameTaken
  | FormulaVersionUnchanged

/** a publication worked out and proved, and not written yet */
export interface Publication {
  /** what the formula is called; the publication has a name of its own */
  readonly name: string
  readonly releaseName: string
  readonly releaseNotes: string | null
  /** the number it gets as things stand, or has: `made` says it was written before */
  readonly versionNo: number
  readonly made: boolean
  readonly inputSchema: NormalizedInputSchema
  /** how many named examples came out as they say */
  readonly examples: number
  /**
   * Writes it, in a transaction of the caller's where there is one. Quick:
   * it compiles nothing, and asks again only what may have changed since.
   */
  readonly write: Effect.Effect<{ readonly id: string; readonly versionNo: number }, PublishRefusal>
}

/** a draft made into a version nobody can change any more */
export const makePublications = Effect.fnUntraced(function* (
  { requireAuthor, holdAuthor, authoringRow }: Authority,
  { compile, scoringBudgetCheck }: Compiler,
) {
  const withDb = yield* withDatabase

  const publication = Effect.fn('FormulaLibrary.publication')(function* (
    tenantId: string,
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) {
    const expectedDraftRevision = request.expectedDraftRevision
    const releaseName = request.releaseName.trim()
    const releaseNotes =
      request.releaseNotes === undefined || request.releaseNotes === null
        ? null
        : request.releaseNotes.trim() === ''
          ? null
          : request.releaseNotes.trim()
    const row = yield* authoringRow(tenantId, functionId, as)
    if (row.archivedAt !== null) return yield* new FormulaFunctionArchived()
    if (row.draftRevision !== expectedDraftRevision)
      return yield* new FormulaDraftConflict({ draftRevision: row.draftRevision })

    // the long work runs outside any transaction, on the draft as read;
    // the toolchain identities come back WITH the artifact, from whichever
    // compiler process actually produced it
    const compiled = yield* compile(row.draftSourceTs, row.draftTests)
    // What a person will read. A published version is offered to people
    // configuring a question who never see the source: a parameter with no
    // title, or a choice with no words for a value, could only reach them
    // as the identifier the code uses - and asking them to configure `a`
    // is asking them to guess what the author meant. So a version is not
    // publishable until every parameter and every choice has its words,
    // and no two of them wear the same ones, in the default language.
    const unworded = contractWordsIssues(compiled.inputSchema, (schema, parameter) =>
      parameterSchemaAt(schema, `/${parameter}`),
    )
    if (unworded.length > 0) return yield* new FormulaContractInvalid({ issues: unworded })
    yield* scoringBudgetCheck(compiled, row.draftTests)

    // What publication is idempotent over: the EXECUTABLE identity alone -
    // source, examples and the whole toolchain. What the author calls it is
    // deliberately not in here: the name and the notes can be rewritten
    // afterwards, so a fingerprint carrying them would describe a version
    // that no longer exists the moment somebody fixes a typo. A double click
    // or a retried request therefore answers with the version that already
    // holds these bytes; a toolchain upgrade changes the fingerprint and may
    // legitimately mint a new one. draftRevision stays what it is: the
    // EDITING concurrency token.
    // The engine identity is what the answers themselves carried: reading
    // it anywhere else could name a process that served none of this work.
    const engine = compiled.sandboxRuntime.engineVersion
    const sandboxRuntimeBuildId = compiled.sandboxRuntime.runtimeBuildId
    const fingerprint = sha256Hex(
      [
        compiled.sourceSha256,
        sha256Hex(JSON.stringify(row.draftTests)),
        compiled.typescriptVersion,
        compiled.esbuildVersion,
        String(compiled.sourcePolicyVersion),
        String(compiled.formulaAbiVersion),
        compiled.formulaRuntimeSha256,
        // the full-artifact hash covers what the sdkFiles digest cannot: the
        // trusted WRAPPER and PRELUDE strings live in bundler.ts, so an
        // edit to the entry protocol alone still changes the fingerprint
        compiled.runtimeSha256,
        String(SANDBOX_ABI_VERSION),
        String(VALUE_SCHEMA_PROFILE_VERSION),
        String(REGEX_PROFILE_VERSION),
        engine,
      ].join('|'),
    )

    /**
     * What publications there are mean for this one: that it is made already,
     * that it cannot be, or the number it gets. Asked before anything is
     * promised, and again of rows that hold still.
     */
    const among = Effect.gen(function* () {
      const existing = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaVersion')
            .selectAll()
            .where('tenantId', '=', tenantId)
            .where('functionId', '=', functionId)
            .where('publishFingerprint', '=', fingerprint)
            .executeTakeFirst(),
        )
        .pipe(Effect.orDie)
      // the same bytes, already published. A retry of the very same
      // request is answered with the version it made; a press that means
      // something else - a new name for code that did not change - is
      // refused rather than minting a version claiming a rule moved
      if (existing !== undefined) {
        const same =
          existing['releaseName'] === releaseName && existing['releaseNotes'] === releaseNotes
        if (same)
          return {
            made: true as const,
            version: { id: String(existing['id']), versionNo: Number(existing['versionNo']) },
          }
        return yield* new FormulaVersionUnchanged({
          versionNo: Number(existing['versionNo']),
          releaseName: existing['releaseName'] ?? null,
        })
      }
      // a different publication wearing the name already: the function
      // row is held, so no second publish can take it meanwhile
      const named = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaVersion')
            .select('id')
            .where('tenantId', '=', tenantId)
            .where('functionId', '=', functionId)
            .where('releaseName', '=', releaseName)
            .executeTakeFirst(),
        )
        .pipe(Effect.orDie)
      if (named !== undefined) return yield* new FormulaReleaseNameTaken()
      const top = yield* db
        .query((k) =>
          k
            .selectFrom('FormulaVersion')
            .select(sql<number | null>`max(version_no)`.as('top'))
            .where('tenantId', '=', tenantId)
            .where('functionId', '=', functionId)
            .executeTakeFirst(),
        )
        .pipe(Effect.orDie)
      return { made: false as const, version: { versionNo: Number(top?.top ?? 0) + 1 } }
    })

    // what stands in its way is said now, not once somebody has agreed to it
    const ahead = yield* among
    const write = withDb(
      transaction(
        Effect.gen(function* () {
          yield* holdAuthor(as)
          const locked = yield* db
            .query((k) =>
              k
                .selectFrom('FormulaFunction')
                .select(['draftRevision', 'archivedAt', 'createdBy'])
                .where('tenantId', '=', tenantId)
                .where('id', '=', functionId)
                .forUpdate()
                .executeTakeFirst(),
            )
            .pipe(Effect.orDie)
          if (locked === undefined) return yield* new FormulaFunctionNotFound()
          // The compile took real time, and what is being minted is an
          // immutable official record - re-ask before committing on the
          // transaction connection while the tenant and function are held.
          // Authorship is immutable and cannot have moved; the CAPABILITY
          // can have been revoked meanwhile, and that is what is re-asked.
          yield* requireAuthor(as)
          if (locked.createdBy !== as.userId) return yield* new FormulaFunctionNotFound()
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          // the compile ran on a snapshot; a draft that moved meanwhile would
          // freeze bytes nobody asked to publish
          if (locked.draftRevision !== expectedDraftRevision)
            return yield* new FormulaDraftConflict({
              draftRevision: locked.draftRevision,
            })
          const place = yield* among
          if (place.made) return place.version
          const { id } = yield* db
            .query((k) =>
              k
                .insertInto('FormulaVersion')
                .values({
                  tenantId,
                  functionId,
                  versionNo: place.version.versionNo,
                  sourceTs: row.draftSourceTs,
                  runtimeJs: compiled.artifact,
                  inputSchema: sql`${JSON.stringify(compiled.inputSchema)}::jsonb`,
                  outputSchema: sql`${JSON.stringify(compiled.outputSchema)}::jsonb`,
                  sourceSha256: compiled.sourceSha256,
                  runtimeSha256: compiled.runtimeSha256,
                  contractSha256: compiled.contractSha256,
                  typescriptVersion: compiled.typescriptVersion,
                  esbuildVersion: compiled.esbuildVersion,
                  sourcePolicyVersion: compiled.sourcePolicyVersion,
                  sourcePolicyParserVersion: compiled.sourcePolicyParserVersion,
                  authoringBuildId: compiled.authoringBuildId,
                  sandboxRuntimeBuildId,
                  formulaAbiVersion: compiled.formulaAbiVersion,
                  formulaRuntimeSha256: compiled.formulaRuntimeSha256,
                  quickjsEngineVersion: engine,
                  valueSchemaProfileVersion: VALUE_SCHEMA_PROFILE_VERSION,
                  regexProfileVersion: REGEX_PROFILE_VERSION,
                  sandboxAbiVersion: SANDBOX_ABI_VERSION,
                  publishFingerprint: fingerprint,
                  tests: sql`${JSON.stringify(row.draftTests)}::jsonb`,
                  testReport: sql`${JSON.stringify(compiled.report)}::jsonb`,
                  publishedBy: as.userId,
                  releaseName,
                  releaseNotes,
                } as never)
                .returning('id')
                .executeTakeFirstOrThrow(),
            )
            .pipe(Effect.orDie)
          return { id, versionNo: place.version.versionNo }
        }),
      ),
    )
    return {
      name: row.name,
      versionNo: ahead.version.versionNo,
      made: ahead.made,
      releaseName,
      releaseNotes,
      inputSchema: compiled.inputSchema,
      examples: row.draftTests.length,
      write,
    }
  })

  const publish = Effect.fn('FormulaLibrary.publish')(function* (
    tenantId: string,
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) {
    const { write } = yield* publication(tenantId, functionId, request, as)
    const { id } = yield* write
    const published = yield* versionRow(tenantId, { versionId: id })
    if (published === undefined) return yield* Effect.die(new Error('a published version vanished'))
    return versionDetailDto(published)
  })

  return { publication, publish }
})
