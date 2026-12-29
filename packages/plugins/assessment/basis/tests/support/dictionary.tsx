import { Effect } from 'effect'
import type {
  Dictionary,
  DictionaryColumn,
  DictionaryEdition,
  ListedDictionary,
  OpenedFile,
  SheetPart,
} from '../../src/client/api.ts'
import type { Cells } from '../../src/dictionaries/columns.ts'
import { keyOf, primesOf, repeatedIn } from '../../src/dictionaries/keys.ts'

// Dictionaries on a server that is only there in name: one of them keeps what
// it is sent, and a test may put anything in between.

export const DICTIONARY = '01920000-0000-7000-8000-0000000000d1'
export const COPY = '01920000-0000-7000-8000-0000000000d2'
const NOW = '2026-09-01T02:00:00.000Z'
const idOf = (kind: string, at: number) =>
  `01920000-0000-7000-${kind}-${String(at).padStart(12, '0')}`
export const UNIT = { id: idOf('c000', 1), name: '资料处' }
export const OTHER_UNIT = { id: idOf('c000', 2), name: '北区' }

export const COLUMNS: readonly DictionaryColumn[] = [
  { key: 'name', name: '机构名称', kind: 'text', prime: true },
  { key: 'aka', name: '简称', kind: 'text', prime: false },
  { key: 'grade', name: '级别', kind: 'choice', prime: false, options: ['甲级', '乙级'] },
  { key: 'since', name: '收录年份', kind: 'number', prime: false },
  { key: 'until', name: '有效期至', kind: 'date', prime: false },
  { key: 'closed', name: '停办', kind: 'flag', prime: false },
]

export interface Kept {
  readonly key: string
  readonly position: number
  readonly cells: Cells
  readonly offered?: Cells
}
interface Book {
  readonly columns: readonly DictionaryColumn[]
  readonly rows: readonly Kept[]
  readonly label?: string
}

let made = 0
/** a row as it is kept, by the cells it says something in */
export const row = (name: string, cells: Cells = {}): Kept => {
  made += 1
  return { key: idOf('9000', made), position: made, cells: { name, ...cells } }
}

const same = (one: Cells, other: Cells) => {
  const keys = new Set([...Object.keys(one), ...Object.keys(other)])
  return [...keys].every((key) => (one[key] ?? '') === (other[key] ?? ''))
}

