import { Clock, Effect } from 'effect'
import type { Page } from '@qualy/plugin-documents/document'
import type { Reading, Where } from '../reading.ts'
import type { ReadAnswer } from './answers.ts'
import { ReadAnswer as ReadShape } from './answers.ts'
import type { Asking } from './asking.ts'
import { keepReading } from './db.ts'
import { bare } from './letters.ts'
import { COPY, READ } from './prompts.ts'

// One page read by a model, told nothing of what it is for.

/** a model writes down a whole page and not a whole book */
const READ_TOKENS = 8_000
/** above so many lines a general model loses its place on the page, and another is asked for it */
const CROWDED = 12
/** nearly all neighbouring letters of a line are those of another: it is the same line */
const SAME_LINE = 0.6

const PLACED =
  /^\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*[,，]\s*(-?\d+(?:\.\d+)?)\s*[:：,，]?\s*/u

const whereOf = (numbers: readonly (string | undefined)[]): Where | null => {
  const [l, t, r, b] = numbers.map(Number) as [number, number, number, number]
  const within = [l, t, r, b].every((edge) => edge >= -5 && edge <= 1005)
  return within && r > l && b > t ? [l, t, r, b] : null
}

/** a line as it is answered: where it stands, and then its words */
export const lineOf = (said: string): { readonly text: string; readonly place: Where | null } => {
  const found = PLACED.exec(said)
  return found
    ? { text: said.slice(found[0].length).trim(), place: whereOf(found.slice(1, 5)) }
    : { text: said.trim(), place: null }
}

const STRING = /"((?:[^"\\]|\\.)*)"(\s*:)?/gu
const FOUR = /-?\d+(?:\.\d+)?(?:\s*[,，]\s*-?\d+(?:\.\d+)?){3}/u

/** the strings of an answer that are not the name of something */
const wordsIn = (piece: string): readonly string[] =>
  [...piece.matchAll(STRING)].flatMap(([, said, names]) =>
    names === undefined ? [said!.replaceAll('\\"', '"').replaceAll('\\\\', '\\')] : [],
  )

/**
 * The lines of an answer that keeps to no shape.
 *
 * A model made for letters writes down what stands where and little else: as
 * it was asked, or as objects with a place under one name and the words under
 * another, whole or broken off. So four numbers and the words beside them are
 * a line, however they are put.
 */
export const linesIn = (
  answer: string,
): readonly { readonly text: string; readonly place: Where }[] => {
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
      : wordsIn(answer).map(lineOf)
  return said.flatMap(({ text, place }) => (text === '' || place === null ? [] : [{ text, place }]))
}

const readingOf = (answer: ReadAnswer): Reading => ({
  what: (answer.what ?? '').trim(),
  clear: answer.clear,
  lines: answer.lines.map(lineOf).filter(({ text }) => text !== ''),
  marks: (answer.marks ?? []).map(({ kind, place, text, look }) => ({
    kind: (kind ?? '').trim(),
    text: (text ?? '').trim(),
    look: (look ?? '').trim(),
    place: lineOf(place ?? '').place,
  })),
})

/** whether a page lies on its side: its lines are higher than they are wide */
const onItsSide = (lines: Reading['lines'], { width, height }: Pick<Page, 'width' | 'height'>) => {
  const long = lines.filter(({ text, place }) => place !== null && [...text].length > 3)
  const upright = long.filter(
    ({ place }) => (place![2] - place![0]) * width >= (place![3] - place![1]) * height,
  )
  return long.length > 0 && upright.length * 2 < long.length
}

const likeness = (one: string, other: string): number => {
  if (one === other) return 1
  const pairs = (of: string) => new Set([...of].slice(1).map((letter, n) => [...of][n]! + letter))
  const [a, b] = [pairs(one), pairs(other)]
  const both = [...a].filter((pair) => b.has(pair)).length
  return a.size + b.size === 0 ? 0 : (2 * both) / (a.size + b.size)
}

/**
 * The lines with the places somebody else gave them. Both copied the same
 * page, and each a little differently, so a line is known by most of its
 * letters; one nobody else has, has no place.
 */
export const placedBy = (
  lines: Reading['lines'],
  located: readonly { readonly text: string; readonly place: Where | null }[],
): Reading['lines'] => {
  const free = located.map((one) => ({ ...one, letters: bare(one.text) }))
  return lines.map(({ text }) => {
    const letters = bare(text)
    let best: { readonly at: number; readonly like: number } | null = null
    for (const [at, one] of free.entries()) {
      const like = likeness(letters, one.letters)
      if (like > (best?.like ?? SAME_LINE)) best = { at, like }
      if (like === 1) break
    }
    if (best === null) return { text, place: null }
    const [{ place }] = free.splice(best.at, 1) as [(typeof free)[number]]
    return { text, place }
  })
}

/** a page with its lines and their places, asked for once and kept */
export const readPage = Effect.fn('Check.readPage')(function* (
  ask: Asking,
  of: { readonly tenantId: string; readonly attachmentId: string },
  page: Pick<Page, 'number' | 'width' | 'height'> & { readonly picture: string },
) {
  const pictures = [{ of: `${of.attachmentId}:${page.number}`, jpeg: page.picture }]
  const answer = yield* ask.object({
    step: 'read',
    prompt: READ,
    text: READ.text,
    pictures,
    schema: ReadShape,
    name: 'page',
    maxOutputTokens: READ_TOKENS,
  })
  const first = readingOf(answer)
  const lost = first.lines.some(({ place }) => place === null)
  const reading: Reading =
    first.lines.length > CROWDED || lost || onItsSide(first.lines, page)
      ? {
          ...first,
          lines: yield* ask
            .words({
              step: 'locate',
              prompt: COPY,
              text: COPY.text,
              pictures,
              maxOutputTokens: READ_TOKENS,
            })
            .pipe(
              Effect.map((copied) => placedBy(first.lines, linesIn(copied))),
              // no model here does it, or this page is too much for it: the
              // words stand, and only the page they are on is known
              Effect.catchTag('Unanswerable', () =>
                Effect.succeed(first.lines.map(({ text }) => ({ text, place: null }))),
              ),
            ),
        }
      : first
  yield* keepReading({
    ...of,
    page: page.number,
    prompt: READ.id,
    reading,
    readAt: new Date(yield* Clock.currentTimeMillis),
  })
  return reading
})
