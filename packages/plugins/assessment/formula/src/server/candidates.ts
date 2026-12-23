import { Effect, Layer } from 'effect'
import { FormulaCandidates, type DraftPreview, type ScoringFormula } from '../plugin.ts'
import { decodeFormulaConfig, FORMULA_REF } from '../scoring/formula-calculator.ts'
import {
  BindableFormulaCatalog,
  FormulaNotOffered,
  type BindableFormulaVersion,
} from './binding-catalog.ts'
import { FormulaSettings } from './config.ts'
import { FormulaLibrary } from './library.ts'

// The narrow face for a formula somebody else proposes. Evaluation and
// publication are the library's own, so a candidate is compiled and tried by
// exactly the code that compiles and tries an author's draft: there is no
// second road into the compiler and no second evaluator for a source that
// did not start in the editor.

const scoringBy = (version: BindableFormulaVersion): ScoringFormula => ({
  functionId: version.functionId,
  name: version.functionName,
  versionNo: version.versionNo,
  inputSchema: version.inputSchema,
  calculator: { ref: FORMULA_REF, config: { versionId: version.versionId } },
})

export const make = Effect.fn('FormulaCandidates.make')(function* () {
  const library = yield* FormulaLibrary
  const catalog = yield* BindableFormulaCatalog
  const { authoring } = yield* FormulaSettings
  return FormulaCandidates.of({
    search: (search, page, as) =>
      library.listFunctions(as.tenantId, { search, page: String(page), limit: '20' }, as).pipe(
        Effect.map((result) => ({
          ...result,
          items: result.items.map(
            ({ id, name, description, status, draftRevision, latestVersionNo }) => ({
              id,
              name,
              description,
              status,
              draftRevision,
              latestVersionNo,
            }),
          ),
        })),
      ),
    createDraft: ({ name, source, tests }, as) =>
      library.createCandidateDraft({ name, draftSourceTs: source, tests }, as).pipe(
        Effect.map((row) => ({
          functionId: row.id,
          draftRevision: row.draftRevision,
          name: row.name,
        })),
      ),
    saveDraft: ({ functionId, baseRevision, source, tests, ref }, as) =>
      library
        .updateDraft(
          as.tenantId,
          functionId,
          {
            expectedDraftRevision: baseRevision,
            draftSourceTs: source,
            draftTests: tests,
            candidate: { ref, edited: false },
          },
          as,
        )
        .pipe(
          Effect.map((row) => ({
            functionId: row.id,
            draftRevision: row.draftRevision,
            name: row.name,
          })),
        ),
    evaluate: (sourceTs, cases, as) => library.evaluateCandidate(sourceTs, cases, as),
    savedFrom: (id, revision, ref, source, as) =>
      library.getDraftRevision(as.tenantId, id, revision, as).pipe(
        Effect.match({
          onFailure: () => null,
          onSuccess: ({ savedBy, candidate, sourceTs }) =>
            savedBy === as.userId && candidate?.ref === ref && sourceTs === source
              ? { edited: candidate.edited }
              : null,
        }),
      ),
    readDraft: (functionId, as) =>
      Effect.gen(function* () {
        const { function: draft } = yield* library.getFunction(as.tenantId, functionId, as)
        const latest =
          draft.latestVersionNo === null
            ? null
            : yield* library.getVersion(as.tenantId, functionId, draft.latestVersionNo, as).pipe(
                // the function was just read as this author's, so its newest
                // version is there: anything else is a defect
                Effect.catchTag('ASSESSMENT_FORMULA_VERSION_NOT_FOUND', (missing) =>
                  Effect.die(missing),
                ),
              )
        return {
          functionId,
          name: draft.name,
          archived: draft.status === 'archived',
          draftRevision: draft.draftRevision,
          draftSourceTs: draft.draftSourceTs,
          draftTests: draft.draftTests,
          latestVersion:
            latest === null
              ? null
              : {
                  versionNo: latest.versionNo,
                  contractSha256: latest.contractSha256,
                  // the version row keeps the contract publication proved
                  inputSchema: latest.inputSchema as DraftPreview['inputSchema'],
                  outputSchema: latest.outputSchema as DraftPreview['outputSchema'],
                },
        }
      }),
    publication: ({ functionId, revision, name, notes }, as) =>
      library.publication(
        as.tenantId,
        functionId,
        { expectedDraftRevision: revision, releaseName: name, releaseNotes: notes },
        as,
      ),
    bindable: (functionId, versionNo, as) =>
      authoring
        ? catalog
            .offeredOf(as.tenantId, as.userId, functionId, versionNo)
            .pipe(Effect.map(scoringBy))
        : Effect.fail(new FormulaNotOffered({ reason: 'binding-closed' })),
    bound: ({ ref, config }, as) => {
      const names = ref === FORMULA_REF ? decodeFormulaConfig(config) : undefined
      if (names === undefined) return Effect.succeed(null)
      return Effect.map(
        catalog.currentBinding(as.tenantId, names.versionId, as.userId),
        (current) =>
          current && {
            ...scoringBy(current.version),
            own: authoring && current.bindableForNew,
          },
      )
    },
  })
})

export const candidatesLayer = Layer.effect(FormulaCandidates, make())
