/** where a sentence ends inside of what a clause says */
const ENDS = /[。；;！!？?](?:[”"』」)）]?)|\n/gu
export const cutsIn = (body: string): readonly number[] =>
  [...body.matchAll(ENDS)]
    .map((found) => found.index + found[0].length)
    .filter((at) => body.slice(at).trim() !== '')
