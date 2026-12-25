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

/**
 * How close each of these stands to a claim: the pairs of characters they
 * have in common, a rare one weighing more than one most of them share. The
 * figures only compare with one another.
 */
export const closenessOf = (
  claim: { readonly name: string; readonly said: readonly string[] },
  others: readonly (readonly string[])[],
): readonly number[] => {
  const asked = new Map<string, number>()
  for (const text of claim.said) for (const pair of pairsOf(text)) asked.set(pair, 1)
  for (const pair of pairsOf(claim.name)) asked.set(pair, NAME)
  const held = others.map((said) => new Set(said.flatMap(pairsOf)))
  const weights = [...asked].map(([pair, weight]): readonly [string, number] => {
    const many = held.filter((pairs) => pairs.has(pair)).length
    return [pair, weight * Math.log(1 + others.length / (1 + many))]
  })
  return held.map((pairs) =>
    weights.reduce((sum, [pair, weight]) => (pairs.has(pair) ? sum + weight : sum), 0),
  )
}
