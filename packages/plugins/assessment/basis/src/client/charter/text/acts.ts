import { labelled } from '../../../charters/labels.ts'
import { putRight } from '../../../charters/changes.ts'
import { endOf, readOut } from '../../../charters/tree.ts'
import type { Doubt } from '../../api.ts'
import { inOrder, type LeftOut, newRow, type Row, type Text } from './state.ts'

// What can be done to a text, each as a new text out of the one there is. One
// that comes to nothing gives back the text it was asked about.

const DEEPEST = 12

const labelsOf = ({ rows }: Text) => rows.flatMap(({ label }) => (label === '' ? [] : [label]))
const placeOf = ({ rows }: Text, uid: string) => rows.findIndex((row) => row.uid === uid)

/** the places of some of them that stand under none of the others, in their order */
const heads = ({ rows }: Text, uids: ReadonlySet<string>): readonly number[] => {
  const found: number[] = []
  let end = 0
  for (const [at, { uid }] of rows.entries()) {
    if (at < end || !uids.has(uid)) continue
    found.push(at)
    end = endOf(rows, at)
  }
  return found
}

/** whether some of them can stand one further in, or one further out */
export const mayMove = (text: Text, uids: ReadonlySet<string>, by: 1 | -1): boolean =>
  heads(text, uids).some((at) => {
    const { depth } = text.rows[at]!
    if (by === -1) return depth > 0
    const before = text.rows[at - 1]
    return before !== undefined && before.depth >= depth && depth < DEEPEST
  })

/** each of them one further in or out, with everything that stands under it */
export const move = (text: Text, uids: ReadonlySet<string>, by: 1 | -1): Text => {
  if (!mayMove(text, uids, by)) return text
  const moved = new Set(
    heads(text, uids).flatMap((at) =>
      text.rows.slice(at, endOf(text.rows, at)).map(({ uid }) => uid),
    ),
  )
  const rows = inOrder(
    text.rows.map((row) =>
      moved.has(row.uid) ? { ...row, depth: Math.max(0, row.depth + by) } : row,
    ),
  )
  return rows.every((row, at) => row.depth === text.rows[at]!.depth) ? text : { ...text, rows }
}

/** a sentence that is over, or a heading: what comes next begins a line of its own */
const OVER = /[。．.!?！？；;：:”"」』）)|]\s*$/u
const CLOSE = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\u3000-\u303f\uff00-\uffef]/u

const joined = (one: string, other: string): string => {
  if (one === '' || other === '') return one + other
  if (OVER.test(one) || other.startsWith('|')) return `${one}\n${other}`
  const close = CLOSE.test([...one].at(-1)!) || CLOSE.test([...other][0]!)
  return `${one.trimEnd()}${close ? '' : ' '}${other.trimStart()}`
}

export const mayMerge = (text: Text, uids: ReadonlySet<string>): boolean => {
  const [first, ...others] = heads(text, uids)
  return first !== undefined && (others.length > 0 || first > 0)
}

/**
 * Some of them as one: several into the first of them, one by itself into
 * what stands before it. What stood under each stays, under what it is now
 * a part of.
 */
export const merge = (text: Text, uids: ReadonlySet<string>): Text => {
  if (!mayMerge(text, uids)) return text
  const places = heads(text, uids)
  const into = places.length > 1 ? places[0]! : places[0]! - 1
  const gone = new Map(
    places.slice(places.length > 1 ? 1 : 0).map((at) => [at, endOf(text.rows, at)]),
  )
  let host = text.rows[into]!
  const under = new Map<number, number>()
  for (const [at, end] of gone) {
    const row = text.rows[at]!
    const words = readOut(row)
    host =
      host.kind === 'section'
        ? { ...host, topic: joined(host.topic, words.replaceAll('\n', ' ')), topicDrafted: false }
        : { ...host, body: joined(host.body, words), lines: [...host.lines, ...row.lines] }
    if (host.kind === 'section') host = { ...host, lines: [...host.lines, ...row.lines] }
    for (let next = at + 1; next < end; next += 1) under.set(next, host.depth - row.depth)
  }
  return {
    ...text,
    rows: inOrder(
      text.rows.flatMap((row, at) => {
        if (at === into) return [host]
        if (gone.has(at)) return []
        const by = under.get(at)
        return [by === undefined ? row : { ...row, depth: Math.max(0, row.depth + by) }]
      }),
    ),
  }
}

