import { createHash } from 'node:crypto'
import { Clock, Duration, Effect, Stream } from 'effect'
import { type Orm, type QueryFailed, transaction } from '@qualy/plugin-database/server'
import type { Place } from '@qualy/plugin-documents/document'
import { Documents, PAGES_AT_ONCE } from '@qualy/plugin-documents/server'
import { linesIn } from '@qualy/plugin-documents/copied'
import { Llm, LlmFeatures } from '@qualy/plugin-llm/server'
import { Secrets } from '@qualy/plugin-secrets/plugin'
import { Storage } from '@qualy/plugin-storage/server'
import {
  type Task,
  TaskFailed,
  type TaskHandler,
  type TaskPostponed,
} from '@qualy/plugin-tasks/server'
import { cut } from '../structure/blocks.ts'
import { type SourceLine, tidied } from '../structure/lines.ts'
import { type Asking, askingOf, type AskError } from './asking.ts'
import { type ClauseDraft, clausesOf, type LeftOut } from './clauses.ts'
import {
  addClauses,
  addDoubts,
  changeEdition,
  charterOf,
  clausesIn,
  clearEdition,
  type EditionRow,
  editionOf,
  keepPage,
  type PageRow,
  pagesOf,
  pagesReadBy,
} from './db.ts'
import { carried } from './changes.ts'
import { likenessOf } from './likeness.ts'
import { type NameFound, nameOf, topicsOf } from './naming.ts'
import { secretOf } from './pictures.ts'
import { COPY } from './prompts.ts'
import { agreedLines, type DoubtDraft, seated, twiceRead } from './scans.ts'
import type { Dropped, LeftClause, PageLine, Remark, Seen } from './shapes.ts'
import { type Inlaid, linesOfPage, partsOf, refusalOf, sourceOf } from './source.ts'

// A file from the moment it was handed in to where somebody can proofread it.
//
// Read once, a page at a time and each page kept as soon as it is read, so
// that whatever breaks it off - a restart, a provider that is busy - costs
// the page it was at and no more. A page that brings its words is taken at
// its word. One that is only a picture is read by two models that know
// nothing of each other; where the institution has none, it stays a picture
// for somebody to write down, and the rest of the file is as good as ever.

export const READ = 'assessment.charter.read'

/** what finds the clauses of a file: another number may find others */
export const READER = 'structure@1'

/** a file longer than this is a library of its own */
export const PAGES_MOST = 200
/** how large a picture goes to a model: as large as it can make anything of */
const SIDE = 1_600
/** pages read by models side by side */
const PAGES_BESIDE = 3
const PAGE_TOKENS = 8_000
/** a picture on a page of words says less, and one that says nothing is not looked at for long */
const FIGURE_TOKENS = 3_000
/** a picture smaller than this part of its page is a mark and has nothing to say */
const FIGURE_LEAST = 40_000
const FIGURES_MOST = 4

const bytesOf = Effect.fnUntraced(
  function* (storage: Storage['Service'], tenantId: string, attachmentId: string) {
    const { body } = yield* storage.read({ tenantId, attachmentId }, () => Effect.void)
    const chunks = yield* Stream.runCollect(
      Stream.fromAsyncIterable(body, () => new TaskFailed({ reason: 'file-broken-off' })),
    )
    return new Uint8Array(Buffer.concat(chunks))
  },
  Effect.scoped,
  Effect.catchTags({
    STORAGE_ATTACHMENT_NOT_FOUND: () => Effect.succeed(null),
    STORAGE_BACKEND_UNAVAILABLE: () => Effect.fail(new TaskFailed({ reason: 'storage' })),
  }),
)

interface ReadByModels {
  readonly lines: readonly PageLine[]
  readonly seen: Pick<Seen, 'by'>
  readonly unclear: boolean
  readonly doubts: readonly DoubtDraft[]
}

interface PictureOf {
  readonly of: string
  readonly jpeg: string
}

/** what each of the two who read makes of a picture: its words, or whether there was anybody to ask */
const bothAsked = (ask: Asking, picture: PictureOf, maxOutputTokens: number) => {
  const asked = (step: 'read' | 'locate') =>
    ask.words({ step, prompt: COPY, text: COPY.text, pictures: [picture], maxOutputTokens }).pipe(
      Effect.map((said) => ({ said, tried: true })),
      Effect.catchTag('Unasked', ({ tried }) => Effect.succeed({ said: null, tried })),
    )
  return Effect.all([asked('read'), asked('locate')], { concurrency: 2 })
}

