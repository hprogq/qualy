import { Clock, Duration, Effect } from 'effect'
import { sql } from 'kysely'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Opened, Place } from '@qualy/plugin-documents/document'
import { Documents } from '@qualy/plugin-documents/server'
import { Llm, type LlmFeatures } from '@qualy/plugin-llm/server'
import { Storage } from '@qualy/plugin-storage/server'
import {
  type Task,
  TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import { askingOf } from '../charters/asking.ts'
import { db } from '../charters/db.ts'
import { fileOf } from '../charters/pictures.ts'
import { readPicture, SIDE } from '../charters/reading.ts'
import { offeredIn } from './doubtful.ts'
import { takeFile } from './files.ts'
import { apartName, listFor, writeList } from './importing.ts'
import { oneList, type ReadTable, readTable } from './lists.ts'
import { inRows } from './placed-rows.ts'
import { changeReading, READ_SOURCE, readingFile } from './reading-files.ts'
import type { SourcePage } from './sources.ts'
import { tablesIn } from './tables.ts'

// A list on pages that are pictures: read by two models that know nothing of
// each other, a page at a time and each kept as soon as it is read, and then a
// dictionary as any other file comes to. Where the two read a cell differently
// both readings are in it, for whoever keeps the dictionary to decide.

/** pages read by models side by side */
const BESIDE = 3
/** tables of a file that are not one list are lists of their own, and this many at most */
const LISTS_MOST = 10

type Needs = Orm | Llm | LlmFeatures | Storage | Documents

const EVERYWHERE: Place = [0, 0, 1000, 1000]

/** the pages of a file as any other brings them, whoever read them */
const asOpened = (pages: readonly SourcePage[]): Opened => ({
  _tag: 'pages',
  total: pages.length,
  pages: pages.map(({ number, width, height, lines }) => ({
    number,
    width: width ?? 1,
    height: height ?? 1,
    lines: lines.map(({ place, ...line }) => ({ ...line, place: place ?? EVERYWHERE })),
    wordless: null,
    figures: [],
    picture: null,
  })),
})

/** a page as it was read, in the place of the picture it was */
const keepPage = (task: Task, at: number, page: SourcePage) =>
  transaction(
    Effect.gen(function* () {
      if (!(yield* task.held)) return
      yield* db.query((k) =>
        sql`
          update dictionary_imports
          set pages = jsonb_set(pages, ${`{${String(at)}}`}::text[], ${JSON.stringify(page)}::jsonb),
            pages_read = pages_read + 1
          where tenant_id = ${task.tenantId} and id = ${task.subject}
            and pages -> ${at}::int ->> 'unread' is not null
        `.execute(k as never),
      )
    }),
  )

/** the lists the tables of a file come to: one, or each for itself where they are not */
const groupsOf = (tables: readonly ReadTable[]): readonly (readonly ReadTable[])[] => {
  if (tables.length === 1 || oneList(tables)) return [tables]
  return tables
    .toSorted((a, b) => b.rows.length * b.heads.length - a.rows.length * a.heads.length)
    .slice(0, LISTS_MOST)
    .map((table) => [table])
}

/** which line of its page one is, from 0, by the name the reading gave it */
const lineAt = (line: string): number => Number(line.split('-')[1] ?? 1) - 1

const scanning = Effect.fn('Dictionaries.read')(function* (task: Task) {
  const { tenantId, subject: id } = task
  const file = yield* readingFile(tenantId, id)
  if (file === null || file.reading === 'unreadable') return
  if (file.reading === 'waiting') yield* changeReading(tenantId, id, { reading: 'reading' })
  const refuse = (reason: string) =>
    transaction(
      Effect.gen(function* () {
        if (yield* task.held) yield* changeReading(tenantId, id, { reading: 'unreadable', reason })
      }),
    )

  const storage = yield* Storage
  const documents = yield* Documents
  const bytes = yield* fileOf(storage, tenantId, file.attachmentId)
  if (bytes === null) return yield* refuse('gone')
  const ask = askingOf(yield* Llm, { tenantId, subject: id, spare: task.attempt > 1 })
  const pages = [...file.pages]
  const left = pages.flatMap((page, at) => (page.unread === true ? [at] : []))
  const [, failures] = yield* Effect.partition(
    left,
    Effect.fnUntraced(function* (at) {
      const { number, width, height } = pages[at]!
      const opened = yield* documents
        .open(bytes, { from: number, count: 1, side: SIDE })
        .pipe(Effect.mapError(() => new TaskFailed({ reason: 'documents' })))
      const jpeg = opened._tag === 'pages' ? (opened.pages[0]?.picture ?? null) : null
      const found =
        jpeg === null
          ? null
          : yield* readPicture(
              ask,
              number,
              { of: `${id}:${String(number)}`, jpeg },
              // a list is a table, whichever way a reader writes its cells down
              inRows,
            )
      const page: SourcePage = {
        number,
        width,
        height,
        lines: (found?.lines ?? []).map(({ text, place, cells }) => ({
          text,
          place,
          ...(cells === undefined ? {} : { cells }),
        })),
        read: true,
        // where so much is not sure that nobody could go through it, the page says so by itself
        doubts: (found?.doubts ?? []).map(({ line, before, after, readings }) => ({
          at: lineAt(line),
          before,
          after,
          readings,
        })),
        ...(found === null || found.moved.length === 0
          ? {}
          : { moved: found.moved.map(({ line, cells }) => ({ at: lineAt(line), cells })) }),
      }
      pages[at] = page
      yield* keepPage(task, at, page)
    }),
    { concurrency: BESIDE },
  )
  if (failures[0] !== undefined) return yield* Effect.fail(failures[0])

  const tables = tablesIn(asOpened(pages))
  if (typeof tables === 'string') return yield* refuse(tables)
  const groups = groupsOf(tables.map((table) => readTable(table)))
  yield* transaction(
    Effect.gen(function* () {
      if (!(yield* task.held)) return
      const now = yield* readingFile(tenantId, id)
      // it was taken away while it was being read
      if (now === null) return
      const who = { at: new Date(yield* Clock.currentTimeMillis), userId: file.createdBy }
      const drafts = yield* Effect.forEach(groups, (group, at) => {
        const list = listFor(group, file.fileName)
        const name = apartName(file.fileName, { name: group[0]!.name }, list, at, groups.length)
        return writeList(
          tenantId,
          now.orgNodeId,
          { ...list, name: name.slice(0, 255) },
          who,
          offeredIn(pages, list),
        )
      })
      yield* takeFile(
        storage,
        { tenantId, userId: file.createdBy },
        { id, attachmentId: file.attachmentId, paged: true },
        drafts,
        who.at,
      )
    }),
  ).pipe(Effect.catchTag('ASSESSMENT_DICTIONARY_REFUSED', () => refuse('too-long')))
})

export const readSourceHandler: TaskHandler<Needs> = {
  kind: READ_SOURCE,
  concurrency: 2,
  timeout: Duration.minutes(20),
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    scanning(task),
  onGivenUp: ({ tenantId, subject }, reason) =>
    Effect.gen(function* () {
      const file = yield* readingFile(tenantId, subject)
      if (file === null || file.reading === 'unreadable') return
      yield* changeReading(tenantId, subject, {
        reading: 'unreadable',
        reason: `gave-up:${reason}`.slice(0, 63),
      })
    }),
}
