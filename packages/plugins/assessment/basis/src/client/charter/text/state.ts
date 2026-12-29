import type { Content } from '../../api.ts'
import { settled } from '../../../charters/tree.ts'

// The text of a charter as it stands on somebody's page: its clauses one
// after another, and what of the file is in none of them.

/** a clause on the page, which has a name of its own before the server gives it one */
export interface Row {
  readonly uid: string
  /** the clause it is with the server; null for one that was made here */
  readonly id: string | null
  readonly kind: 'section' | 'clause'
  readonly depth: number
  readonly label: string
  readonly topic: string
  readonly topicDrafted: boolean
  readonly body: string
  readonly lines: readonly string[]
  readonly gap: boolean
  readonly origin: 'file' | 'drafted' | 'written'
  /** how many questions of rounds go by it */
  readonly uses: number
}

export type LeftOut = Content['dropped'][number]

export interface Text {
  readonly rows: readonly Row[]
  readonly dropped: readonly LeftOut[]
  /** points a model made of the file have taken the place of its paragraphs here */
  readonly arranged: boolean
}

export const textOf = ({ clauses, dropped }: Pick<Content, 'clauses' | 'dropped'>): Text => ({
  rows: clauses.map(
    ({ id, kind, depth, label, topic, topicDrafted, body, lines, gap, origin, uses }) => ({
      uid: id,
      id,
      kind,
      depth,
      label,
      topic,
      topicDrafted,
      body,
      lines,
      gap,
      origin,
      uses,
    }),
  ),
  dropped,
  arranged: false,
})

let made = 0
/** a clause that is nowhere yet */
export const newRow = (row: Partial<Row> & Pick<Row, 'depth'>): Row => ({
  id: null,
  kind: 'clause',
  label: '',
  topic: '',
  topicDrafted: false,
  body: '',
  lines: [],
  gap: false,
  origin: (row.lines?.length ?? 0) > 0 ? 'file' : 'written',
  uses: 0,
  ...row,
  uid: `new-${String((made += 1))}`,
})

const same = (one: Row, other: Row) =>
  one === other ||
  (one.kind === other.kind &&
    one.depth === other.depth &&
    one.label === other.label &&
    one.topic === other.topic &&
    one.topicDrafted === other.topicDrafted &&
    one.body === other.body &&
    one.gap === other.gap &&
    one.lines === other.lines)

/** whether two of them say the same in the same order */
export const sameText = (one: Text, other: Text): boolean =>
  one === other ||
  ((one.dropped === other.dropped || one.dropped.length === other.dropped.length) &&
    one.dropped.every((left, at) => left === other.dropped[at]) &&
    one.rows.length === other.rows.length &&
    one.rows.every((row, at) => row.id === other.rows[at]!.id && same(row, other.rows[at]!)))

/** what is sent of it: a clause that is as the server has it by its id alone */
export const sentOf = (text: Text, kept: Text) => {
  const before = new Map(kept.rows.map((row) => [row.id, row]))
  return {
    clauses: text.rows.map(
      ({ id, kind, depth, label, topic, topicDrafted, body, lines, gap, origin }, at) => {
        const was = id === null ? undefined : before.get(id)
        return id !== null && was !== undefined && same(text.rows[at]!, was)
          ? { id }
          : {
              id,
              kind,
              depth,
              label,
              topic,
              topicDrafted,
              body,
              lines,
              gap,
              ...(id === null && origin === 'drafted' ? { drafted: true } : {}),
            }
      },
    ),
    dropped: text.dropped,
    ...(text.arranged ? { arranged: true } : {}),
  }
}

/** the same text once the server has given its clauses their ids */
export const named = (text: Text, ids: readonly string[]): Text => ({
  ...text,
  rows: text.rows.map((row, at) => (row.id === ids[at] ? row : { ...row, id: ids[at] ?? row.id })),
})

/** a text whose clauses were moved, with none of them where it cannot stand */
export const inOrder = (rows: readonly Row[]): readonly Row[] => {
  const next = settled(rows)
  return next.every((row, at) => row === rows[at]) ? rows : next
}
