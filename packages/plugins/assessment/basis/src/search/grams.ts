// What words are found by: pairs of neighbouring letters in scripts that
// write without room between words, and whole words in those that do not.

/** scripts without room between their words */
export const CLOSE =
  /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]+/gu
const WORD = /[\p{L}\p{M}\p{N}]+/gu

/** every pair and every word, each as often as it is there */
export const gramsOf = (text: string): readonly string[] => {
  const plain = text.normalize('NFKC').toLowerCase()
  const grams: string[] = []
  for (const [run] of plain.matchAll(CLOSE)) {
    const letters = [...run]
    if (letters.length === 1) grams.push(run)
    for (let at = 1; at < letters.length; at++) grams.push(letters[at - 1]! + letters[at]!)
  }
  for (const [word] of plain.replace(CLOSE, ' ').matchAll(WORD)) grams.push(word)
  return grams
}

export const distinctGrams = (text: string): readonly string[] => [...new Set(gramsOf(text))]
