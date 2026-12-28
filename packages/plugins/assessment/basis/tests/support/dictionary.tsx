import { Effect } from 'effect'
import type {
  Dictionary,
  DictionaryColumn,
  DictionaryEdition,
  DictionaryRow,
  ListedDictionary,
} from '../../src/client/api.ts'
import { type Cells, readCells } from '../../src/dictionaries/columns.ts'
import { repeatedNames, sameCells } from '../../src/dictionaries/planning.ts'

// Dictionaries on a server that is only there in name: one of them keeps what
// it is sent, and a test may put anything in between.

export const DICTIONARY = '01920000-0000-7000-8000-0000000000d1'
const NOW = '2026-09-01T02:00:00.000Z'
const idOf = (kind: string, at: number) =>
  `01920000-0000-7000-${kind}-${String(at).padStart(12, '0')}`
export const UNIT = { id: idOf('c000', 1), name: '资料处' }
export const OTHER_UNIT = { id: idOf('c000', 2), name: '北区' }

export const COLUMNS: readonly DictionaryColumn[] = [
  { key: 'name', name: '机构名称', kind: 'text', role: 'name' },
  { key: 'aka', name: '简称', kind: 'text', role: 'other-names' },
  { key: 'grade', name: '级别', kind: 'choice', role: null, options: ['甲级', '乙级'] },
  { key: 'since', name: '收录年份', kind: 'number', role: null },
  { key: 'until', name: '有效期至', kind: 'date', role: null },
  { key: 'closed', name: '停办', kind: 'flag', role: null },
]

interface Kept {
  readonly key: string
  readonly revision: number
  readonly cells: Cells
}
interface Book {
  readonly columns: readonly DictionaryColumn[]
  readonly rows: readonly Kept[]
}

let made = 0
/** a row as it is kept, by the cells it says something in */
export const row = (name: string, cells: Cells = {}): Kept => ({
  key: idOf('9000', ++made),
  revision: 1,
  cells: { name, ...cells },
})

const said = (cells: Cells): Cells =>
  Object.fromEntries(Object.entries(cells).filter(([, cell]) => cell !== ''))

