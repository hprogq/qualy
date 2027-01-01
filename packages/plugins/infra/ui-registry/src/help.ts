import { Context, Effect, Layer } from 'effect'
import type { SupportedLocale } from '@qualy/i18n-contract'
import { ExtensionPoint, Plugin, type PluginFeature } from '@qualy/plugin-kit'
import { isText, render, type Text } from '@qualy/text'
import type { HelpPart, HelpText, NamespacedId } from '@qualy/ui-contract'

// How the product is used, told once by the plugin that owns the pages.
//
// A topic is what somebody wants to get done, or a page whose parts want
// explaining. It is written for whoever answers a question about it, such as
// an assistant, and not for the screen: in English, with the names of keys,
// fields and pages taken from the messages the screen itself is drawn with.
// So it says "新建" where the key says that, in the language of the reader,
// and a key that is renamed is renamed in here as well.
//
// Whoever cannot open a page is told nothing of what is done there, and of a
// key that is not drawn for them they are told nothing either: a topic, or a
// part of one, says which permission it takes. What a plugin puts on a page
// of another one is told beside its component, and to whoever sees that.

/** writes a topic; what is put into it is a word of the screen, or a part of its own */
export const help = (
  parts: TemplateStringsArray,
  ...words: readonly (Text | string | HelpPart)[]
): HelpText => ({ parts: [...parts], words })

/** a part that only somebody with one of these permissions is told */
export const only =
  (...permissions: readonly string[]) =>
  (parts: TemplateStringsArray, ...words: readonly (Text | string | HelpPart)[]): HelpPart => ({
    permissions,
    text: help(parts, ...words),
  })

export interface HelpTopic {
  /** `plugin/what-it-is-about` */
  readonly id: NamespacedId
  /** what it is about, as somebody would look for it */
  readonly title: Text
  /** the pages it is told on; whoever can open none of them is not told of it */
  readonly pages: readonly NamespacedId[]
  /** to do it one of these permissions is needed, where the page is open to others as well */
  readonly permissions?: readonly string[]
  /** it is what somebody on these pages is likely to ask, in these words */
  readonly ask?: Text
  /** it is asked by whoever has one of these permissions, where others can only look */
  readonly askedBy?: readonly string[]
  readonly body: HelpText
}

export const HelpDeclarations = ExtensionPoint.make<HelpTopic>('@qualy/plugin-ui-registry/help', {
  phase: 'prepare',
})

export class UiHelp extends Context.Service<
  UiHelp,
  {
    /** every topic, in the order of the plugins */
    readonly topics: ReadonlyMap<string, HelpTopic>
  }
>()('@qualy/plugin-ui-registry/UiHelp') {}

/** what a text says to somebody with these permissions, in the words of the screen they have */
export const readHelp = (
  { parts, words }: HelpText,
  locale: SupportedLocale,
  may: ReadonlySet<string>,
): string => {
  const said = (word: HelpText['words'][number] | undefined): string => {
    if (word === undefined) return ''
    if (typeof word === 'string') return word
    if (isText(word)) return `“${render(word, { locale })}”`
    return word.permissions.some((one) => may.has(one)) ? readHelp(word.text, locale, may) : ''
  }
  return parts
    .map((part, at) => part + said(words[at]))
    .join('')
    .replace(/\n(?:[ \t]*\n)+/gu, '\n')
    .trim()
}

/** all that is written of it, with the parts not everybody is told */
const lengthOf = ({ parts, words }: HelpText): number =>
  Buffer.byteLength(parts.join('')) +
  words.reduce(
    (sum, word) =>
      sum + (typeof word === 'object' && 'permissions' in word ? lengthOf(word.text) : 0),
    0,
  )

/** declares a topic of this plugin's */
export const helpTopic = (topic: HelpTopic): PluginFeature =>
  Plugin.contribute(HelpDeclarations, topic)

/** longer than this it is two topics */
export const HELP_BYTES = 6 * 1024

export const compileHelp = (
  contributions: readonly { readonly pluginId: string; readonly value: HelpTopic }[],
) =>
  Layer.effect(
    UiHelp,
    Effect.gen(function* () {
      const topics = new Map<string, HelpTopic>()
      for (const { pluginId, value } of contributions) {
        const { id, pages, body } = value
        if (topics.has(id)) return yield* Effect.die(new Error(`the help on ${id} is given twice`))
        if (!pages.length)
          return yield* Effect.die(new Error(`${pluginId} gives help on ${id} on no page`))
        if (lengthOf(body) > HELP_BYTES)
          return yield* Effect.die(new Error(`the help on ${id} is too long`))
        topics.set(id, value)
      }
      return UiHelp.of({ topics })
    }),
  )

/** the registry's interpretation of what plugins told */
export const helpProvider = Plugin.provideExtension(HelpDeclarations, { compile: compileHelp })
