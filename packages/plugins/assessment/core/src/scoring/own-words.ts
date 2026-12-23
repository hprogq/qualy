import {
  I18N,
  normalizeAtomicSchema,
  type AtomicSchema,
  type NormalizedAtomicSchema,
  type SchemaI18nEntry,
} from '@qualy/value-schema'

// The words a determination is shown under. Read by the server for every
// form it hands out, and by the page that composes a question for the one
// it tries out, so the two never name a value differently.

const SAID = ['title', 'description'] as const

/**
 * A determination's schema in the words this question gave it.
 *
 * A formula may name its parameter in several languages, and a reader's own
 * language comes before the default. What an administrator typed on the
 * question sits where the default does, so a translated parameter would
 * outrank it: the reviewer would read the formula's name for the value and
 * never the question's. What was typed therefore stands in every language.
 * Words that are the formula's own, left as they were found, go on being
 * translated.
 */
export const inOwnWords = (
  schema: AtomicSchema,
  /** what the formula declares for the parameter this determination answers */
  parameter: AtomicSchema | undefined,
): NormalizedAtomicSchema => {
  const translated = Object.entries(schema[I18N] ?? {})
  const theirs = [parameter, ...Object.values(parameter?.[I18N] ?? {})]
  const typed = SAID.filter(
    (key) => schema[key] !== undefined && !theirs.some((words) => words?.[key] === schema[key]),
  )
  if (translated.length === 0 || typed.length === 0) return normalizeAtomicSchema(schema)
  return normalizeAtomicSchema({
    ...schema,
    [I18N]: Object.fromEntries(
      translated.map(([locale, words]): [string, SchemaI18nEntry] => [
        locale,
        Object.fromEntries(
          Object.entries(words).filter(([key]) => !(typed as readonly string[]).includes(key)),
        ),
      ]),
    ),
  })
}
