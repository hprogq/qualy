import { Effect, Layer } from 'effect'
import { FormulaCandidates, type DraftPreview } from '../plugin.ts'
import { FormulaLibrary } from './index.ts'

// The narrow face for a formula somebody else proposes. Evaluation is the
// library's own, so a candidate is compiled and tried by exactly the code
// that compiles and tries an author's draft: there is no second road into
// the compiler and no second evaluator for a source that did not start in
// the editor.

export const make = Effect.fn('FormulaCandidates.make')(function* () {
  const library = yield* FormulaLibrary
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
    advanceDraft: library.advanceCandidateDraft,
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
  })
})

export const candidatesLayer = Layer.effect(FormulaCandidates, make())
