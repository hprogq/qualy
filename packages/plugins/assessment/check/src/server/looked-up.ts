import type { ClaimAtHand } from '@qualy/plugin-assessment/plugin'
import type { Sheet } from './sheets.ts'

// The words a claim is looked up by in the lists of its institution: what was
// filed, where somebody wrote it, and what the material says, a stretch at a
// time. The one is short and may be wrong, the other has everything in it.

/** as long as one stretch of the material is, and as many of them as are looked up */
const STRETCH = 500
const STRETCHES = 5
/** what somebody wrote into a field says a name only where it is no longer than this */
const NAME_LONGEST = 200

const isWritten = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= NAME_LONGEST

export const wordsToLookUp = (
  { question }: Pick<ClaimAtHand, 'question'>,
  sheets: readonly Sheet[],
): readonly string[] => {
  const filed = question.fields.flatMap(({ schema, value }) =>
    'enum' in schema || !isWritten(value) ? [] : [value],
  )
  const stretches: string[] = []
  for (const { text } of sheets.flatMap(({ lines }) => lines)) {
    const last = stretches.at(-1)
    if (last !== undefined && last.length + text.length < STRETCH) {
      stretches[stretches.length - 1] = `${last} ${text}`
    } else if (stretches.length < STRETCHES) stretches.push(text)
    else break
  }
  return [...new Set([...filed, ...stretches])]
}
