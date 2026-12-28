import { numeralsAt, type NumeralKind } from './numerals.ts'

// What numbers the parts of a text, found in the text itself.
//
// Nobody is asked how a rule book numbers its articles. A number at the
// beginning of a line with something before and after it has a shape - 第…条,
// (…), …., Article … - and a shape numbers something when its lines follow
// one another: one, two, three. Everything else that begins with a number, a
// date or a count or the end of a sentence that happens to break there, does
// not go on like that.

export interface Reading {
  /** what is before the number, how it is written, and what is right after it */
  readonly shape: string
  readonly kind: NumeralKind
  readonly path: readonly number[]
  /** how many letters of the line are the marker */
  readonly length: number
  /** whether something stands between it and what it numbers */
  readonly apart: boolean
}

/** as much as may stand before a number that numbers something: "Article ", 附件, （ */
const BEFORE = /^[^\d０-９\s]{0,3}|^[\p{L}\p{M}§]{1,12}[\s\u3000]/u
/** a word and the room after it: Article, Kapitel, § */
const WORD = /^[\p{L}\p{M}§]{1,12}[\s\u3000]/u
/** what closes a marker */
const CLOSES = /^[)）\]】〕}.．、:：,，]/u
/** what may stand between a marker that has a name and what it numbers */
const PARTS = /^\s*[.．:：、,，—–-](?=[\s\u3000]|$|[^\d])/u
/** a letter that belongs to a marker: 第…条, 第…章 */
const UNIT = /^[\p{sc=Han}\p{sc=Hangul}]/u
/** as long as such a word is anywhere: 部分 */
const UNIT_MOST = 3

const norm = (text: string) =>
  text
    .replace(/[（]/gu, '(')
    .replace(/[）]/gu, ')')
    .replace(/[．]/gu, '.')
    .replace(/[：]/gu, ':')
    .replace(/[\s\u3000]+/gu, ' ')
    .toLowerCase()

interface Beginning {
  readonly prefix: string
  readonly kind: NumeralKind
  readonly style: string
  readonly path: readonly number[]
  readonly rest: string
  readonly length: number
}

/** every number a line may begin with, and what stands around it */
const beginningsOf = (line: string): readonly Beginning[] => {
  const text = line.trimStart()
  const starts = new Set([0])
  // what stands before a number is short, and is not itself a sentence
  const [before = ''] = BEFORE.exec(text) ?? []
  for (let at = 1; at <= before.length; at++) starts.add(at)
  const word = WORD.exec(text)?.[0]
  if (word !== undefined) starts.add(word.length)
  return [...starts].flatMap((at) => {
    const prefix = text.slice(0, at)
    // a letter of a word is no number, and the end of a number is none of its own: 十一 is not 一
    const inWord = /\p{L}$/u.test(prefix) && !WIDE_LETTER.test(prefix.slice(-1))
    const inNumber = HAN_NUMERAL.test(prefix)
    return numeralsAt(text.slice(at))
      .filter(({ kind }) => !inWord || (kind !== 'letter' && kind !== 'roman'))
      .filter(({ kind }) => !inNumber || kind !== 'han')
      .map(({ kind, style, path, length }) => ({
        prefix,
        kind,
        style,
        path,
        rest: text.slice(at + length),
        length: line.length - text.length + at + length,
      }))
  })
}

const HAN_NUMERAL = /[零〇一二三四五六七八九十百]$/u
const WIDE_LETTER = /[\p{sc=Han}\p{sc=Hangul}\p{sc=Hiragana}\p{sc=Katakana}]/u

const siteOf = ({ prefix, kind, style }: Beginning) => `${norm(prefix)}|${kind}${style}`

/** the word every number of a kind has after it, where it is longer than a letter: 部分 after 第一 */
export type Units = ReadonlyMap<string, string>

/** so many lines never have two letters in common after their number by chance */
const NO_CHANCE = 3

