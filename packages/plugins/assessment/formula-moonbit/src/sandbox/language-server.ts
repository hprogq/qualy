/**
 * The makers' own language server, of the build that made the compiler.
 *
 * It sees a formula as they see any package: a directory with the author's
 * text in it, and beside it the declarations of what the text is given, the
 * same the formula is compiled with. `scripts/toolchain.ts` fetches it.
 */

import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { FormulaLanguageServer } from '@qualy/plugin-assessment-formula/language/sandbox'
import { AUTHORED, GIVEN, PACKAGE, givenText } from '../compiler/index.ts'
import { LIBRARY, readLibrary } from '../compiler/node.ts'

const TOOLCHAIN = path.join(import.meta.dirname, '..', '..', 'toolchain')

/** what the tools find in a home of theirs, and that is all they are to find */
const around = (home: string): Readonly<Record<string, string>> => ({
  MOON_HOME: home,
  HOME: home,
  PATH: path.join(home, 'bin'),
  // they insist on a program that runs others, and never run one here
  MOONRUN_OVERRIDE: '/usr/bin/true',
})

const PREPARED_WITHIN_MS = 60_000

/**
 * The library as the tools want to find it: built, and checked once. A server
 * that finds it so has nothing to do before it answers.
 */
const prepare = async (home: string): Promise<void> => {
  const library = path.join(home, 'lib', 'core')
  fs.cpSync(path.join(TOOLCHAIN, 'library'), library, { recursive: true })
  fs.symlinkSync(path.join(TOOLCHAIN, 'bin'), path.join(home, 'bin'))
  const moon = async (...args: readonly string[]): Promise<void> => {
    await promisify(execFile)(path.join(home, 'bin', 'moon'), ['-C', library, ...args], {
      env: around(home),
      timeout: PREPARED_WITHIN_MS,
      killSignal: 'SIGKILL',
    })
  }
  await moon('bundle', '--warn-list', '-a', '--target', 'wasm')
  await moon('check', '--no-mbti', '--target', 'all', '--warn-list', '-all')
}

/** a type is called by its name alone, as a formula calls it */
const say = (words: string): string => words.replace(/@(?:\w+\/)*\w+\.(?=[A-Z])/g, '')

/** the marks the makers put between the parts of a file, which mean nothing here */
const laidOut = (text: string): string => text.replace(/^\/\/\/\|\r?\n/gm, '')

/** null where the tools were not fetched, or the makers publish none for the machine */
export const languageServer = (): FormulaLanguageServer | null => {
  if (!fs.existsSync(path.join(TOOLCHAIN, 'made.json'))) return null
  const library = readLibrary(LIBRARY)
  return {
    prepare,
    conversation: ({ parameters }, home) => ({
      command: path.join(home, 'bin', 'moon-lsp'),
      args: ['--stdio'],
      // it goes about its work with 70
      memoryMb: 256,
      env: around(home),
      language: 'moonbit',
      document: `${PACKAGE}/${AUTHORED}`,
      files: {
        'moon.mod': 'name = "qualy/draft"\n\npreferred_target = "wasm"\n',
        [`${PACKAGE}/moon.pkg`]: '',
        [`${PACKAGE}/${GIVEN}`]: givenText(library, parameters),
      },
      say,
      laidOut,
    }),
  }
}
