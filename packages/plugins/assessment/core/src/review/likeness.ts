// Which of a person's other claims stand closest to the one being judged, by
// the words they were filed in. It only decides what is read first: names are
// typed by hand, so the same activity is written two ways and two activities
// the same, and whether they are one is for the reader to say (§32.122).

/** how much a word of the claim's own name weighs beside one of its other answers */
const NAME = 4

/** the pairs of neighbouring characters, without spaces and punctuation, whatever the script */
const pairsOf = (text: string): readonly string[] => {
  const plain = [
    ...text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\p{P}\p{S}\s]/gu, ''),
  ]
  return plain.slice(1).map((character, at) => plain[at]! + character)
}

/** how soon a pair that is there again says nothing new, and how much a long claim is held to its length */
const SOON = 1.2
const LENGTH = 0.75

/**
 * How close each of these stands to a claim: the pairs of characters they
 * have in common (BM25), a rare one weighing more than one most of them
 * share, and one in a few words more than one in many. The figures only
 * compare with one another.
 */
export const closenessOf = (
  claim: { readonly name: string; readonly said: readonly string[] },
  others: readonly (readonly string[])[],
): readonly number[] => {
  const asked = new Map<string, number>()
  for (const text of claim.said) for (const pair of pairsOf(text)) asked.set(pair, 1)
  for (const pair of pairsOf(claim.name)) asked.set(pair, NAME)
  const held = others.map((said) => {
    const pairs = said.flatMap(pairsOf)
    const times = new Map<string, number>()
    for (const pair of pairs) times.set(pair, (times.get(pair) ?? 0) + 1)
    return { times, length: pairs.length }
  })
  const usual = Math.max(1, held.reduce((sum, { length }) => sum + length, 0) / others.length)
  const weights = [...asked].map(([pair, weight]): readonly [string, number] => {
    const many = held.filter(({ times }) => times.has(pair)).length
    return [pair, weight * Math.log(1 + (others.length - many + 0.5) / (many + 0.5))]
  })
  return held.map(({ times, length }) =>
    weights.reduce((sum, [pair, weight]) => {
      const here = times.get(pair)
      if (here === undefined) return sum
      const damped = here + SOON * (1 - LENGTH + (LENGTH * length) / usual)
      return sum + (weight * here * (SOON + 1)) / damped
    }, 0),
  )
}
