import { createHash } from 'node:crypto'

/**
 * A name of its own for a new part of a question: a field, an option, a step.
 *
 * Made from what the part is, and never at random. A question is worked out
 * once for its card and again when somebody has decided, and only what comes
 * to the very same is saved.
 */
export const named = (
  prefix: string,
  taken: { has: (name: string) => boolean },
  ...words: readonly (string | number)[]
): string => {
  for (let turn = 0; ; turn += 1) {
    const digest = createHash('sha256')
      .update(JSON.stringify([...words, turn]))
      .digest('hex')
    const name = prefix + digest.slice(0, 12)
    if (!taken.has(name)) return name
  }
}
