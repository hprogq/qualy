import { type Told, wordsIn } from './told.ts'

// Numbers a document is known by: two that are the same to the last figure
// belong to one document, however differently somebody wrote down the rest.

/** letters and figures without room between them, and the strokes inside a number */
const RUN = /[A-Z0-9][A-Z0-9/._-]*[A-Z0-9]/g
/** shorter ones are counts, sums and years, and stand everywhere */
const LETTERS_LEAST = 6
const FIGURES_LEAST = 5

/** a day written with strokes, by itself or in a span of them */
const DAY = /(?<!\d)(?:19|20)\d{2}[-/._]\d{1,2}[-/._]\d{1,2}(?!\d)/g
/** and one in figures alone */
const isDay = (run: string) => {
  const day = /^(?:19|20)\d{2}(\d{2})(\d{2})$/.exec(run)
  return day !== null && Number(day[1]) <= 12 && Number(day[2]) <= 31
}

/** the numbers in some words, each by its letters and figures alone */
export const numbersIn = (texts: readonly string[]): ReadonlySet<string> =>
  new Set(
    texts
      .flatMap((text) => text.normalize('NFKC').toUpperCase().replace(DAY, ' ').match(RUN) ?? [])
      .map((run) => run.replace(/[/._-]/g, ''))
      .filter(
        (run) =>
          run.length >= LETTERS_LEAST &&
          (run.match(/\d/g)?.length ?? 0) >= FIGURES_LEAST &&
          !isDay(run),
      ),
  )

/** a number that stands in more of somebody's claims than this is theirs, and no document's */
const CLAIMS_MOST = 2

/** for each of the others, the numbers it has in common with a claim */
export const numbersShared = (
  claim: Told,
  others: readonly Told[],
  /** numbers that are the person's own, or their institution's */
  known: readonly string[],
): readonly (readonly string[])[] => {
  const own = numbersIn(wordsIn(claim))
  const theirs = numbersIn(known)
  const held = others.map((other) => numbersIn(wordsIn(other)))
  const telling = [...own].filter(
    (number) =>
      !theirs.has(number) && held.filter((numbers) => numbers.has(number)).length <= CLAIMS_MOST,
  )
  return held.map((numbers) => telling.filter((number) => numbers.has(number)))
}
