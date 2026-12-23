/**
 * How a plugin brings a language that formulas are written in.
 *
 * The library names none and prefers none. A language says here what the
 * server has to know of it; how a source becomes a program is the plugin's
 * `./sandbox` (`./sandbox.ts`), which is found by the plugin's own name.
 */

import { ExtensionPoint, Plugin, type Contributed, type PluginFeature } from '@qualy/plugin-kit'
import { Context, Layer } from 'effect'

export interface FormulaLanguageDeclaration {
  /** kept beside every formula that is written in it, and so never changed */
  readonly id: string
  /** a name of its own, the same in whatever language people read */
  readonly name: string
  /** for a model that writes formulas: how one is written, all of it */
  readonly guide: string
}

export interface FormulaLanguage extends FormulaLanguageDeclaration {
  /** the plugin that brought it */
  readonly plugin: string
}

export const FormulaLanguageDeclarations = ExtensionPoint.make<FormulaLanguageDeclaration>(
  '@qualy/plugin-assessment-formula/languages',
  { phase: 'prepare' },
)

/** the languages this assembly has, by their id */
export class FormulaLanguages extends Context.Service<
  FormulaLanguages,
  ReadonlyMap<string, FormulaLanguage>
>()('@qualy/plugin-assessment-formula/FormulaLanguages') {}

const LANGUAGE_ID = /^[a-z][a-z0-9-]{0,31}$/

export const compileLanguages = (
  contributions: readonly Contributed<FormulaLanguageDeclaration>[],
): ReadonlyMap<string, FormulaLanguage> => {
  const languages = new Map<string, FormulaLanguage>()
  for (const { pluginId: plugin, value } of contributions) {
    if (!LANGUAGE_ID.test(value.id)) {
      throw new Error(`${plugin} calls its formula language "${value.id}", which is no id`)
    }
    const other = languages.get(value.id)
    if (other !== undefined) {
      throw new Error(
        `two plugins bring the formula language "${value.id}": ${other.plugin} and ${plugin}`,
      )
    }
    languages.set(value.id, { ...value, plugin })
  }
  return languages
}

export const Formulas = {
  /** says that this plugin brings a language */
  language: (declaration: FormulaLanguageDeclaration): PluginFeature =>
    Plugin.contribute(FormulaLanguageDeclarations, declaration),

  provider: Plugin.provideExtension(FormulaLanguageDeclarations, {
    compile: (contributions) => Layer.succeed(FormulaLanguages, compileLanguages(contributions)),
  }),
}
