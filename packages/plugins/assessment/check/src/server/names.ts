import { Effect } from 'effect'
import type { Documents } from '@qualy/plugin-documents/server'
import type { Where } from '../reading.ts'
import type { Asking, Picture } from './asking.ts'
import { bare, isHanName, plain } from './letters.ts'
import type { Held } from './material.ts'
import { AGAIN } from './prompts.ts'
import type { SecondLook } from './subject.ts'

// A name that is nearly the claimant's, looked at once more.
//
// One letter misread is the difference between their own material and
// somebody else's, and a rare letter is misread as the common one beside it.
// So the place is drawn again from close up and copied by readers who are
// not told what it should say. The line changes only where one of them reads
// the claimant's name there.

/** as many places as are looked at again; more of them is a list of people with like names */
const LOOKS_MOST = 3
/** how large the part is drawn */
const SIDE = 1_200

interface Near {
  readonly held: Held
  readonly line: number
  /** what was read there, without what stands between its letters */
  readonly read: string
  readonly place: Where
}

/** every place where a name stands with one letter other than it should have */
const nearly = (held: readonly Held[], name: string): readonly Near[] => {
  const letters = [...bare(name)]
  const size = letters.length
  return held.flatMap((one) =>
    !one.readByModel || one.from === null
      ? []
      : one.sheet.lines.flatMap(({ text, place }, line) => {
          if (place === null) return []
          return [...text.matchAll(/\p{sc=Han}+(?:[ \u3000]\p{sc=Han}+)*/gu)].flatMap(([run]) => {
            const own = [...run.replace(/[ \u3000]/gu, '')]
            const near: Near[] = []
            for (let at = 0; at + size <= own.length; at++) {
              const read = own.slice(at, at + size)
              const same = read.filter((letter, n) => bare(letter) === letters[n]).length
              // of two letters the first has to be right, or any name would do
              if (same === size - 1 && (size > 2 || bare(read[0]) === letters[0])) {
                near.push({ held: one, line, read: read.join(''), place })
              }
            }
            return near
          })
        }),
  )
}

/** the part of the page around a name: its line, and of a long one what is near */
export const partAround = (text: string, read: string, [l, t, r, b]: Where): Where => {
  const high = Math.max(12, b - t)
  const [top, bottom] = [Math.max(0, t - high * 0.7), Math.min(1000, b + high * 0.7)]
  if (r - l <= 400) return [Math.max(0, l - 15), top, Math.min(1000, r + 15), bottom]
  const letters = plain(text)
  const middle = l + ((r - l) * Math.max(0, letters.indexOf(plain(read)))) / letters.length
  return [Math.max(l - 15, 0, middle - 160), top, Math.min(1000, r + 15, middle + 220), bottom]
}

/** the letters of a name as they stand in a line, whatever is between them */
const spaced = (read: string) => new RegExp([...read].join('[ \\u3000]*'), 'u')

export const lookedAgain = Effect.fn('Check.lookAgain')(function* (input: {
  readonly held: readonly Held[]
  readonly subject: { readonly name: string; readonly businessNo: string | null }
  readonly documents: Documents['Service']
  readonly ask: Asking
}) {
  const { held, subject, documents, ask } = input
  const [name, number] = [bare(subject.name), plain(subject.businessNo ?? '')]
  const untouched = { held, looked: [] as readonly SecondLook[] }
  if (!isHanName(subject.name)) return untouched
  const there = held.some(({ sheet }) =>
    sheet.lines.some(
      ({ text }) => bare(text).includes(name) || (number !== '' && plain(text).includes(number)),
    ),
  )
  if (there) return untouched

  const looked: SecondLook[] = []
  const lines = new Map<Held, Map<number, string>>()
  for (const { held: one, line, read, place } of nearly(held, subject.name).slice(0, LOOKS_MOST)) {
    const { text } = one.sheet.lines[line]!
    const within = partAround(text, read, place)
    const opened = yield* documents
      .open(one.from!.file, { from: one.from!.page, count: 1, side: SIDE, within })
      .pipe(Effect.orElseSucceed(() => ({ _tag: 'broken' as const })))
    const jpeg = opened._tag === 'pages' ? opened.pages[0]?.picture : null
    if (!jpeg) continue
    const picture: Picture = {
      of: `${one.sheet.attachmentId}:${one.sheet.page}:${within.map(Math.round).join(',')}`,
      jpeg,
    }
    const answers = yield* Effect.forEach(
      ['read', 'locate'] as const,
      (step) =>
        ask
          .words({
            step,
            prompt: AGAIN,
            text: AGAIN.text,
            pictures: [picture],
            maxOutputTokens: 500,
          })
          .pipe(
            Effect.map((said) => bare(said).includes(name)),
            // one reader is a look as well, where there is no other
            Effect.catchTag('Unanswerable', () => Effect.succeed(null)),
          ),
      { concurrency: 2 },
    )
    const given = answers.filter((answer) => answer !== null)
    if (given.length === 0) continue
    const theirs = given.filter(Boolean).length
    looked.push({
      read,
      reads: theirs === 0 ? 'none' : theirs === given.length ? 'all' : 'some',
    })
    if (theirs === 0) continue
    const own = lines.get(one) ?? new Map<number, string>()
    own.set(line, (own.get(line) ?? text).replace(spaced(read), subject.name))
    lines.set(one, own)
  }
  if (lines.size === 0) return { held, looked }
  return {
    looked,
    held: held.map((one): Held => {
      const own = lines.get(one)
      return own === undefined
        ? one
        : {
            ...one,
            sheet: {
              ...one.sheet,
              lines: one.sheet.lines.map((line, at) => ({
                ...line,
                text: own.get(at) ?? line.text,
              })),
            },
          }
    }),
  }
})
