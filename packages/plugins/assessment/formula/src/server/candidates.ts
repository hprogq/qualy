import { Effect, Layer } from 'effect'
import { FormulaCandidates } from '../plugin.ts'
import { FormulaLibrary } from './index.ts'

// The narrow face for a formula somebody else proposes. Its one act is the
// library's own, so a candidate is compiled and tried by exactly the code
// that compiles and tries an author's draft: there is no second road into
// the compiler and no second evaluator for a source that did not start in
// the editor.

export const make = Effect.fn('FormulaCandidates.make')(function* () {
  const library = yield* FormulaLibrary
  return FormulaCandidates.of({
    evaluate: (sourceTs, cases, as) => library.evaluateCandidate(sourceTs, cases, as),
  })
})

export const candidatesLayer = Layer.effect(FormulaCandidates, make())