export const unitsIn = (lines: readonly string[]): Units => {
  const seen = new Map<string, string[]>()
  for (const line of lines) {
    for (const beginning of beginningsOf(line)) {
      const first = UNIT.exec(beginning.rest)?.[0]
      if (beginning.prefix === '' || first === undefined) continue
      const site = `${siteOf(beginning)}|${first}`
      seen.set(site, [...(seen.get(site) ?? []), beginning.rest])
    }
  }
  return new Map(
    [...seen].flatMap(([site, rests]) => {
      for (let length = UNIT_MOST; length > 1; length--) {
        const word = [...rests[0]!].slice(0, length).join('')
        if (![...word].every((letter) => UNIT.test(letter)) || [...word].length < length) continue
        if (!rests.every((rest) => rest.startsWith(word))) continue
        const roomy = rests.every((rest) => /^(?:[\s\u3000]|$)/u.test(rest.slice(word.length)))
        if (rests.length >= NO_CHANCE || (rests.length > 1 && roomy)) return [[site, word] as const]
      }
      return []
    }),
  )
}

/** every way a line may begin with a marker */
export const readingsOf = (line: string, units: Units = new Map()): readonly Reading[] =>
  beginningsOf(line).flatMap((beginning): readonly Reading[] => {
    const { prefix, kind, style, path, rest } = beginning
    const first = UNIT.exec(rest)?.[0] ?? ''
    const learnt = units.get(`${siteOf(beginning)}|${first}`)
    // 第3条 and 3項, but not 3个工作日: with nothing before the number the
    // word after it needs room after itself
    const counted = kind === 'digit' || kind === 'han'
    const unit =
      first === ''
        ? ''
        : prefix !== ''
          ? (learnt ?? first)
          : counted && /^[\s\u3000]/u.test(rest.slice(first.length))
            ? first
            : ''
    const named = unit !== '' || /\p{L}|§/u.test(prefix)
    const closing = unit === '' ? (CLOSES.exec(rest)?.[0] ?? '') : unit
    // whoever names a marker may put a point or a colon after it, or may not
    const parts = named ? (PARTS.exec(rest.slice(closing.length))?.[0] ?? '') : ''
    const after = rest.slice(closing.length + parts.length)
    const apart = after === '' || parts !== '' || /^[\s\u3000]/u.test(after)
    // a bare number needs room after it, or "1个" would number something
    if (closing === '' && prefix === '' && !apart && kind !== 'sign') return []
    // a letter by itself numbers nothing: "a report" is a report
    if ((kind === 'letter' || kind === 'roman') && closing === '' && prefix === '') return []
    return [
      {
        shape: [norm(prefix), kind + style, named && unit === '' ? '' : norm(closing)].join('|'),
        kind,
        path,
        length: beginning.length + closing.length + parts.length,
        apart,
      },
    ]
  })

export interface Marked {
  /** where among the lines it stands */
  readonly at: number
  readonly readings: readonly Reading[]
}

const lastOf = (path: readonly number[]) => path[path.length - 1]!
const over = (path: readonly number[]) => path.slice(0, -1).join('.')

/** whether one number comes right after another: 3 after 2, 3.2 after 3.1 */
export const follows = (next: readonly number[], before: readonly number[]): boolean =>
  next.length === before.length &&
  over(next) === over(before) &&
  lastOf(next) === lastOf(before) + 1

/** numbers that are missing between two others, before it may be another list altogether */
const GAP_MOST = 3

/** by how many a number of the same list comes after another; 0 where it does not */
const stepsTo = (next: readonly number[], before: readonly number[]): number =>
  next.length === before.length && over(next) === over(before)
    ? Math.max(0, lastOf(next) - lastOf(before))
    : 0

/** whether one number comes after another with no more than a few of them missing between the two */
export const leapsTo = (next: readonly number[], before: readonly number[]): boolean => {
  const steps = stepsTo(next, before)
  return steps > 0 && steps <= GAP_MOST
}

/** whether one comes after another at all, however many of them are missing: whole pages may be */
export const comesAfter = (next: readonly number[], before: readonly number[]): boolean =>
  stepsTo(next, before) > 0

