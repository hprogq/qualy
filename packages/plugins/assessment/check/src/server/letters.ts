import { PAIRS } from './han-pairs.ts'

// When two ways of writing something are the same: what the program may say
// of words without understanding any of them.

const SIMPLIFIED = new Map<string, string>()
for (let at = 0; at < PAIRS.length; at += 2) SIMPLIFIED.set(PAIRS[at]!, PAIRS[at + 1]!)

/** widths, spaces and the shapes of quotes and dashes are not what a word says */
export const plain = (words: unknown): string =>
  String(words ?? '')
    .normalize('NFKC')
    .replace(/[\s"'`\u2018-\u201f\u3000]/gu, '')
    .replace(/[\u2010-\u2015\u2212]/gu, '-')
    .toLowerCase()

/** the letters and figures alone, in the simplified writing where there are two */
export const bare = (words: unknown): string =>
  [...plain(words)]
    .map((letter) => SIMPLIFIED.get(letter) ?? letter)
    .join('')
    .replace(/[^\p{L}\p{N}□]/gu, '')

/** how many letters have to change for one to become the other */
export const distance = (one: string, other: string): number => {
  const [a, b] = [[...one], [...other]]
  const row = Array.from({ length: b.length + 1 }, (_, n) => n)
  for (let i = 1; i <= a.length; i++) {
    let before = row[0]!
    row[0] = i
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j]!
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, before + (a[i - 1] === b[j - 1] ? 0 : 1))
      before = kept
    }
  }
  return row[b.length]!
}

/** a name in the letters of East Asia: a few of them, and one off is somebody else */
export const isHanName = (name: string): boolean => /^\p{sc=Han}{2,6}$/u.test(bare(name))

/** nearly all pairs of neighbouring letters: enough to say words come from a text */
const MOSTLY = 0.6

/**
 * Whether words stand in a text, as somebody who copied them would have them.
 *
 * Part by part, because what is copied is often put together from several
 * places, and with a little room, because who copies leaves things out. What
 * was added in brackets is not looked for, unless there is nothing else.
 */
export const standsIn = (text: string, words: string): boolean => {
  const all = bare(text)
  if (all === '') return true
  const beside = words.replace(/[（(][^（()）]*[）)]/gu, ' ')
  const pairs = (of: string) => new Set([...of].slice(1).map((letter, n) => [...of][n]! + letter))
  const held = pairs(all)
  return (bare(beside) === '' ? words : beside)
    .split(/[；;、，,|/\s]|\.{3}|…/u)
    .map(bare)
    .filter((part) => part !== '')
    .every((part) => {
      if (all.includes(part)) return true
      const own = pairs(part)
      return own.size > 0 && [...own].filter((pair) => held.has(pair)).length / own.size > MOSTLY
    })
}
