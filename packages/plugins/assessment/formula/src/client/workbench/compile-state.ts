import type { SourceProblem } from '../code/editor-session.ts'
import type { FormulaLanguageClient } from '../language/index.ts'
import type { Compilation } from '../language/use-compilation.ts'
import { isError, problemWords } from '../words/compile-words.ts'
import type { Tone } from './workbench-parts.tsx'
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

export const compileTone = (state: CompileState): Tone =>
  ({
    blank: 'quiet',
    passed: 'good',
    failed: 'bad',
    working: 'working',
    unavailable: 'warn',
  })[state] as Tone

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
      const errors = compilation.compiled.problems.filter(isError).length
      return errors === 0 ? m.editor_compileReady() : m.editor_compileFailedCount({ count: errors })
    }
  }
}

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
        words: problemWords(problem, compilation.compiled, language),
      }))
