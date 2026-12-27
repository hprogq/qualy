/**
 * What another suite needs of this plugin: its services over the very code the
 * product runs, and a language to write formulas in. The language is the made-up
 * one of `./plain.ts`, whose compiler is a few lines, and its sandbox is the
 * test's own process. A suite about a real language or a real sandbox brings
 * those instead.
 */

import { scoringUsesLayer } from '@qualy/plugin-assessment/server/scoring-uses'
import { sandboxInProcess } from '@qualy/plugin-sandbox/testkit'
import { Layer } from 'effect'
import { FormulaLanguages, type FormulaLanguage } from '../language/plugin.ts'
import { servicesLayer } from '../server/services.ts'
import { PLAIN } from './plain.ts'
import plainInSandbox from './plain-sandbox.ts'

export { PLAIN } from './plain.ts'

/** the formula library's services, for tools that author and share formulas through them */
export { FormulaLibrary } from '../server/library.ts'
export { FormulaTemplateLibrary } from '../server/template-library.ts'
export { emptyContent } from '../content.ts'

/** what a question is scored by a formula with, for a suite that assembles the engine */
export { formula1 } from '../scoring/formula-calculator.ts'
export { formulaAuthoringPolicy } from '../scoring/authoring-policy.ts'

/** the plugin the made-up language would come with */
export const PLAIN_PLUGIN = '@qualy/plugin-plain'

/** the languages of an assembly that has these */
export const languagesOf = (...languages: readonly FormulaLanguage[]) =>
  Layer.succeed(FormulaLanguages, new Map(languages.map((one) => [one.id, one])))

/** the made-up language, and the sandbox its compiler and its programs run in */
export const plainLanguageLayer = Layer.merge(
  languagesOf({ ...PLAIN, plugin: PLAIN_PLUGIN }),
  sandboxInProcess(new Map([[PLAIN_PLUGIN, plainInSandbox]])),
)

/** the services without a sandbox and without a language, for a suite that brings its own */
export const formulaServicesLayer = servicesLayer.pipe(Layer.provide(scoringUsesLayer))

/**
 * The services with the made-up language. The suite brings what they stand on:
 * rbac, audit, and a database holding this plugin's tables and the rounds'.
 */
export const formulaTestLayer = formulaServicesLayer.pipe(Layer.provideMerge(plainLanguageLayer))