export const dictionaryServer = (given: {
  /** what was published, the oldest first */
  readonly published?: readonly Book[]
  /** what is being changed; left out, it is what was published last */
  readonly draft?: Partial<Book>
  readonly dictionary?: Partial<Dictionary>
}) => {
  const published: Book[] = [...(given.published ?? [])]
  let name = given.dictionary?.name ?? '合作机构名录'
  let withdrawn = false
  const last = () => published.at(-1)
  const begin = (): Book => ({ columns: COLUMNS, rows: [], ...last(), ...given.draft })
  let draft: Book | null = given.draft === undefined && published.length > 0 ? null : begin()
  let columnsAt = 1
  const now = (): Book => draft ?? last()!
  const write = (to: (book: Book) => Book) => {
    draft = to(now())
  }

  const nameOf = ({ cells }: Kept) => cells['name'] ?? ''
  const changeOf = ({ key, cells }: Kept, before: Book | undefined): DictionaryRow['change'] => {
    const was = before?.rows.find((one) => one.key === key)
    if (before === undefined) return null
    return was === undefined
      ? 'added'
      : sameCells(now().columns, was.cells, cells)
        ? null
        : 'changed'
  }
  const changesOf = (book: Book): number => {
    const before = last()
    if (before === undefined) return book.rows.length
    const keys = new Set(book.rows.map(({ key }) => key))
    return (
      book.rows.filter((one) => changeOf(one, before) !== null).length +
      before.rows.filter(({ key }) => !keys.has(key)).length +
      (JSON.stringify(before.columns) === JSON.stringify(book.columns) ? 0 : 1)
    )
  }
  const editionOf = (book: Book, number: number, state: DictionaryEdition['state']) => ({
    id: idOf('e000', number),
    number,
    state,
    name,
    columns: [...book.columns],
    rows: book.rows.length,
    repeated: repeatedNames(book.rows.map(nameOf)),
    changes: state === 'draft' ? changesOf(book) : 0,
    files: [],
    revision: columnsAt,
    createdAt: NOW,
    updatedAt: NOW,
    publishedAt: state === 'draft' ? null : NOW,
    publishedBy: state === 'draft' ? null : '宋澄',
  })
  const detail = (): Dictionary => {
    const editions = published
      .map((book, at) =>
        editionOf(book, at + 1, at === published.length - 1 ? 'published' : 'replaced'),
      )
      .toReversed()
    return {
      id: DICTIONARY,
      unit: UNIT,
      keeps: true,
      updatedAt: NOW,
      updatedBy: '宋澄',
      uses: 0,
      shares: 0,
      ...given.dictionary,
      name,
      withdrawn,
      current: editions[0] ?? null,
      draft: draft === null ? null : editionOf(draft, published.length + 1, 'draft'),
      editions,
    }
  }
  const lineOf = (one: Kept, number: number, book: Book): DictionaryRow => {
    const { cells, odd } = readCells(book.columns, one.cells)
    return {
      key: one.key,
      number,
      revision: one.revision,
      cells: { ...cells },
      odd: [...odd],
      change: book === draft ? changeOf(one, last()) : null,
    }
  }
  const pageOf = <T,>(all: readonly T[], page = '1', limit = '50') => {
    const [size, asked] = [Number(limit), Number(page)]
    const at = Math.max(1, Math.min(asked, Math.ceil(all.length / size)))
    return {
      items: all.slice((at - 1) * size, at * size),
      total: all.length,
      page: at,
      pageSize: size,
    }
  }
  const after = () => ({
    editionId: idOf('e000', published.length + 1),
    rows: now().rows.length,
    repeated: repeatedNames(now().rows.map(nameOf)),
    changes: changesOf(now()),
  })

  /** every request that changes something, in the order it came */
  const sent: { readonly to: string; readonly payload: unknown }[] = []
  /** what answers in place of the server, once each */
  const instead = new Map<string, Effect.Effect<unknown, unknown>>()
  const READS = /^(get|list|compare|dictionaryOverview)/
  const answers =
    <Request,>(to: string, answer: (request: Request) => unknown) =>
    (request: Request) =>
      Effect.suspend(() => {
        if (!READS.test(to)) {
          sent.push({ to, payload: (request as { payload?: unknown }).payload })
        }
        const other = instead.get(to)
        if (other !== undefined) {
          instead.delete(to)
          return other
        }
        return Effect.succeed(answer(request))
      })

  type Asked = { query: Partial<Record<'page' | 'limit' | 'search' | 'edition', string>> }
  return {
    sent,
    instead,
    /** what the rows say by now, by the names of the columns they stand in */
    rows: () => now().rows.map(({ cells }) => cells),
    columns: () => now().columns,
    /** somebody else changes a row, unseen by whoever has the page open */
    elsewhere: (at: number, cells: Cells) =>
      write((book) => ({
        ...book,
        rows: book.rows.map((one, n) =>
          n === at
            ? { ...one, revision: one.revision + 1, cells: said({ ...one.cells, ...cells }) }
            : one,
        ),
      })),
    answers: {
      getDictionary: answers('getDictionary', detail),
      listDictionaryRows: answers('listDictionaryRows', ({ query }: Asked) => {
        const older = published.find((_, at) => idOf('e000', at + 1) === query.edition)
        const book = older ?? now()
        const all = book.rows
          .map((one, at) => lineOf(one, at + 1, book))
          .filter(({ cells }) =>
            Object.values(cells).some((cell) => cell.includes(query.search ?? '')),
          )
        return { ...pageOf(all, query.page, query.limit), columns: [...book.columns] }
      }),
      addDictionaryRows: answers(
        'addDictionaryRows',
        ({ payload }: { payload: { rows: readonly Cells[] } }) => {
          const fresh = payload.rows.map((cells) => ({ ...row(''), cells: said(cells) }))
          write((book) => ({ ...book, rows: [...book.rows, ...fresh] }))
          return { ...after(), keys: fresh.map(({ key }) => key) }
        },
      ),
      changeDictionaryRow: answers(
        'changeDictionaryRow',
        ({ params, payload }: { params: { key: string }; payload: { cells: Cells } }) => {
          let revision = 0
          write((book) => ({
            ...book,
            rows: book.rows.map((one) => {
              if (one.key !== params.key) return one
              revision = one.revision + 1
              return { ...one, revision, cells: said({ ...one.cells, ...payload.cells }) }
            }),
          }))
          return { ...after(), revision }
        },
      ),
      removeDictionaryRows: answers(
        'removeDictionaryRows',
        ({ payload }: { payload: { keys: readonly string[] } }) => {
          write((book) => ({
            ...book,
            rows: book.rows.filter(({ key }) => !payload.keys.includes(key)),
          }))
          return after()
        },
      ),
      mergeDictionaryRows: answers(
        'mergeDictionaryRows',
        ({ payload }: { payload: { keys: readonly string[]; cells: Cells } }) => {
          const [first, ...others] = payload.keys
          write((book) => ({
            ...book,
            rows: book.rows
              .filter(({ key }) => !others.includes(key))
              .map((one) => (one.key === first ? { ...one, cells: payload.cells } : one)),
          }))
          return { ...after(), key: first }
        },
      ),
      putDictionaryColumns: answers(
        'putDictionaryColumns',
        ({ payload }: { payload: { columns: readonly DictionaryColumn[] } }) => {
          columnsAt += 1
          write((book) => ({
            ...book,
            columns: payload.columns.map((one, at) => ({
              ...one,
              key: one.key ?? `new-${String(at)}`,
            })),
          }))
          return { ...after(), columns: [...now().columns], revision: columnsAt }
        },
      ),
      listRepeatedNames: answers('listRepeatedNames', ({ query }: Asked) => {
        const lines = now().rows.map((one, at) => lineOf(one, at + 1, now()))
        const names = [...new Set(lines.map(({ cells }) => cells['name'] ?? ''))]
        const groups = names.flatMap((one) => {
          const rows = lines.filter(({ cells }) => (cells['name'] ?? '') === one)
          if (rows.length < 2) return []
          return [
            {
              name: one,
              same: new Set(rows.map(({ cells }) => JSON.stringify(cells))).size === 1,
              rows,
            },
          ]
        })
        return { ...pageOf(groups, query.page, query.limit), columns: [...now().columns] }
      }),
      compareDictionaryEditions: answers('compareDictionaryEditions', ({ query }: Asked) => {
        const { from, to } = query as { from: string; to: string }
        const bookOf = (id: string) =>
          published.find((_, at) => idOf('e000', at + 1) === id) ?? now()
        const [was, is] = [bookOf(from), bookOf(to)]
        const before = new Map(was.rows.map(({ key, cells }) => [key, cells]))
        const behind = new Set(is.rows.map(({ key }) => key))
        const changes = [
          ...is.rows.flatMap(({ key, cells }) => {
            const old = before.get(key)
            if (old !== undefined && sameCells(is.columns, old, cells)) return []
            return [{ key, was: old ?? null, now: cells }]
          }),
          ...was.rows.flatMap(({ key, cells }) =>
            behind.has(key) ? [] : [{ key, was: cells, now: null }],
          ),
        ]
        return {
          ...pageOf(changes, query.page, query.limit),
          from: [...was.columns],
          to: [...is.columns],
          added: changes.filter((one) => one.was === null).length,
          removed: changes.filter((one) => one.now === null).length,
          changed: changes.filter((one) => one.was !== null && one.now !== null).length,
        }
      }),
      publishDictionary: answers('publishDictionary', () => {
        published.push(now())
        draft = null
        return { number: published.length }
      }),
      discardDictionaryDraft: answers('discardDictionaryDraft', () => {
        draft = null
      }),
      withdrawDictionary: answers(
        'withdrawDictionary',
        ({ payload }: { payload: { withdrawn: boolean } }) => {
          ;({ withdrawn } = payload)
        },
      ),
      renameDictionary: answers(
        'renameDictionary',
        ({ payload }: { payload: { name: string } }) => {
          ;({ name } = payload)
        },
      ),
      listDictionaryUses: answers('listDictionaryUses', () => ({ uses: [] })),
      listCharterUnits: answers('listCharterUnits', () => ({
        units: [{ ...UNIT, parentId: null, depth: 0 }],
      })),
      getDictionarySharing: answers('getDictionarySharing', () => ({ units: [], token: 'none' })),
    },
  }
}

export type DictionaryServer = ReturnType<typeof dictionaryServer>

/** one line of the list */
export const listed = (at: number, more: Partial<ListedDictionary> = {}): ListedDictionary => ({
  id: idOf('d000', at),
  name: `名录 ${String(at)}`,
  unit: UNIT,
  columns: ['名称', '简称'],
  rows: 12,
  repeated: 0,
  changes: 0,
  published: true,
  withdrawn: false,
  offered: false,
  uses: 0,
  updatedAt: NOW,
  ...more,
})
