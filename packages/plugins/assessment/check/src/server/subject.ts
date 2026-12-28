import type { ClaimAtHand } from '@qualy/plugin-assessment/plugin'
import type { FieldFound, Note } from '../finding.ts'
import type { ClueAnswer, PersonAnswer } from './answers.ts'
import { readable } from './compare.ts'
import { bare, distance, isHanName, plain } from './letters.ts'
import type { Sheet } from './sheets.ts'
import { spotsOf } from './spots.ts'

// Whose the material is.
//
// A model says who is named and what they are to the claimant: only it knows
// that a name in another alphabet is the same one, or that a short form is a
// unit of theirs. Letters are compared here once more, and where the two
// disagree nobody is said to be anybody: that is for whoever judges to see.

/** the name as somebody read it a second time from close up */
export interface SecondLook {
  /** what stood there at first */
  readonly read: string
  /** whether everybody who looked again read the claimant's name, or somebody did, or nobody */
  readonly reads: 'all' | 'some' | 'none'
}

/** some of the letters are covered on purpose */
const COVERED = /[*＊×•某□]/u

const FIGURES_SHOWN = 4
/** a number of somebody's that this product does not know shows how it begins and ends, and no more */
export const partlyHidden = (written: string): string => {
  const letters = [...written.trim()]
  return letters.length < 2 * FIGURES_SHOWN + 2 || !/\d{4}/.test(written)
    ? written.trim()
    : `${letters.slice(0, FIGURES_SHOWN).join('')}…${letters.slice(-FIGURES_SHOWN).join('')}`
}

export const subjectFound = (input: {
  readonly person: PersonAnswer
  readonly clues: readonly ClueAnswer[]
  readonly subject: Pick<ClaimAtHand['subject'], 'name' | 'businessNo'>
  readonly sheets: readonly Sheet[]
  readonly looked: readonly SecondLook[]
}): FieldFound => {
  const { person, clues, subject, sheets, looked } = input
  const written = (person.written ?? '').trim()
  const [name, number] = [bare(subject.name), plain(subject.businessNo ?? '')]
  const spelt = bare(written)
  const theirs = name !== '' && spelt.includes(name)
  /** their name stands somewhere on it, whatever the model took from there */
  const named =
    name !== '' && sheets.some(({ lines }) => lines.some(({ text }) => bare(text).includes(name)))
  const holder =
    number === ''
      ? undefined
      : [{ written, lines: person.lines }, ...clues].find((one) =>
          plain(one.written).includes(number),
        )
  const mark = (
    says: FieldFound['says'],
    note: Note | null = null,
    found: string | null = written || null,
    from: { readonly lines?: readonly string[] | null | undefined; readonly words: string } = {
      lines: person.lines,
      words: written,
    },
  ): FieldFound => ({
    field: 'subject',
    says,
    found: found !== null && bare(found) === name ? null : found,
    note,
    at: spotsOf(sheets, from.lines ?? [], from.words),
  })
  const byNumber = () =>
    mark(
      'same',
      theirs ? null : { _tag: 'numberOnly', number: subject.businessNo! },
      theirs ? written : null,
      { lines: holder!.lines, words: holder!.written ?? '' },
    )
  /** it is somebody else's, unless nobody could read it */
  const others = (note: Note | null): FieldFound =>
    readable(sheets) ? mark('differs', note) : mark('unsaid', { _tag: 'hardToRead' })

  switch (person.relation) {
    case 'same': {
      if (theirs) {
        const doubtful = looked.length > 0 && looked.every(({ reads }) => reads === 'some')
        return doubtful && !holder
          ? mark('unsaid', { _tag: 'nearly', name: subject.name }, looked[0]!.read)
          : mark('same')
      }
      if (holder) return byNumber()
      // a name in these letters that is one letter off is another name
      const otherName =
        isHanName(subject.name) &&
        isHanName(written) &&
        !COVERED.test(written) &&
        distance(spelt, name) > 0
      if (!otherName) return mark('same')
      return looked.some(({ read, reads }) => reads === 'none' && spelt.includes(bare(read)))
        ? others(null)
        : mark('unsaid', { _tag: 'nearly', name: subject.name })
    }
    case 'unit':
      return holder ? byNumber() : mark('same', { _tag: 'unit', unit: written })
    case 'other':
      if (holder) return byNumber()
      // their own name, and not as who it is about: that is for whoever judges to weigh
      if (theirs) {
        return mark('unsaid', person.as ? { _tag: 'role', role: person.as } : { _tag: 'elsewhere' })
      }
      if (person.as) return others({ _tag: 'role', role: person.as })
      return named ? mark('unsaid', { _tag: 'elsewhere' }) : others(null)
    case 'absent':
    case 'unclear': {
      if (holder) return byNumber()
      // whether there are several is the model's to see, and whether they are
      // among them is a question of letters
      if (person.relation === 'absent' && person.several) {
        return named ? mark('unsaid', { _tag: 'elsewhere' }) : others({ _tag: 'unlisted' })
      }
      const clue = clues.find((one) => (one.written ?? '').trim() !== '')
      return clue
        ? mark(
            'unsaid',
            {
              _tag: 'clueOnly',
              kind: (clue.kind ?? '').trim(),
              written: partlyHidden(clue.written ?? ''),
            },
            null,
            { lines: clue.lines, words: clue.written ?? '' },
          )
        : // what is there says nothing of anybody, and is not worth repeating
          mark('unsaid', { _tag: 'nobody' }, null)
    }
  }
}