/**
 * The words in a picture that stands on a page of words; null where there is
 * nobody to ask.
 *
 * Most such pictures have none: a badge, an arrow, a scale drawn beside a
 * heading. A model that is asked for words finds some even there, and no two
 * of them find the same, so what only one of them saw is not taken for any.
 */
const readFigure = Effect.fnUntraced(function* (ask: Asking, page: number, picture: PictureOf) {
  const [first, second] = yield* bothAsked(ask, picture, FIGURE_TOKENS)
  if (first.said !== null && second.said !== null) {
    return agreedLines(page, linesIn(first.said), linesIn(second.said))
  }
  const alone = first.said ?? second.said
  if (alone === null) return first.tried || second.tried ? [] : null
  // the other could make nothing of it, and one by itself is not believed
  return first.tried && second.tried ? [] : twiceRead(page, linesIn(alone), []).lines
})

/** a page that is a picture, read by the two who read; null where nobody may be asked */
const readPicture = Effect.fnUntraced(function* (ask: Asking, page: number, picture: PictureOf) {
  const [{ said: first }, { said: second }] = yield* bothAsked(ask, picture, PAGE_TOKENS)
  // either of them can be read alone; it is only less sure
  const words = first ?? second
  if (words === null) return null
  const { lines, doubts, unclear } = twiceRead(
    page,
    linesIn(words),
    first === null || second === null ? [] : linesIn(second),
  )
  return {
    lines,
    doubts,
    unclear,
    seen: {
      by: [
        ...(first === null ? [] : [{ model: 'read', prompt: COPY.id, said: first }]),
        ...(second === null ? [] : [{ model: 'locate', prompt: COPY.id, said: second }]),
      ],
    },
  } satisfies ReadByModels
})

/** a place on a part of a page, as a place on the page */
const onPage = (within: Place, place: Place | null): Place => {
  const [l, t, r, b] = within
  const [x0, y0, x1, y1] = place ?? [0, 0, 1000, 1000]
  const across = (x: number) => Math.round(l + (x / 1000) * (r - l))
  const down = (y: number) => Math.round(t + (y / 1000) * (b - t))
  return [across(x0), down(y0), across(x1), down(y1)]
}

const areaOf = ([l, t, r, b]: Place) => (r - l) * (b - t)

/** lines in the order in which they stand, those of pictures among the page's own, each with its number */
const inOrder = (page: number, lines: readonly PageLine[]): readonly PageLine[] =>
  lines
    .toSorted((a, b) => (a.place?.[1] ?? 0) - (b.place?.[1] ?? 0))
    .map((line, at) => ({ ...line, id: `${String(page)}-${String(at + 1)}` }))

type Needs = Orm | Llm | LlmFeatures | Storage | Documents | Secrets

