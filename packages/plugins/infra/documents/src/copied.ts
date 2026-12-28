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

type Placed = { readonly text: string; readonly place: Place }

/** the lines of an answer whose quotes and brackets are where they belong */
const written = (answer: string): readonly Placed[] => {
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

/** four numbers where something begins, and not in the middle of some words */
const BEGINS = new RegExp(`(?<=[[({"'\\n]\\s*|^\\s*)${FOUR.source}`, 'gu')
/** the quotes, brackets and names an answer is put together with */
const JOINTS = `(?:"[^"\\\\]{1,20}"\\s*:|[\\s\\[\\](){},，:："'])*`
const ONLY_JOINTS = new RegExp(`^${JOINTS}$`, 'u')
/** the other two corners of a place that was given all four */
const CORNERS = /^(?:\s*[,，]\s*-?\d+(?:\.\d+)?){4}(?=\s*["'\])])/u
/** what stands between a place and its words: joints up to the quote they begin with, or hardly anything */
const UP_TO = new RegExp(`^(?:${JOINTS}["']|\\s*[\\])]?\\s*[,，:：]?\\s*)`, 'u')
/** where something else begins that has words of its own */
const NEXT = /(?<!\\)["']\s*[\])},，:：][\s[\](){},，:：]*["'].*$/su
/** and after them: the quote they end with, and joints up to the next place */
const FROM = new RegExp(`(?<!\\\\)["']${JOINTS}$`, 'u')

/** the same of one that lost some of them: the words are what stands between one place and the next */
const between = (answer: string): readonly Placed[] => {
  const places = [...answer.matchAll(BEGINS)]
  return places.flatMap((found, at) => {
    const place = placeOf(found[0])
    const after = answer
      .slice(found.index + found[0].length, places[at + 1]?.index ?? answer.length)
      .replace(CORNERS, '')
    // the same place said twice has its words after the second
    if (place === null || ONLY_JOINTS.test(after)) return []
    const words = after
      .replace(UP_TO, '')
      .replace(NEXT, '')
      .replace(FROM, '')
      .replaceAll('\\"', '"')
      .trim()
    return words === '' ? [] : [{ text: words, place }]
  })
}

const lettersIn = (lines: readonly Placed[]): number =>
  lines.reduce((sum, { text }) => sum + (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0), 0)

/** as much of the words as a reading by the quotes has to find to be the one that is taken */
const MOST_OF_IT = 0.9

/** every line of an answer that says where it stands */
export const linesIn = (answer: string): readonly Placed[] => {
  const [whole, mended] = [written(answer), between(answer)]
  return lettersIn(whole) >= lettersIn(mended) * MOST_OF_IT ? whole : mended
}
