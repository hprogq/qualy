/**
 * From a formula's source and its parameters to a program.
 *
 * The compiler is the official one, plain javascript that runs wherever this
 * does: in the author's browser while they write, and in the sandbox when the
 * server wants to know for itself. Both arrive at the same bytes.
 */

import {
  type FormulaCompilation,
  type FormulaText,
  type FormulaToolchain,
} from '@qualy/plugin-assessment-formula/language'
import { inspectProgram, usesFloats, withFixedMemory } from '@qualy/program'
import { kindOf, type InputSchema, type TextSchema } from '@qualy/value-schema'
import { EXPORTED, givenSource, wireSource } from './given.ts'
import type { Library } from './library.ts'
import { ASKS_OUTSIDE, INSTRUCTION_REFUSED, floatsIn, problemsOf } from './problems.ts'
import type { Compiler } from './start.ts'
import { usesIn } from './uses.ts'

export { libraryFrom, type Library } from './library.ts'
export { startedCompiler, type Compiler } from './start.ts'

const PRELUDE = 'moonbitlang/core/prelude'
const BUILTIN = 'moonbitlang/core/builtin'
const WIRE = 'qualy/wire'

/** the formula's own package, the file in it that its author wrote, and what that one is given */
export const PACKAGE = 'formula'
export const AUTHORED = 'formula.mbt'
export const GIVEN = 'given.mbt'

const PAGE = 64 * 1024
/** a formula of a hundred steps fits in one; this leaves it room for a list or two */
const PAGES = 4
/** what a text costs while it is handed over: its units, twice while the space for them grows */
const BYTES_PER_UNIT = 6
/** how long a text may be when its parameter does not say */
const TEXT_UNITS = 10_000

/** the memory a program is given: settled here, before it ever runs, by what it can be told */
const pagesFor = (parameters: InputSchema): number => {
  const units = Object.values(parameters.properties)
    .filter((schema): schema is TextSchema => kindOf(schema) === 'text')
    .reduce((sum, { maxLength }) => sum + (maxLength ?? TEXT_UNITS), 0)
  return PAGES + Math.ceil((units * BYTES_PER_UNIT) / PAGE)
}

/** names the author's own may not collide with, whichever file they are in */
const knownTo = (library: Library): ReadonlySet<string> => new Set([...library.types, 'Input'])

/** the declarations of what a formula with these parameters is given */
export const givenText = (library: Library, parameters: InputSchema): string =>
  givenSource(parameters, knownTo(library))

/** the last part of a package's name, which is what its files are called after */
const base = (name: string): string => name.slice(name.lastIndexOf('/') + 1)

/**
 * `compiler` has to be one nothing was compiled with before: it keeps what it
 * found wrong and says it again the next time.
 */
export const compileFormula = (
  compiler: Compiler,
  library: Library,
  { source, parameters }: FormulaText,
): FormulaCompilation => {
  const interfaceFile = (name: string): [string, Uint8Array] => [
    `/library/${name}/${base(name)}.mi`,
    library.interfaceOf(name),
  ]
  const direct = new Set([PRELUDE, BUILTIN, WIRE])
  const built = compiler.buildPackage({
    mbtFiles: [
      [GIVEN, givenText(library, parameters)],
      ['wire.mbt', wireSource(parameters, knownTo(library))],
      [AUTHORED, source],
    ],
    stdMiFiles: [interfaceFile(BUILTIN), interfaceFile(PRELUDE)],
    miFiles: [[`${interfaceFile(WIRE)[0]}:${base(WIRE)}`, library.interfaceOf(WIRE)]],
    indirectImportMiFiles: library.packages.filter((name) => !direct.has(name)).map(interfaceFile),
    target: 'wasm',
    pkg: PACKAGE,
    pkgSources: [`${PACKAGE}:/${PACKAGE}`],
    isMain: false,
    errorFormat: 'json',
    enableValueTracing: false,
    noOpt: false,
  })
  const toolchain: FormulaToolchain = { moonbit: library.compiler, library: library.identity }
  const problems = problemsOf(built.diagnostics, {
    authored: `/${PACKAGE}/${AUTHORED}`,
    source,
    given: `/${PACKAGE}/${GIVEN}`,
  })
  const uses = usesIn({ source, parameters })
  if (built.core === undefined || problems.some(({ severity }) => severity === 'error')) {
    return { program: null, problems, toolchain, uses }
  }
  const linked = compiler.linkCore({
    coreFiles: [...library.packages.map(library.codeOf), built.core],
    main: PACKAGE,
    pkgSources: [`${PACKAGE}:/${PACKAGE}`],
    target: 'wasm',
    exportedFunctions: EXPORTED,
    outputFormat: 'wasm',
    testMode: false,
    debug: false,
    noOpt: false,
    sourceMap: false,
    sources: {},
    stopOnMain: false,
  })
  const program = withFixedMemory(linked.result, pagesFor(parameters))
  const issues = inspectProgram(program)
  if (issues.includes('asks-for-imports')) {
    return { program: null, problems: [ASKS_OUTSIDE, ...problems], toolchain, uses }
  }
  if (issues.includes('differs-by-machine') || issues.includes('instruction-unknown')) {
    return { program: null, problems: [INSTRUCTION_REFUSED, ...problems], toolchain, uses }
  }
  if (issues.length > 0) throw new Error(`the linked formula is no program: ${issues.join(', ')}`)
  if (usesFloats(program)) {
    return { program: null, problems: [floatsIn(source), ...problems], toolchain, uses }
  }
  return { program, problems, toolchain, uses }
}