/** the pages of a file, those that were not read before, each kept as soon as it is */
const readPages = Effect.fnUntraced(function* (
  task: Task,
  edition: EditionRow,
  ask: Asking,
  password: string | undefined,
) {
  const { tenantId } = task
  const storage = yield* Storage
  const documents = yield* Documents
  const bytes = yield* bytesOf(storage, tenantId, edition.attachmentId)
  if (bytes === null) return { refused: { state: 'unreadable' as const, reason: 'gone' } }
  const open = (wanted: Parameters<typeof documents.open>[1]) =>
    documents
      .open(bytes, { ...wanted, ...(password === undefined ? {} : { password }) })
      .pipe(Effect.mapError(() => new TaskFailed({ reason: 'documents' })))

  const digest = createHash('sha256').update(bytes).digest('hex')
  const opened = yield* open({ from: 1, count: PAGES_AT_ONCE })
  const refused = refusalOf(opened)
  if (refused !== null) {
    if (refused.state !== 'locked') return { refused, digest }
    // an office file with a password is another container, which nothing here opens
    const reason = bytes[0] === 0xd0 ? 'office' : password === undefined ? null : 'wrong-password'
    return { refused: { ...refused, reason }, digest }
  }

  const known = new Map((yield* pagesOf(tenantId, edition.id)).map((page) => [page.number, page]))
  const remarks = new Set<Remark>()
  const keep = Effect.fnUntraced(function* (page: PageRow, total: number) {
    yield* transaction(
      Effect.gen(function* () {
        if (!(yield* task.held)) return
        yield* keepPage(tenantId, edition.id, page)
        known.set(page.number, page)
        yield* pagesReadBy(tenantId, edition.id, known.size, total)
      }),
    )
  })

  if (opened._tag === 'flow') {
    const { pages, pictures } = partsOf(opened.pieces)
    for (const remark of opened.remarks) remarks.add(remark)
    yield* changeEdition(tenantId, edition.id, { paged: false, pagesTotal: pages.length, digest })
    for (const page of pages) {
      if (known.has(page.number)) continue
      const own = pictures.filter(({ part }) => part === page.number)
      const lines = yield* withPictures(ask, edition.id, page.lines, own, () =>
        remarks.add('pages-not-read'),
      )
      yield* keep({ ...page, lines, seen: null, unclear: false }, pages.length)
    }
    return { digest, remarks: [...remarks], pages: [...known.values()] }
  }
  if (opened._tag !== 'pages')
    return { refused: { state: 'unreadable' as const, reason: 'broken' }, digest }

  const { total } = opened
  if (total > PAGES_MOST)
    return { refused: { state: 'unreadable' as const, reason: 'too-long' }, digest }
  yield* changeEdition(tenantId, edition.id, { paged: true, pagesTotal: total, digest })
  for (let from = 1; from <= total; from += PAGES_AT_ONCE) {
    const batch = from === 1 ? opened : yield* open({ from, count: PAGES_AT_ONCE })
    if (batch._tag !== 'pages') return yield* new TaskFailed({ reason: 'documents' })
    // one that cannot be read now breaks nothing off for those beside it
    const [, failures] = yield* Effect.partition(
      batch.pages.filter(({ number }) => !known.has(number)),
      Effect.fnUntraced(function* (page) {
        const { number, width, height, wordless } = page
        const of = `${edition.id}:${String(number)}`
        const drawn = (side: number, within?: Place) =>
          open({ from: number, count: 1, side, ...(within ? { within } : {}) }).pipe(
            Effect.map((one) => (one._tag === 'pages' ? (one.pages[0]?.picture ?? null) : null)),
          )
        if (wordless !== null) {
          const jpeg = yield* drawn(SIDE)
          const read = jpeg === null ? null : yield* readPicture(ask, number, { of, jpeg })
          if (read === null) remarks.add('pages-not-read')
          yield* keep(
            {
              number,
              width,
              height,
              lines: read?.lines ?? [],
              seen: read === null ? { by: [], doubts: [] } : { ...read.seen, doubts: read.doubts },
              unclear: read?.unclear ?? false,
            },
            total,
          )
          return
        }
        // what stands in a picture on a page of words is in none of its lines
        let lines = linesOfPage(page)
        const figures = page.figures
          .filter((figure) => areaOf(figure) >= FIGURE_LEAST && areaOf(figure) < 800_000)
          .slice(0, FIGURES_MOST)
        for (const figure of figures) {
          const jpeg = yield* drawn(SIDE, figure)
          const read = jpeg === null ? null : yield* readFigure(ask, number, { of, jpeg })
          if (read === null || read.length === 0) continue
          lines = inOrder(number, [
            ...lines,
            ...read.map((line) => ({ ...line, place: onPage(figure, line.place) })),
          ])
        }
        yield* keep({ number, width, height, lines, seen: null, unclear: false }, total)
      }),
      { concurrency: PAGES_BESIDE },
    )
    if (failures[0] !== undefined) return yield* Effect.fail(failures[0])
  }
  return { digest, remarks: [...remarks], pages: [...known.values()] }
})

/** the lines of a part with those of its pictures after the line each stands under */
const withPictures = Effect.fnUntraced(function* (
  ask: Asking,
  editionId: string,
  lines: readonly PageLine[],
  pictures: readonly Inlaid[],
  unread: () => void,
) {
  const all: PageLine[] = [...lines]
  for (const [n, { part, after, picture }] of pictures.entries()) {
    const read = yield* readFigure(ask, part, {
      of: `${editionId}:${String(part)}:${String(n + 1)}`,
      jpeg: picture,
    })
    if (read === null) {
      unread()
      continue
    }
    const seat = after === null ? 0 : all.findIndex(({ id }) => id === after) + 1
    all.splice(
      seat,
      0,
      // a place on a picture inside a flow is a place on nothing anybody can be shown
      ...read.map((line, at) => ({
        ...line,
        id: `${after ?? `${String(part)}-0`}.${String(n + 1)}.${String(at + 1)}`,
        place: null,
      })),
    )
  }
  return all
})

