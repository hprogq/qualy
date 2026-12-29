import { closenessOf } from '@qualy/plugin-assessment/plugin'
import { type Told, wordsIn } from './told.ts'

// Which of somebody's other claims are worth holding against one at all.
//
// Two ways, because each is blind where the other sees: letters find a name
// and a number again, and meaning finds the same thing filed in other words
// or another language. What either has far up is far up.

/** how much of a claim's words are placed by what they mean */
const WORDS_MOST = 600

/** a claim in one stretch, for being placed by what it means */
export const stretchOf = (told: Told): string => wordsIn(told).join('，').slice(0, WORDS_MOST)

const alike = (a: readonly number[], b: readonly number[]) => {
  let [both, one, other] = [0, 0, 0]
  for (const [at, x] of a.entries()) {
    const y = b[at] ?? 0
    both += x * y
    one += x * x
    other += y * y
  }
  return one === 0 || other === 0 ? 0 : both / Math.sqrt(one * other)
}

/** from the most to the least, and among equals in the order they came */
const orderOf = (worth: readonly number[]) =>
  worth.map((_, at) => at).toSorted((a, b) => worth[b]! - worth[a]! || a - b)

/**
 * The places of the others, the nearest first. `vectors` has the claim's own
 * first and then one for each of the others, or is null where nobody could
 * be asked for them: the letters do it alone then.
 */
export const nearestFirst = (
  claim: Told,
  others: readonly Told[],
  vectors: readonly (readonly number[])[] | null,
): readonly number[] => {
  const letters = closenessOf(
    { name: claim.filed[0]?.value ?? claim.title, said: wordsIn(claim) },
    others.map(wordsIn),
  )
  const own = vectors?.[0]
  const meaning =
    vectors === null || own === undefined
      ? []
      : others.map((_, at) => alike(own, vectors[at + 1] ?? []))
  const worth = others.map(() => 0)
  for (const near of [letters, meaning]) {
    // one that has nothing in common stands nowhere, and not in the place it came in
    for (const [at, one] of orderOf(near).entries())
      if (near[one]! > 0) worth[one]! += 1 / (60 + at)
  }
  return orderOf(worth)
}
