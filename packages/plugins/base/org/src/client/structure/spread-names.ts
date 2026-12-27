// Names written down one to a line, where a line may stand for a run of them:
// "Class {1-14}" is fourteen classes, and "Class {01-14}" numbers them in two
// figures.

/** as many units as are made at a time; the server takes no more */
export const MOST_AT_ONCE = 200

const RUN = /[{｛](\d{1,4})\s*[-–—~～]\s*(\d{1,4})[}｝]/

export const spreadNames = (text: string): readonly string[] =>
  text.split('\n').flatMap((line) => {
    const words = line.trim()
    if (words === '') return []
    const run = RUN.exec(words)
    if (run === null) return [words]
    const [from, to] = [Number(run[1]), Number(run[2])]
    // as many figures as the first one is written in, where it is padded
    const figures = run[1]!.startsWith('0') ? run[1]!.length : 1
    const count = Math.min(MOST_AT_ONCE + 1, Math.max(0, to - from + 1))
    return Array.from({ length: count }, (_, at) =>
      words.replace(run[0], String(from + at).padStart(figures, '0')),
    )
  })

/** the ones that are there more than once, or already taken where they would stand */
export const namesRepeated = (
  names: readonly string[],
  taken: ReadonlySet<string>,
): readonly string[] => [
  ...new Set(names.filter((name, at) => taken.has(name) || names.indexOf(name) < at)),
]

/** a year in a name and the next one: what a new year's structure is copied for */
export const yearIn = (name: string): readonly [year: string, next: string] | null => {
  const year = /(?:19|20)\d{2}/.exec(name)?.[0]
  return year === undefined ? null : [year, String(Number(year) + 1)]
}