const droppedOf = (left: readonly LeftOut[], lines: ReadonlyMap<string, SourceLine>): Dropped[] =>
  left.map(({ lines: ids, why, clauses }) => ({
    lines: ids,
    why,
    text: ids.map((id) => lines.get(id)?.text ?? '').join('\n'),
    ...(clauses === undefined
      ? {}
      : { clauses: clauses.map(({ gap: _, ...clause }): LeftClause => clause) }),
  }))

/** what it is called where nobody could be asked: by its first lines, or else by its file */
const plainTitle = (
  edition: EditionRow,
  left: readonly LeftOut[],
  lines: ReadonlyMap<string, SourceLine>,
) => {
  const own = left
    .filter(({ why }) => why === 'title')
    .flatMap(({ lines: ids }) => ids.map((id) => lines.get(id)?.text.trim() ?? ''))
    .find((text) => [...text].length >= 4)
  return (own ?? edition.fileName.replace(/\.[^.]+$/u, '')).slice(0, 255) || edition.fileName
}

/** the lines that are printed around the pages of a file and no part of what it says */
export const aroundPages = (
  left: readonly { readonly why: string; readonly lines: readonly string[] }[],
): ReadonlySet<string> =>
  new Set(left.filter(({ why }) => why === 'furniture').flatMap(({ lines }) => lines))

/**
 * The clauses of an edition out of its pages, and the places somebody has to
 * look at in the order in which they stand.
 */
export const made = (pages: readonly PageRow[]) => {
  // what a model copied it wrote as one writes it
  const copied = new Set(pages.flatMap(({ number, seen }) => (seen === null ? [] : [number])))
  const source = sourceOf(pages).map((line) =>
    copied.has(line.page) ? line : { ...line, text: tidied(line.text) },
  )
  const { clauses, left, name } = clausesOf(cut(source))
  const order = new Map(source.map(({ id }, at) => [id, at]))
  const aside = aroundPages(left)
  const last = new Set(pages.map(({ lines }) => lines.at(-1)?.id))
  /** the number at the foot of a page, which one of the two who read it left out as nothing it says */
  const isFoot = ({
    line,
    after,
    readings,
  }: {
    readonly line: string
    readonly after: string
    readonly readings: readonly string[]
  }) =>
    last.has(line) &&
    after === '' &&
    readings.includes('') &&
    readings.every((one) => /^[\s\p{P}]*\d{0,4}[\s\p{P}]*$/u.test(one))
  const doubts = seated(
    pages
      .flatMap(({ number, seen }) =>
        (seen?.doubts ?? []).map((doubt) => ({ page: number, ...doubt })),
      )
      .filter(({ line }) => !aside.has(line))
      .filter((doubt) => !isFoot(doubt))
      .toSorted((a, b) => (order.get(a.line) ?? 0) - (order.get(b.line) ?? 0)),
  )
  return { source, clauses, left, name, doubts }
}

