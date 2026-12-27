import type { SourceProblem } from '../code/editor-session.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { isError, problemWords } from '../words/compile-words.ts'
import * as m from '#messages'

/** how compiling stands, for whoever says it in a word */
export type CompileState = 'blank' | 'passed' | 'failed' | 'working' | 'unavailable'

export const compileStateOf = (compilation: Compilation): CompileState => {
  switch (compilation.state) {
    case 'blank':
    case 'working':
      return compilation.state
    case 'missing':
    case 'unavailable':
      return 'unavailable'
    case 'done':
      return compilation.compiled.program === null ? 'failed' : 'passed'
  }
}

/** how many things keep the source from being a formula */
export const errorsOf = (compilation: Compilation): number =>
  compilation.state === 'done' ? compilation.compiled.problems.filter(isError).length : 0

/** the state in words, for a line that has room for one sentence */
export const compileWords = (compilation: Compilation): string => {
  switch (compilation.state) {
    case 'blank':
      return m.editor_compileBlank()
    case 'working':
      return m.compile_working()
    case 'missing':
      return m.compile_missing()
    case 'unavailable':
      return m.compile_unavailable()
    case 'done': {
      const errors = errorsOf(compilation)
      return errors === 0 ? m.editor_compileReady() : m.verdict_errors({ count: errors })
    }
  }
}

/** the parameters the source never reads */
export const unusedOf = (compilation: Compilation): ReadonlySet<string> =>
  new Set(
    compilation.state === 'done'
      ? compilation.compiled.problems.flatMap(({ unused }) =>
          unused === undefined ? [] : [unused],
        )
      : [],
  )

/** what was found, in the reader's words and in the order it stands in the source */
export const problemsOf = (
  compilation: Compilation,
  language: FormulaLanguageClient | null,
): readonly SourceProblem[] =>
  compilation.state !== 'done'
    ? []
    : compilation.compiled.problems.map((problem) => ({
        severity: problem.severity,
        at: problem.at,
        ...problemWords(problem, compilation.compiled, language),
      }))
