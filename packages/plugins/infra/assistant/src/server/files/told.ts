import { Effect, Schema as S } from 'effect'
import { Prompt } from 'effect/ai'
import type { Principal } from '@qualy/rbac-contract'
import { refused, type Refused } from '../../capability.ts'
import { filesAlong, type FileAlong, type SentFile } from '../log.ts'
import { PAGES_READ, type FilingTool } from '../tools.ts'
import type { Leaf, Unread } from './book.ts'
import type { Picture, Reader } from './reader.ts'

// What a model is told of a file, and shown of it (docs/architecture/
// assistant.md, 4.8).
//
// A short file goes with its message whole. Of a longer one only what it is:
// how long, its headings, how it begins; and its pages are read when a
// question needs them. Nothing that was read has to be sent again for good:
// the older readings give way when a conversation grows, for the file is
// still there to be read once more.

/** as much as goes with a message without being asked for */
const WHOLE_BYTES = 8 * 1024
const BEGINS = 600
const HEADINGS = 40
/** what one reading may come to: less than an answer of a tool may be */
const READING_BYTES = 24 * 1024
const HITS = 12

/** as much of a text as so many bytes hold */
const within = (text: string, bytes: number) =>
  Buffer.byteLength(text) <= bytes
    ? text
    : new TextDecoder().decode(Buffer.from(text).subarray(0, bytes)).replace(/\uFFFD+$/u, '')

export const alongOf = (
  file: number,
  name: string,
  { unit, total, picture, outline, leaves }: Effect.Success<ReturnType<Reader['describe']>>,
): FileAlong => {
  const long = unit === 'page' ? { pages: total } : { parts: total }
  if (picture) return { file, name, ...long, picture: true }
  const text = leaves.map((leaf) => leaf.text).join('\n\n')
  if (leaves.length === total && Buffer.byteLength(text) <= WHOLE_BYTES)
    return { file, name, ...long, text }
  return {
    file,
    name,
    ...long,
    ...(outline.length
      ? { outline: outline.slice(0, HEADINGS).map(({ at, title }) => `${String(at)}: ${title}`) }
      : {}),
    begins: text.trim().slice(0, BEGINS),
  }
}

const Leaves = S.Array(S.Struct({ page: S.Int, text: S.String, look: S.optional(S.Literal(true)) }))
const Unit = S.Literals(['page', 'part'])
export const ReadLeaves = S.Struct({
  file: S.Int,
  name: S.String,
  /** whether what it has are pages; a part is only a stretch of it */
  unit: Unit,
  of: S.Int,
  pages: Leaves,
  next: S.optional(S.Int),
})
export const Searched = S.Struct({
  file: S.Int,
  name: S.String,
  of: S.Int,
  found: S.Array(S.Struct({ page: S.Int, around: S.String })),
})
export const Looked = S.Struct({
  file: S.Int,
  name: S.String,
  page: S.Int,
  shown: S.Literal(true),
})
const isLooked = S.is(Looked)

/** a file of the conversation, by the number a model calls it by */
export interface Filed {
  readonly number: number
  readonly attachmentId: string
  readonly name: string
  /** what a model had of it with the message it came with (log.ts) */
  readonly given: SentFile['given']
}

/**
 * Whether there is anything to read that is not before a model already. What
 * it was given whole it would only read a second time; pictures are shown by
 * themselves, as long as they are few.
 */
export const isToRead = (files: readonly Filed[]): boolean =>
  files.some(({ given }) => given === null) ||
  files.filter(({ given }) => given === 'picture').length > PICTURES

const READING: Readonly<Record<Unread, string>> = {
  gone: 'file-removed',
  busy: 'try-again-later',
  locked: 'file-locked',
  unopened: 'file-unreadable',
  broken: 'file-unreadable',
  'too-long': 'file-unreadable',
  empty: 'file-empty',
}
const unread = (why: Unread): Refused => refused(READING[why])

const leafTold = ({ at, text, toLookAt }: Leaf) => ({
  page: at,
  text,
  ...(toLookAt ? { look: true as const } : {}),
})

