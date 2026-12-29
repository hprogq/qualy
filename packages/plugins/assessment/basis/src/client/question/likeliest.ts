/** letters of a name without what is only between them, and without which year it is of */
const bare = (name: string) => [...name.replace(/[\s\p{P}\p{S}\d]/gu, '')]

/** as much of a name as has to be in another one for the two to be of one thing */
const LEAST = 0.6

/** of some charters the one that is called most like another: the same regulation of another year */
export const likeliest = (
  { title }: { readonly title: string },
  others: readonly { readonly id: string; readonly title: string }[],
): string | null => {
  const own = new Set(bare(title))
  let [best, worth]: [string | null, number] = [null, LEAST]
  for (const { id, title: name } of others) {
    const letters = new Set(bare(name))
    const both = [...letters].filter((letter) => own.has(letter)).length
    const alike = (2 * both) / Math.max(1, letters.size + own.size)
    if (alike > worth) [best, worth] = [id, alike]
  }
  return best
}
