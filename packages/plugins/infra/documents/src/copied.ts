import type { Place } from './document.ts'

// A page as a model writes it down when it is asked for every line with where
// it stands: four numbers, in thousandths of the page, and then the words.
//
// A model made for letters keeps to no shape. It answers as it was asked, or
// with the place under one name and the words under another, or with a place
// and its words one after the other, whole or broken off. So four numbers and
// the words beside them are a line, however they are put.

export interface WrittenLine {
  readonly text: string
  /** null where it named none, or one that is not on the page */
  readonly place: Place | null
}

const FOUR = /-?\d+(?:\.\d+)?(?:\s*[,，]\s*-?\d+(?:\.\d+)?){3}/u
const PLACED = new RegExp(`^\\s*(${FOUR.source})\\s*[:：,，]?\\s*`, 'u')
const ONLY_PLACE = new RegExp(`^\\s*[[(]?\\s*${FOUR.source}\\s*[\\])]?\\s*[:：]?\\s*$`, 'u')

const placeOf = (said: string): Place | null => {
  const [l, t, r, b] = said.split(/[,，]/u).map(Number) as [number, number, number, number]
  const within = [l, t, r, b].every((edge) => edge >= -5 && edge <= 1005)
  return within && r > l && b > t ? [l, t, r, b] : null
}

/** a line as it is answered: where it stands, and then its words */
export const lineOf = (said: string): WrittenLine => {
  const found = PLACED.exec(said)
  return found
    ? { text: said.slice(found[0].length).trim(), place: placeOf(found[1]!) }
    : { text: said.trim(), place: null }
}

const STRING = /"((?:[^"\\]|\\.)*)"(\s*:)?/gu

/** the strings of an answer that are not the name of something */
const wordsIn = (piece: string): readonly string[] =>
  [...piece.matchAll(STRING)].flatMap(([, said, names]) =>
    names === undefined ? [said!.replaceAll('\\"', '"').replaceAll('\\\\', '\\')] : [],
  )

/** a place that stands by itself belongs to the words after it */
const paired = (said: readonly string[]): readonly string[] => {
  const lines: string[] = []
  let place = ''
  for (const one of said) {
    if (ONLY_PLACE.test(one)) place = `${FOUR.exec(one)![0]} `
    else {
      lines.push(place + one)
      place = ''
    }
  }
  return lines
}

/** every line of an answer that says where it stands */
export const linesIn = (
  answer: string,
): readonly { readonly text: string; readonly place: Place }[] => {
  const pieces = answer.match(/\{[^{}]*\}?/gu) ?? []
  const objects = pieces.filter((piece) => FOUR.test(piece))
  const said =
    objects.length > 1
      ? objects.flatMap((piece) => {
          const words = wordsIn(piece)
          const whole = words.map(lineOf).filter(({ text, place }) => place !== null && text !== '')
          if (whole.length > 0) return whole
          const text = words.find((one) => one.trim() !== '' && !FOUR.test(one))
          const [place] = FOUR.exec(piece) ?? []
          return text === undefined || place === undefined ? [] : [lineOf(`${place} ${text}`)]
        })
      : paired(wordsIn(answer)).map(lineOf)
  return said.flatMap(({ text, place }) => (text === '' || place === null ? [] : [{ text, place }]))
}