/** whether the numbers of a shape say what they are numbers of: 第3条, Article 3, § 3 */
export const worded = (shape: string): boolean => /^[^|]*[\p{L}§]|[\p{L}§][^|]*$/u.test(shape)

/** whether a number begins something: 1, or 3.1 */
export const begins = (path: readonly number[]): boolean => lastOf(path) === 1

const LETTERS: ReadonlySet<NumeralKind> = new Set(['letter', 'roman'])

export interface Shape {
  readonly key: string
  /** how many lines have it */
  readonly many: number
  /** nearly all of them leave room after the marker, so one that does not is the middle of a sentence */
  readonly apart: boolean
}

/** the shapes that number something in these lines */
export const shapesIn = (lines: readonly Marked[]): ReadonlyMap<string, Shape> => {
  const seen = new Map<string, { path: readonly number[]; apart: boolean; sure: boolean }[]>()
  for (const { readings } of lines) {
    for (const { shape, path, apart } of readings) {
      // a letter that is a roman number as well, or one of two orders, is not surely either
      const sure = !readings.some((one) => one.shape !== shape && LETTERS.has(one.kind))
      seen.set(shape, [...(seen.get(shape) ?? []), { path, apart, sure }])
    }
  }
  const shapes = new Map<string, Shape>()
  for (const [key, all] of seen) {
    // numbers with points in them go on within their own part, whatever stands between
    const last = new Map<string, readonly number[]>()
    let onwards = 0
    let anew = 0
    let odd = 0
    for (const [n, { path, sure }] of all.entries()) {
      const part = `${path.length} ${over(path)}`
      const before = last.get(part)
      const later = all[n + 1]?.path
      if (before !== undefined && follows(path, before)) onwards += 1
      else if (begins(path) || (before === undefined && later && follows(later, path))) anew += 1
      // some were struck out or could not be read, and the list goes on after them
      else if (
        before &&
        later &&
        ((leapsTo(path, before) && leapsTo(later, path)) ||
          (worded(key) && comesAfter(path, before) && follows(later, path)))
      ) {
        last.set(part, path)
        continue
      }
      // one that fits nowhere is another kind of number that looks the same, and breaks nothing
      else {
        if (sure) odd += 1
        continue
      }
      last.set(part, path)
    }
    if (onwards === 0 || odd > onwards + anew) continue
    const roomy = all.filter(({ apart }) => apart).length
    shapes.set(key, {
      key,
      many: all.length,
      apart: roomy >= all.length * 0.8,
    })
  }
  return shapes
}

/** signs people put before the things of a list: • ■ ➢ – *, and the o one writer uses for a ring */
const SIGN =
  /^(?:([\p{So}\p{Co}•·‧∙→√►▶▷⇒])|([*–—-])(?=[\s\u3000]|\p{L})|(o)(?=\s+\p{L}))[\s\u3000]*(?=\S)/u

export interface Bullet {
  readonly sign: string
  readonly length: number
  /** a sign that stands nowhere else but before a thing of a list */
  readonly sure: boolean
}

/** the sign a line begins with, whether or not it is a list */
export const bulletOf = (line: string): Bullet | null => {
  const found = SIGN.exec(line)
  if (found === null) return null
  const sign = found[1] ?? found[2] ?? found[3]!
  return { sign, length: found[0].length, sure: found[1] !== undefined }
}

/** as many lines have to begin with one for it to be more than a dash somebody wrote */
const BULLETS_LEAST = 2

/** the signs that make lists of these lines */
export const bulletsIn = (lines: readonly string[]): ReadonlySet<string> => {
  const many = new Map<string, number>()
  for (const line of lines) {
    const bullet = bulletOf(line.trimStart())
    if (bullet !== null) many.set(bullet.sign, (many.get(bullet.sign) ?? 0) + 1)
  }
  return new Set([...many].flatMap(([sign, times]) => (times >= BULLETS_LEAST ? [sign] : [])))
}