/** runs one of the tools about files, with nothing of the conversation held open */
export const runFiling = Effect.fn('Assistant.filing')(function* (
  reader: Reader,
  as: Principal,
  files: readonly Filed[],
  name: FilingTool,
  given: {
    readonly file: number
    readonly from?: number
    readonly count?: number
    readonly words?: readonly string[]
    readonly page?: number
  },
) {
  const file = files.find(({ number }) => number === given.file)
  if (!file)
    return yield* refused('unknown-file', { details: { files: files.map((x) => x.number) } })
  const { attachmentId } = file
  const about = { file: file.number, name: file.name }
  if (name === 'search_file') {
    const {
      total,
      searched,
      found,
      more,
      nowhere,
      unread: blank,
    } = yield* reader
      .search(as, attachmentId, given.words ?? [], HITS)
      .pipe(Effect.mapError(unread))
    return {
      ...about,
      of: total,
      found: found.map(({ at, around }) => ({ page: at, around })),
      ...(more ? { more } : {}),
      ...(nowhere.length ? { nowhere } : {}),
      ...(searched < total ? { searchedUpTo: searched } : {}),
      // a search finds nothing in a scan: a model has to know which those are
      ...(blank.length ? { onlyToLookAt: blank.slice(0, 50) } : {}),
    }
  }
  if (name === 'look_at_page') {
    const at = given.page ?? 1
    const pictures = yield* reader.look(as, attachmentId, at).pipe(Effect.mapError(unread))
    if (pictures.length === 0) return yield* refused('nothing-to-look-at')
    return { ...about, page: at, shown: true }
  }
  const from = given.from ?? 1
  const { unit, total, leaves } = yield* reader
    .read(as, attachmentId, { from, count: Math.min(given.count ?? 1, PAGES_READ) })
    .pipe(Effect.mapError(unread))
  if (leaves.length === 0) return yield* refused('past-the-end', { details: { of: total } })
  const pages: ReturnType<typeof leafTold>[] = []
  let room = READING_BYTES
  for (const leaf of leaves) {
    const size = Buffer.byteLength(leaf.text)
    if (pages.length > 0 && size > room) break
    pages.push(leafTold({ ...leaf, text: within(leaf.text, room) }))
    room -= size
  }
  const next = pages.at(-1)!.page + 1
  return { ...about, unit, of: total, pages, ...(next <= total ? { next } : {}) }
})

// ---- what there is to look at

/** how many pictures are with a request; what was looked at before them is looked at again */
export const PICTURES = 4

interface Look {
  readonly file: number
  readonly page: number
  /** after which message of the request it is shown */
  readonly after: number
  /** the answer that said it would be, or none for a picture somebody sent */
  readonly call: string | undefined
}

const looksIn = (prompt: Prompt.Prompt): readonly Look[] => {
  const all = prompt.content
  return all.flatMap((message, index): readonly Look[] => {
    if (message.role === 'user')
      return message.content.flatMap((part) =>
        part.type === 'text'
          ? filesAlong(part.text).flatMap(({ file, picture }) =>
              file !== undefined && picture
                ? [{ file, page: 1, after: index, call: undefined }]
                : [],
            )
          : [],
      )
    if (message.role !== 'tool') return []
    // every answer to a reply comes before anything else is said
    let after = index
    while (all[after + 1]?.role === 'tool') after += 1
    return message.content.flatMap((part) =>
      part.type === 'tool-result' && isLooked(part.result)
        ? [{ file: part.result.file, page: part.result.page, after, call: part.id }]
        : [],
    )
  })
}

/**
 * The request with the pages a model asked to see, and the pictures somebody
 * sent, as they look. They are not written down with the conversation: the
 * last few are drawn for each request, and one that was shown before them, or
 * is not there any more, is said to be.
 */
export const withPictures = Effect.fn('Assistant.withPictures')(function* (
  reader: Reader,
  as: Principal,
  files: readonly Filed[],
  prompt: Prompt.Prompt,
) {
  const looks = looksIn(prompt)
  if (looks.length === 0) return prompt
  const shown = new Map<number, { look: Look; pictures: readonly Picture[] }[]>()
  const absent = new Map<string, string>()
  let room = PICTURES
  for (const look of looks.toReversed()) {
    const file = files.find(({ number }) => number === look.file)
    const pictures =
      room > 0 && file
        ? yield* reader
            .look(as, file.attachmentId, look.page)
            .pipe(Effect.orElseSucceed((): readonly Picture[] => []))
        : []
    const some = pictures.slice(0, room)
    if (some.length === 0) {
      if (look.call !== undefined)
        absent.set(look.call, room > 0 ? 'not there any more' : 'call again to see it once more')
      continue
    }
    room -= some.length
    shown.set(look.after, [{ look, pictures: some }, ...(shown.get(look.after) ?? [])])
  }
  return Prompt.fromMessages(
    prompt.content.flatMap((message, index): readonly Prompt.Message[] => {
      const told =
        message.role === 'tool' && absent.size > 0
          ? Prompt.makeMessage('tool', {
              content: message.content.map((part) => {
                const gone = part.type === 'tool-result' ? absent.get(part.id) : undefined
                if (part.type !== 'tool-result' || gone === undefined) return part
                const { file, name, page } = part.result as typeof Looked.Type
                return Prompt.makePart('tool-result', {
                  ...part,
                  result: { file, name, page, shown: gone },
                })
              }),
            })
          : message
      const here = shown.get(index)
      if (!here) return [told]
      const content = here.flatMap(({ look, pictures }) => [
        Prompt.makePart('text', {
          text: `Shown by Qualy: file ${String(look.file)}, page ${String(look.page)}.`,
        }),
        ...pictures.map(({ mediaType, data }) => Prompt.makePart('file', { mediaType, data })),
      ])
      return [told, Prompt.makeMessage('user', { content })]
    }),
  )
})