const squeezed = (words: string) => words.replace(/\s/gu, '')

/** what of one clause stands from a letter on, as a clause of its own right after it */
export const split = (
  text: Text,
  uid: string,
  from: number,
  /** what a line of the file says, as far as that is known */
  said: (line: string) => string | undefined,
): { readonly text: Text; readonly made: string | null } => {
  const at = placeOf(text, uid)
  const row = text.rows[at]
  if (row === undefined) return { text, made: null }
  const [first, second] = [row.body.slice(0, from).trim(), row.body.slice(from).trim()]
  if (first === '' || second === '') return { text, made: null }
  // each line goes with whichever of the two it can still be found in
  const [one, other] = [squeezed(first), squeezed(second)]
  const begins = row.lines.findIndex((line) => {
    const start = squeezed(said(line) ?? '').slice(0, 8)
    return start !== '' && other.includes(start) && !one.includes(start)
  })
  const own = newRow({
    depth: row.depth,
    kind: row.kind,
    ...labelled(second, labelsOf(text)),
    lines: begins === -1 ? row.lines.slice(-1) : row.lines.slice(begins),
    origin: row.origin,
  })
  const rows = [...text.rows]
  rows.splice(
    at,
    1,
    { ...row, body: first, lines: begins <= 0 ? row.lines : row.lines.slice(0, begins) },
    own,
  )
  return { text: { ...text, rows: inOrder(rows) }, made: own.uid }
}

/** takes some of them out, each with all that stands under it, to where they can be had back from */
export const leave = (text: Text, uids: ReadonlySet<string>): Text => {
  const places = heads(text, uids)
  if (places.length === 0) return text
  const gone = new Set<string>()
  const left = places.map((at): LeftOut => {
    const own = text.rows.slice(at, endOf(text.rows, at))
    for (const { uid } of own) gone.add(uid)
    return {
      why: 'removed',
      lines: own.flatMap(({ lines }) => lines),
      text: own.map(readOut).join('\n').slice(0, 60_000),
      clauses: own.map(({ kind, depth, label, topic, body, lines }) => ({
        kind,
        depth,
        label,
        topic,
        body,
        lines,
      })),
    }
  })
  return {
    ...text,
    rows: inOrder(text.rows.filter(({ uid }) => !gone.has(uid))),
    dropped: [...text.dropped, ...left],
  }
}

/** where a line stands in its file: `3-12`, and `3-12.1` for one of a picture under it */
const seatOf = (line: string): readonly number[] => line.split(/[-.]/u).map(Number)
const before = (one: string, other: string): boolean => {
  const [a, b] = [seatOf(one), seatOf(other)]
  for (let at = 0; at < Math.max(a.length, b.length); at += 1) {
    const [x, y] = [a[at] ?? 0, b[at] ?? 0]
    if (x !== y) return x < y
  }
  return false
}

/** puts back what was left out, where it stood in the file */
export const putBack = (text: Text, places: readonly number[]): Text => {
  const back = places.flatMap((at) => (text.dropped[at] === undefined ? [] : [text.dropped[at]]))
  if (back.length === 0) return text
  let { rows } = text
  for (const { lines, text: words, clauses } of back) {
    const first = lines[0]
    const last =
      first === undefined
        ? rows.length - 1
        : rows.findLastIndex((row) => row.lines.some((line) => before(line, first)))
    const over = rows[last]
    const own =
      clauses === undefined || clauses.length === 0
        ? [
            newRow({
              // beside the last of the clauses before it, or under a heading that is empty yet
              depth: over === undefined ? 0 : over.depth + (over.kind === 'section' ? 1 : 0),
              ...labelled(words, labelsOf(text)),
              lines,
            }),
          ]
        : clauses.map((clause) => newRow(clause))
    rows = [...rows.slice(0, last + 1), ...own, ...rows.slice(last + 1)]
  }
  const gone = new Set(places)
  return {
    ...text,
    rows: inOrder(rows),
    dropped: text.dropped.filter((_, at) => !gone.has(at)),
  }
}

