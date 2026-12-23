/**
 * What the plugin of a language exports as its `./sandbox`: the way from a
 * source to a program, where the server can ask for it, and the help an editor
 * gives while somebody writes, where the language has any.
 */

import type { Json, LanguageConversation, SandboxModule } from '@qualy/sandbox/module'
import {
  foremostProblems,
  type FormulaCompilation,
  type FormulaProblem,
  type FormulaText,
  type FormulaToolchain,
} from './index.ts'

/** a compilation as it crosses to the server */
export interface CompiledFormula {
  /** base64; null when something in `problems` is an error */
  readonly program: string | null
  readonly problems: readonly FormulaProblem[]
  readonly toolchain: FormulaToolchain
}

/** what a language server is told of the formula, besides its text */
export type FormulaAbout = Pick<FormulaText, 'parameters'>

/** a language server for formulas; see `LanguageServer` of the sandbox */
export interface FormulaLanguageServer {
  readonly prepare?: (shared: string) => Promise<void>
  readonly conversation: (about: FormulaAbout, shared: string) => LanguageConversation
}

/** both are loaded where they are used and not before */
export interface LanguageInSandbox {
  readonly compiler: () => Promise<(text: FormulaText) => FormulaCompilation>
  /** null where this machine lacks what the server is made of */
  readonly languageServer?: () => Promise<FormulaLanguageServer | null>
}

export const languageInSandbox = ({
  compiler,
  languageServer,
}: LanguageInSandbox): SandboxModule => ({
  tool: async () => {
    const compile = await compiler()
    return (request) => {
      const { program, problems, toolchain } = compile(request as unknown as FormulaText)
      const compiled: CompiledFormula = {
        program: program === null ? null : Buffer.from(program).toString('base64'),
        problems: foremostProblems(problems),
        toolchain,
      }
      return compiled as unknown as Json
    }
  },
  ...(languageServer === undefined
    ? {}
    : {
        languageServer: async () => {
          const server = await languageServer()
          return (
            server && {
              ...(server.prepare === undefined ? {} : { prepare: server.prepare }),
              conversation: (about, shared) =>
                server.conversation(about as unknown as FormulaAbout, shared),
            }
          )
        },
      }),
})