const reading = Effect.fn('Library.read')(function* (task: Task) {
  const { tenantId, subject: editionId } = task
  const llm = yield* Llm
  const edition = yield* editionOf(tenantId, editionId)
  if (edition === null || !['waiting', 'reading'].includes(edition.state)) return
  const ask = askingOf(llm, { tenantId, subject: editionId, spare: task.attempt > 1 })
  if (edition.state === 'waiting') yield* changeEdition(tenantId, editionId, { state: 'reading' })

  const password = yield* secretOf(yield* Secrets, tenantId, editionId)
  const read = yield* readPages(task, edition, ask, password)
  if ('refused' in read && read.refused) {
    const { refused, digest } = read
    yield* transaction(
      Effect.gen(function* () {
        if (yield* task.held) {
          yield* changeEdition(tenantId, editionId, { ...refused, ...(digest ? { digest } : {}) })
        }
      }),
    )
    return
  }
  const { digest, remarks, pages } = read
  const { source, clauses, left, name, doubts } = made(
    pages.toSorted((a, b) => a.number - b.number),
  )
  const lines = new Map(source.map((line) => [line.id, line]))

  // the clauses stand without either of these, and are only harder to find:
  // tried twice, and nobody waits for them any longer
  const quietly = <A>(asked: Effect.Effect<A, AskError, Orm | LlmFeatures>, otherwise: A) =>
    asked.pipe(
      Effect.catchTags({
        Unasked: () => Effect.succeed(otherwise),
        TaskFailed: (failure) =>
          task.attempt > 1 ? Effect.succeed(otherwise) : Effect.fail(failure),
      }),
    )
  const [named, topics] = yield* Effect.all(
    [
      source.length === 0
        ? Effect.succeed(null)
        : quietly<NameFound | null>(nameOf(ask, source), null),
      quietly<ReadonlyMap<number, string>>(topicsOf(ask, clauses), new Map()),
    ],
    { concurrency: 2 },
  )

  yield* transaction(
    Effect.gen(function* () {
      if (!(yield* task.held)) return
      const now = yield* editionOf(tenantId, editionId, true)
      if (now?.state !== 'reading') return
      yield* clearEdition(tenantId, editionId)
      const charter = yield* charterOf(tenantId, now.charterId)
      const before =
        charter === null || charter.currentEditionId === null
          ? []
          : yield* clausesIn(tenantId, charter.currentEditionId)
      yield* addClauses(
        tenantId,
        editionId,
        carried(
          clauses.map((clause: ClauseDraft, position) => ({
            ...clause,
            position,
            ...(topics.has(position) ? { topic: topics.get(position)!, topicDrafted: true } : {}),
          })),
          before,
        ),
      )
      yield* addDoubts(tenantId, editionId, doubts)
      // the letter in front of it is named after it, and is not what it is called
      const title = name?.slice(0, 255) ?? named?.title ?? plainTitle(edition, left, lines)
      const likeness = yield* likenessOf(tenantId, now, { title, digest })
      yield* changeEdition(tenantId, editionId, {
        state: 'proofreading',
        reason: null,
        reader: READER,
        remarks,
        dropped: droppedOf(left, lines),
        // what somebody has said of it already is not taken back by a program
        ...(now.drafted.includes('title') ? { title } : {}),
        code: now.code ?? named?.code ?? null,
        issuer: now.issuer ?? named?.issuer ?? null,
        effectiveOn: now.effectiveOn ?? named?.effectiveOn ?? null,
        summary: now.summary ?? named?.summary ?? null,
        drafted: draftedOf(now, named),
        ...likeness,
        tidying: wantsTidying(clauses) ? 'proposed' : null,
      })
    }),
  )
})

/** what a program or a model said of it, and nobody has looked over yet */
const draftedOf = (now: EditionRow, named: NameFound | null): readonly string[] => [
  ...now.drafted.filter((one) => one === 'title'),
  ...(['code', 'issuer', 'effectiveOn', 'summary'] as const).filter(
    (one) => now[one] === null && named !== null && named[one] !== null,
  ),
]

/** so much of a file has no number anybody could refer to it by, and is not little */
const LOOSE = 0.6
const LOOSE_LEAST = 300
/** as many passages under one heading are found by it no better than without */
const UNDER_ONE = 4

/**
 * Whether most of what a file says stands in passages nobody numbered, with
 * no headings to find them by. How long each is says nothing: talk is written
 * down in many short lines as often as in a few long ones.
 */
export const wantsTidying = (
  clauses: readonly Pick<ClauseDraft, 'kind' | 'label' | 'topic' | 'body'>[],
): boolean => {
  const lettersOf = (some: readonly Pick<ClauseDraft, 'body'>[]) =>
    some.reduce((sum, { body }) => sum + [...body].length, 0)
  const said = clauses.filter(({ kind, body }) => kind === 'clause' && body !== '')
  const loose = said.filter(({ label, body }) => label === '' && !body.startsWith('|'))
  const letters = lettersOf(loose)
  return (
    letters >= LOOSE_LEAST &&
    letters >= lettersOf(said) * LOOSE &&
    loose.length >= UNDER_ONE * (clauses.length - said.length)
  )
}

export const readHandler: TaskHandler<Needs> = {
  kind: READ,
  // a long scan is many pages; the gateway holds back what goes out
  concurrency: 2,
  timeout: Duration.minutes(20),
  run: (task): Effect.Effect<void, TaskFailed | TaskPostponed | QueryFailed, Needs> =>
    reading(task),
  onGivenUp: ({ tenantId, subject }, reason) =>
    Effect.gen(function* () {
      yield* Clock.currentTimeMillis
      const edition = yield* editionOf(tenantId, subject)
      if (edition === null || !['waiting', 'reading'].includes(edition.state)) return
      yield* changeEdition(tenantId, subject, {
        state: 'unreadable',
        reason: `gave-up:${reason}`.slice(0, 63),
      })
    }),
}
