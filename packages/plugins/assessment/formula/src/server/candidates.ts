import { Effect, Layer } from 'effect'
import { BadRequest, carriesUnstorableText } from '@qualy/api-kit/schema'
import { FormulaLanguages, type FormulaLanguage } from '../language/plugin.ts'
import type { FormulaContent } from '../content.ts'
import { FormulaCandidates, type ScoringFormula, type WrittenDraft } from '../plugin.ts'
import { decodeFormulaConfig, FORMULA_REF } from '../scoring/formula-calculator.ts'
import { BindableFormulaCatalog, type BindableFormulaVersion } from './binding-catalog.ts'
import { FormulaLibrary } from './library.ts'
import { contentSha256, readContent, readText } from './library/content.ts'

// The narrow face for a formula somebody else proposes. Trying and publishing
// are the library's own, so a candidate is compiled and tried by exactly the
// code that publishes an author's draft: there is no second road into the
// compiler for a source that did not start in the editor.

const scoringBy = (version: BindableFormulaVersion): ScoringFormula => ({
  functionId: version.functionId,
  name: version.functionName,
  description: version.functionDescription,
  versionNo: version.versionNo,
  parameters: version.parameters,
  calculator: { ref: FORMULA_REF, config: { versionId: version.versionId } },
})

const written = ({
  id,
  draftRevision,
  name,
}: {
  readonly id: string
  readonly draftRevision: number
  readonly name: string
}): WrittenDraft => ({ functionId: id, draftRevision, name })

const declared = ({ id, name, guide }: FormulaLanguage) => ({ id, name, guide })

/** every request is asked this at the door of the api, and a neighbour comes by another one */
const storable = <Given>(given: Given): Effect.Effect<Given, BadRequest> =>
  carriesUnstorableText(given)
    ? Effect.fail(new BadRequest({ message: 'the formula carries text that cannot be stored' }))
    : Effect.succeed(given)

const make = Effect.gen(function* () {
  const library = yield* FormulaLibrary
  const catalog = yield* BindableFormulaCatalog
  const languages = yield* FormulaLanguages
  return FormulaCandidates.of({
    languages: [...languages.values()].map(declared),
    search: (search, page, as) =>
      library.listFunctions({ search, page: String(page), limit: '20' }, as),
    createDraft: ({ name, ...given }, as) =>
      storable({ name, ...given }).pipe(
        Effect.andThen(readContent(given)),
        Effect.flatMap((content) => library.createFunction({ name, content }, as)),
        Effect.map(written),
      ),
    saveDraft: ({ functionId, baseRevision, source, parameters, examples }, as) =>
      storable({ source, parameters, examples }).pipe(
        Effect.flatMap((draft) =>
          library.updateDraft(functionId, { expectedDraftRevision: baseRevision, draft }, as),
        ),
        Effect.map(written),
      ),
    evaluate: (given, as) =>
      storable(given).pipe(Effect.flatMap((formula) => library.evaluate(formula, as))),
    savedOver: Effect.fnUntraced(function* (functionId, baseRevision, given, as) {
      const stateAt = (revision: number) =>
        library.getDraftRevision(functionId, revision, as).pipe(Effect.orElseSucceed(() => null))
      const saved = yield* stateAt(baseRevision + 1)
      if (saved?.savedBy !== as.userId) return null
      // read the way they are kept, so that the same said otherwise is the same
      const { source, parameters = saved.parameters } = given
      const text = yield* readText({ source, parameters }).pipe(Effect.orElseSucceed(() => null))
      const holds = (state: FormulaContent) =>
        text !== null && contentSha256({ ...state, ...text }) === contentSha256(state)
      if (!holds(saved)) return null
      const before = yield* stateAt(baseRevision)
      return {
        parameters: saved.parameters,
        examples: saved.examples,
        before: before && { same: holds(before), examples: before.examples },
      }
    }),
    readDraft: Effect.fnUntraced(function* (functionId, as) {
      const { function: saved } = yield* library.getFunction(functionId, as)
      const latest =
        saved.latestVersionNo === null
          ? null
          : yield* library.getVersion(functionId, saved.latestVersionNo, as).pipe(
              // the function was just read as this author's, so its newest
              // version is there: anything else is a defect
              Effect.catchTag('ASSESSMENT_FORMULA_VERSION_NOT_FOUND', (missing) =>
                Effect.die(missing),
              ),
            )
      return {
        functionId,
        name: saved.name,
        archived: saved.status === 'archived',
        draftRevision: saved.draftRevision,
        ...saved.draft,
        latestVersion: latest && { versionNo: latest.versionNo, parameters: latest.parameters },
      }
    }),
    publication: ({ functionId, revision, name, notes }, as) =>
      library.publication(
        functionId,
        { expectedDraftRevision: revision, releaseName: name, releaseNotes: notes },
        as,
      ),
    bindable: (functionId, versionNo, as) =>
      catalog.offeredOf(as.tenantId, as.userId, functionId, versionNo).pipe(Effect.map(scoringBy)),
    bound: ({ ref, config }, as) => {
      const names = ref === FORMULA_REF ? decodeFormulaConfig(config) : undefined
      if (names === undefined) return Effect.succeed(null)
      return Effect.map(
        catalog.currentBinding(as.tenantId, names.versionId, as.userId),
        (current) => current && { ...scoringBy(current.version), own: current.bindableForNew },
      )
    },
  })
})

export const candidatesLayer = Layer.effect(FormulaCandidates, make)