/** other words for one of them */
export const write = (
  text: Text,
  uid: string,
  change: Partial<Pick<Row, 'label' | 'topic' | 'topicDrafted' | 'body'>>,
): Text => {
  const at = placeOf(text, uid)
  const row = text.rows[at]
  if (row === undefined) return text
  const next = { ...row, ...change }
  if (
    next.label === row.label &&
    next.topic === row.topic &&
    next.body === row.body &&
    next.topicDrafted === row.topicDrafted
  ) {
    return text
  }
  return { ...text, rows: text.rows.with(at, next) }
}

/** an empty one right after another, or before all of them */
export const addAfter = (
  text: Text,
  uid: string | null,
): { readonly text: Text; readonly made: string } => {
  const at = uid === null ? -1 : placeOf(text, uid)
  const over = text.rows[at]
  const own = newRow({
    depth: over === undefined ? 0 : over.depth + (over.kind === 'section' ? 1 : 0),
  })
  // after all that stands under it, but right under a heading
  const end = over === undefined ? 0 : over.kind === 'section' ? at + 1 : endOf(text.rows, at)
  return {
    text: { ...text, rows: inOrder([...text.rows.slice(0, end), own, ...text.rows.slice(end)]) },
    made: own.uid,
  }
}

/** makes a clause a heading of what follows it, or a heading a clause again */
export const turn = (text: Text, uid: string): Text => {
  const at = placeOf(text, uid)
  const row = text.rows[at]
  if (row === undefined) return text
  const next: Row =
    row.kind === 'section'
      ? { ...row, kind: 'clause', body: row.topicDrafted ? '' : row.topic, topic: '' }
      : {
          ...row,
          kind: 'section',
          topic: (row.topicDrafted || row.topic === '' ? row.body : row.topic)
            .replaceAll(/\s*\n\s*/gu, ' ')
            .replace(/[：:]\s*$/u, '')
            .slice(0, 255),
          topicDrafted: false,
          body: '',
        }
  const rows = inOrder(text.rows.with(at, next))
  // what stands in a clause is no heading
  return rows[at]!.kind === row.kind ? text : { ...text, rows }
}

/** puts what somebody said a place reads into the clause it stands in */
export const settle = (text: Text, doubt: Doubt, says: string): Text => {
  const at = text.rows.findIndex(({ lines }) => lines.includes(doubt.line))
  const row = text.rows[at]
  if (row === undefined) return text
  const was = doubt.settled ?? doubt.readings[0] ?? ''
  const own = { ...doubt, readings: [was] }
  const [topic, body] = [putRight(row.topic, own, says), putRight(row.body, own, says)]
  if (body !== null) return write(text, row.uid, { body })
  return topic === null ? text : write(text, row.uid, { topic })
}

/** a point a model made of the file, in the words somebody took it in, with the lines it is of */
export interface ArrangedPoint {
  readonly body: string
  readonly lines: readonly string[]
}

/** a paragraph of the file, or a point that was made of some before */
const isLoose = ({ kind, label, origin }: Row): boolean =>
  origin === 'drafted' || (kind === 'clause' && origin === 'file' && label === '')

/**
 * Puts points in the place of the paragraphs they were made of. What has a
 * number stays where it is; the paragraphs are left out together, and can be
 * put back.
 */
export const arrange = (text: Text, points: readonly ArrangedPoint[]): Text => {
  const first = text.rows.findIndex(isLoose)
  const stays = text.rows.filter((row) => !isLoose(row))
  const at =
    first === -1 ? stays.length : text.rows.slice(0, first).filter((row) => !isLoose(row)).length
  // numbers of their own only where nothing else has any
  const alone = stays.every(({ kind, label }) => kind === 'section' || label === '')
  const depth = text.rows[first]?.depth ?? 0
  const made = points.map(({ body, lines }, n) =>
    newRow({
      depth,
      label: alone ? `${String(n + 1)}.` : '',
      body,
      lines,
      origin: 'drafted',
    }),
  )
  const gone = text.rows.filter((row) => isLoose(row) && row.origin === 'file')
  return {
    rows: inOrder([...stays.slice(0, at), ...made, ...stays.slice(at)]),
    dropped:
      gone.length === 0
        ? text.dropped
        : [
            ...text.dropped,
            {
              why: 'arranged',
              lines: gone.flatMap(({ lines }) => lines),
              text: gone.map(({ body }) => body).join('\n'),
              clauses: gone.map(({ kind, depth: deep, label, topic, body, lines }) => ({
                kind,
                depth: deep,
                label,
                topic,
                body,
                lines,
              })),
            },
          ],
    arranged: true,
  }
}
