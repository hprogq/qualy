import { Effect } from 'effect'
import { PROGRAM_INTERFACE } from '@qualy/program'
import { transaction, withDatabase } from '@qualy/plugin-database/server'
import type { Principal } from '@qualy/rbac-contract'
import type { NormalizedInputSchema } from '@qualy/value-schema'
import { semanticHashOfInput } from '@qualy/value-schema/hash'
import { passes, type ExampleReport } from '../../examples.ts'
import { parameterWordIssues } from '../../parameter-words.ts'
import { json, query } from '../db.ts'
import {
  FormulaDraftConflict,
  FormulaExamplesFailed,
  FormulaFunctionArchived,
  FormulaParametersInvalid,
  FormulaReleaseNameTaken,
  FormulaVersionUnchanged,
} from '../errors.ts'
import { programSha256 } from '../programs.ts'
import type { Allowance } from './allowance.ts'
import type { Authority } from './authority.ts'
import { contentSha256 } from './content.ts'
import type { Proving } from './proving.ts'
import { contentColumns, draftOf, versionDetailDto } from './rows.ts'
import { publishedVersion } from './versions.ts'

/** which draft to publish, by the revision it was read at, and what to call it */
export interface PublishRequest {
  readonly expectedDraftRevision: number
  readonly releaseName: string
  readonly releaseNotes?: string | null | undefined
}

/** a draft made into a version nobody can change any more */
export const makePublications = Effect.fnUntraced(function* (
  { authoringRow, heldRow }: Authority,
  { admitted }: Allowance,
  { compile, tryExamples }: Proving,
) {
  const withDb = yield* withDatabase

  /**
   * A draft as it would be published, worked out and proved, and not written
   * yet: what is long is done outside any transaction, and `write` is quick.
   * It compiles nothing, and asks again only what may have changed since.
   */
  const publication = Effect.fn('FormulaLibrary.publication')(function* (
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) {
    const { tenantId, userId } = as
    const draftRevision = request.expectedDraftRevision
    const releaseName = request.releaseName.trim()
    const releaseNotes = request.releaseNotes?.trim() || null
    const row = yield* authoringRow(functionId, as)
    if (row.archivedAt !== null) return yield* new FormulaFunctionArchived()
    if (row.draftRevision !== draftRevision) {
      return yield* new FormulaDraftConflict({ draftRevision: row.draftRevision })
    }
    const draft = draftOf(row)
    const { parameters, examples } = draft
    const unworded = parameterWordIssues(parameters)
    if (unworded.length > 0) return yield* new FormulaParametersInvalid({ issues: unworded })
    const { program, toolchain, report } = yield* admitted(
      as,
      Effect.gen(function* () {
        const { program, toolchain } = yield* compile(draft.language, draft)
        const outcomes = yield* tryExamples({ program, parameters }, examples)
        const report: readonly ExampleReport[] = examples.map(({ name, expected }, at) => ({
          name,
          expected,
          ...outcomes[at]!,
        }))
        return { program, toolchain, report }
      }),
    )
    // an official rule nobody ever tried is one nobody can vouch for
    if (report.length === 0 || !report.every((one) => passes(one.expected, one))) {
      return yield* new FormulaExamplesFailed({ report })
    }

    // What publication is idempotent over: what was written and what it was
    // compiled to. What the author calls it is deliberately not in here: the
    // name and the notes can be rewritten afterwards. A double click or a
    // retried request answers with the version that already holds this; a
    // newer compiler makes another program and may mint a new one.
    const identity = { contentSha256: contentSha256(draft), programSha256: programSha256(program) }

    /**
     * What the publications there are mean for this one: that it is made
     * already, that it cannot be, or the number it gets. Asked before
     * anything is promised, and again of rows that hold still.
     */
    const among = Effect.gen(function* () {
      const existing = yield* query((k) =>
        k
          .selectFrom('FormulaVersion')
          .select(['id', 'versionNo', 'releaseName', 'releaseNotes'])
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .where('contentSha256', '=', identity.contentSha256)
          .where('programSha256', '=', identity.programSha256)
          .executeTakeFirst(),
      )
      // A retry of the very same request is answered with the version it
      // made; a press that means something else - a new name for a formula
      // that did not change - is refused rather than minting a version
      // claiming a rule moved.
      if (existing !== undefined) {
        const { id, versionNo } = existing
        if (existing.releaseName === releaseName && existing.releaseNotes === releaseNotes) {
          return { made: true as const, version: { id, versionNo } }
        }
        return yield* new FormulaVersionUnchanged({ versionNo, releaseName: existing.releaseName })
      }
      const named = yield* query((k) =>
        k
          .selectFrom('FormulaVersion')
          .select('id')
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .where('releaseName', '=', releaseName)
          .executeTakeFirst(),
      )
      if (named !== undefined) return yield* new FormulaReleaseNameTaken()
      const { top } = yield* query((k) =>
        k
          .selectFrom('FormulaVersion')
          .select((eb) => eb.fn.max('versionNo').as('top'))
          .where('tenantId', '=', tenantId)
          .where('functionId', '=', functionId)
          .executeTakeFirstOrThrow(),
      )
      return { made: false as const, version: { versionNo: (top ?? 0) + 1 } }
    })

    // what stands in its way is said now, not once somebody has agreed to it
    const ahead = yield* among
    const write = withDb(
      transaction(
        Effect.gen(function* () {
          // The compile took real time, and what is being minted is an
          // immutable official record: whether they may still write one, and
          // whether this is still the draft, are asked of rows held here.
          const locked = yield* heldRow(functionId, as)
          if (locked.archivedAt !== null) return yield* new FormulaFunctionArchived()
          if (locked.draftRevision !== draftRevision) {
            return yield* new FormulaDraftConflict({ draftRevision: locked.draftRevision })
          }
          const { made, version } = yield* among
          if (made) return version
          const { id } = yield* query((k) =>
            k
              .insertInto('FormulaVersion')
              .values({
                tenantId,
                functionId,
                versionNo: version.versionNo,
                draftRevision,
                ...contentColumns(draft),
                ...identity,
                program: Buffer.from(program),
                programInterface: PROGRAM_INTERFACE,
                parametersSha256: semanticHashOfInput(parameters),
                toolchain: json(toolchain),
                exampleReport: json(report),
                publishedBy: userId,
                releaseName,
                releaseNotes,
              })
              .returning('id')
              .executeTakeFirstOrThrow(),
          )
          return { id, versionNo: version.versionNo }
        }),
      ),
    )
    return {
      /** what the formula is called; the publication has a name of its own */
      name: row.name,
      releaseName,
      releaseNotes,
      /** the number it gets as things stand, or has: `made` says it was written before */
      versionNo: ahead.version.versionNo,
      made: ahead.made,
      parameters: parameters satisfies NormalizedInputSchema,
      /** how many named examples came out as they say */
      examples: report.length,
      /** writes it, in a transaction of the caller's where there is one */
      write,
    }
  })

  const publish = Effect.fn('FormulaLibrary.publish')(function* (
    functionId: string,
    request: PublishRequest,
    as: Principal,
  ) {
    const { write } = yield* publication(functionId, request, as)
    const { id } = yield* write
    const published = yield* publishedVersion(as.tenantId, { versionId: id })
    if (published === undefined) return yield* Effect.die(new Error('a published version vanished'))
    return versionDetailDto(published)
  })

  return { publication, publish }
})