export const dictionaryServer = (given: {
  /** what was published, the oldest first */
  readonly published?: readonly Book[]
  /** what is being changed; left out, it is what was published last */
  readonly draft?: Partial<Book>
  readonly dictionary?: Partial<Dictionary>
  /** the files it was made of */
  readonly files?: DictionaryEdition['files']
  /** as many rows as are read at once */
  readonly atOnce?: number
}) => {
  const published: Book[] = [...(given.published ?? [])]
  let name = given.dictionary?.name ?? '合作机构名录'
  let withdrawn = false
  let revision = 1
  const last = () => published.at(-1)
  let draft: Book | null =
    given.draft === undefined && published.length > 0
      ? null
      : { columns: COLUMNS, rows: [], ...last(), ...given.draft }
  const now = (): Book => draft ?? last()!
  /** the edition the reader works with, by its number */
  const at = () => (draft === null ? published.length : published.length + 1)

  const changesOf = (book: Book): number => {
    const before = last()
    if (before === undefined) return book.rows.length
    const was = new Map(before.rows.map((one) => [one.key, one]))
    const is = new Set(book.rows.map(({ key }) => key))
    return (
      book.rows.filter(({ key, cells }) => !was.has(key) || !same(was.get(key)!.cells, cells))
        .length +
      before.rows.filter(({ key }) => !is.has(key)).length +
      (JSON.stringify(before.columns) === JSON.stringify(book.columns) ? 0 : 1)
    )
  }
  const editionOf = (book: Book, number: number, state: DictionaryEdition['state']) => ({
    id: idOf('e000', number),
    number,
    state,
    name,
    label: state === 'draft' ? null : (book.label ?? null),
    columns: [...book.columns],
    rows: book.rows.length,
    repeated: repeatedIn(book.columns, book.rows).length,
    changes: state === 'draft' ? changesOf(book) : 0,
    files: [...(given.files ?? [])],
    revision,
    createdAt: NOW,
    updatedAt: NOW,
    publishedAt: state === 'draft' ? null : NOW,
    publishedBy: state === 'draft' ? null : '宋澄',
  })
  const detail = (): Dictionary => {
    const editions = published
      .map((book, n) =>
        editionOf(book, n + 1, n === published.length - 1 ? 'published' : 'replaced'),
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

  /** every request that changes something, in the order it came */
  const sent: { readonly to: string; readonly payload: unknown }[] = []
  /** what answers in place of the server, once each */
  const instead = new Map<string, Effect.Effect<unknown, unknown>>()
  const READS = /^(get|list|compare|export|dictionaryOverview)/
  const answers =
    <Request,>(to: string, answer: (request: Request) => unknown) =>
    (request: Request) =>
      Effect.suspend(() => {
        if (!READS.test(to)) sent.push({ to, payload: (request as { payload?: unknown }).payload })
        const other = instead.get(to)
        if (other !== undefined) {
          instead.delete(to)
          return other
        }
        return Effect.succeed(answer(request))
      })

  const sheet = (query: { readonly edition?: string; readonly from?: string }): SheetPart => {
    const older = published.findIndex((_, n) => idOf('e000', n + 1) === query.edition)
    const book = older === -1 ? now() : published[older]!
    const open = older === -1 && draft !== null
    const before = open ? last() : undefined
    const was = new Map(before?.rows.map((one) => [one.key, one.cells]))
    const rows = book.rows.toSorted((one, other) => one.position - other.position)
    const from = Number(query.from ?? 0)
    const is = new Set(rows.map(({ key }) => key))
    return {
      edition: {
        id: idOf('e000', older === -1 ? at() : older + 1),
        number: older === -1 ? at() : older + 1,
        state: open ? 'draft' : 'published',
        revision,
      },
      columns: [...book.columns],
      total: rows.length,
      removed: before?.rows.filter(({ key }) => !is.has(key)).length ?? 0,
      from,
      rows: rows.slice(from, from + (given.atOnce ?? 2_000)).map((one) => ({
        ...one,
        ...(before !== undefined && !same(was.get(one.key) ?? {}, one.cells)
          ? { was: was.get(one.key) ?? null }
          : {}),
      })),
    }
  }
  interface Wish {
    readonly columns?: readonly DictionaryColumn[]
    readonly rows: readonly Kept[]
    readonly removed: readonly string[]
  }
  const save = ({ columns, rows, removed }: Wish) => {
    const book = now()
    const gone = new Set([...removed, ...rows.map(({ key }) => key)])
    draft = {
      columns: columns ?? book.columns,
      rows: [...book.rows.filter(({ key }) => !gone.has(key)), ...rows],
    }
    revision += 1
    return {
      editionId: idOf('e000', at()),
      revision,
      rows: draft.rows.length,
      repeated: repeatedIn(draft.columns, draft.rows).length,
      changes: changesOf(draft),
    }
  }

  return {
    sent,
    instead,
    /** what the rows say by now, in their order */
    rows: () =>
      now()
        .rows.toSorted((one, other) => one.position - other.position)
        .map(({ cells }) => cells),
    columns: () => now().columns,
    editions: () => published.map(({ label }) => label),
    /** what tells the rows apart, said shortly */
    keys: () => now().rows.map(({ cells }) => keyOf(primesOf(now().columns), cells)),
    answers: {
      getDictionary: answers('getDictionary', detail),
      getDictionarySheet: answers(
        'getDictionarySheet',
        ({ query }: { query: { edition?: string; from?: string } }) => sheet(query),
      ),
      putDictionarySheet: answers('putDictionarySheet', ({ payload }: { payload: Wish }) =>
        save(payload),
      ),
      copyDictionary: answers('copyDictionary', () => ({
        dictionaryId: COPY,
        editionId: idOf('e000', 90),
        revision: 1,
        rows: now().rows.length,
        repeated: 0,
        changes: 0,
      })),
      publishDictionary: answers(
        'publishDictionary',
        ({ payload }: { payload: { label: string } }) => {
          published.push({ ...now(), label: payload.label })
          draft = null
          return { number: published.length }
        },
      ),
      discardDictionaryDraft: answers('discardDictionaryDraft', () => {
        draft = null
        revision = 1
      }),
      withdrawDictionary: answers(
        'withdrawDictionary',
        ({ payload }: { payload: { withdrawn: boolean } }) => {
          withdrawn = payload.withdrawn
        },
      ),
      renameDictionary: answers(
        'renameDictionary',
        ({ payload }: { payload: { name: string } }) => {
          name = payload.name
        },
      ),
      compareDictionaryEditions: answers('compareDictionaryEditions', () => {
        const [before, after] = [published.at(draft === null ? -2 : -1)!, now()]
        const was = new Map(before.rows.map((one) => [one.key, one.cells]))
        const is = new Map(after.rows.map((one) => [one.key, one.cells]))
        const items = [...new Set([...was.keys(), ...is.keys()])]
          .map((key) => ({ key, was: was.get(key) ?? null, now: is.get(key) ?? null }))
          .filter((one) => !same(one.was ?? {}, one.now ?? {}))
        return {
          items,
          total: items.length,
          page: 1,
          pageSize: 50,
          from: [...before.columns],
          to: [...after.columns],
          added: items.filter((one) => one.was === null).length,
          removed: items.filter((one) => one.now === null).length,
          changed: items.filter((one) => one.was !== null && one.now !== null).length,
        }
      }),
      listDictionaryUses: answers('listDictionaryUses', () => ({ uses: [] })),
      getDictionarySharing: answers('getDictionarySharing', () => ({ units: [], token: 't' })),
      listCharterUnits: answers('listCharterUnits', () => ({
        units: [{ ...UNIT, parentId: null, depth: 0 }],
      })),
    },
  }
}

export type DictionaryServer = ReturnType<typeof dictionaryServer>

/** a file somebody hands over, and what the server finds in it */
export const fileServer = (
  opened: Partial<OpenedFile>,
  list: {
    readonly columns: readonly { readonly name: string; readonly kind: 'text' }[]
    readonly rows: readonly (readonly string[])[]
  } = { columns: [], rows: [] },
) => ({
  prepareDictionaryUpload: () =>
    Effect.succeed({
      reservationId: idOf('f000', 2),
      attachmentId: idOf('f000', 3),
      grant: { driver: 'browser-suite', payload: {} },
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    }),
  openDictionaryImport: () =>
    Effect.succeed({
      importId: idOf('f000', 1),
      fileName: '机构清单.xlsx',
      tables: [{ name: '清单', pages: null, rows: 3, columns: ['名称', '等级'], chosen: true }],
      together: false,
      scanned: false,
      unread: 0,
      ...opened,
    } satisfies OpenedFile),
  listDictionaryImportRows: ({ query }: { query: { from?: string } }) =>
    Effect.succeed({
      columns: list.columns,
      total: list.rows.length,
      from: Number(query.from ?? 0),
      rows: list.rows.slice(Number(query.from ?? 0)),
    }),
})

/** one as the list of them has it */
export const listed = (at: number, more: Partial<ListedDictionary> = {}): ListedDictionary => ({
  id: idOf('d000', at),
  name: `名录 ${String(at)}`,
  unit: UNIT,
  columns: ['名称', '简称'],
  few: ['远江技术中心', '海湾信息中心'],
  rows: 12,
  withdrawn: false,
  revising: false,
  uses: 0,
  publishedAt: NOW,
  ...more,
})
