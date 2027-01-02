import { Schema as S } from 'effect'
import { changesIn, openIn } from './changes.ts'
import type { Message } from './db.ts'
import { begunWith, gateOf, isReply, saidOf } from './log.ts'
import { summaryOf, type Summary, type Work } from './work.ts'

// The earlier part of a long conversation, as a model goes on with it
// (docs/architecture/assistant.md, 4.9).
//
// A conversation never ends by its length. When a request has grown past
// COMPACT_BYTES its model writes down what it needs of the earlier part, and
// from then on that is sent in its place. Nothing is taken from the
// conversation itself: its reader sees all of it, and a later digest is made
// from the one before and what came after it.
//
// What people decided, what was done and what waits is not left to the
// model's memory. The platform knows it, and says it beside the notes.

/**
 * From here on the earlier part is put into notes. Well within what the models
 * read: every step pays for all that is sent with it.
 */
export const COMPACT_BYTES = 320 * 1024
/** how much of the end stays word for word */
const KEPT_BYTES = 48 * 1024
/** less than this is not worth the notes, nor a beginning that no provider has seen */
const WORTH_BYTES = 32 * 1024
/** as much of their last message as says what is wanted; the rest of it may be a document */
const LATEST = 2000

const Digest = S.Struct({
  /** the last message it is about */
  upTo: S.Int,
  /** what the model wrote down; empty where it did not manage to */
  notes: S.String,
  /** the abilities whose content may be in the notes, which are sent only while all of them may be used */
  uses: S.Array(S.String),
})
export type Digest = typeof Digest.Type
const isDigested = S.is(S.Struct({ digest: Digest }))

export const digestOf = ({ artifact }: Pick<Message, 'artifact'>): Digest | undefined =>
  isDigested(artifact) ? artifact.digest : undefined
/** the one that holds: the last, which has the ones before it in it */
export const digestIn = (rows: readonly Message[]): Digest | undefined => {
  const last = rows.findLast((row) => digestOf(row) !== undefined)
  return last && digestOf(last)
}
/** what is still sent word for word */
export const keptIn = (rows: readonly Message[]): readonly Message[] => {
  const { upTo = 0 } = digestIn(rows) ?? {}
  return rows.filter(({ sequence }) => sequence > upTo)
}

/**
 * Up to which message a conversation can be put into notes now; nothing where
 * that would leave out next to nothing. What is kept begins with a message or a reply,
 * so no result stands without its call, and the last of them is always kept:
 * what it found has not been answered yet.
 */
export const cutAt = (rows: readonly Message[]): number | undefined => {
  const kept = keptIn(rows).filter((row) => !gateOf(row) && !digestOf(row))
  const last = kept.findLastIndex((row) => row.role === 'user' || isReply(row))
  const sizes = kept.map(({ parts }) => Buffer.byteLength(JSON.stringify(parts)))
  const sum = (from: number, to?: number) => sizes.slice(from, to).reduce((a, b) => a + b, 0)
  let start = last
  let bytes = sum(Math.max(0, last))
  for (let at = last - 1; at > 0; at--) {
    bytes += sizes[at]!
    if (bytes > KEPT_BYTES) break
    if (kept[at]!.role === 'user' || isReply(kept[at]!)) start = at
  }
  return start > 0 && sum(0, start) >= WORTH_BYTES ? kept[start - 1]!.sequence : undefined
}

/** what the platform knows of the part that is not sent any more */
export const broughtOn = (
  rows: readonly Message[],
  work: Work,
  { upTo }: Digest,
  /** whether what is of this kind, or of this ability, may be spoken of */
  may: { readonly object: (type: string) => boolean; readonly ability: (code: string) => boolean },
): Summary & {
  readonly latest?: string
  readonly files?: readonly { readonly file: number; readonly name: string }[]
  readonly waiting?: readonly {
    readonly change: number
    readonly operation: string
    readonly objects: readonly string[]
  }[]
} => {
  const gone = rows.filter(({ sequence }) => sequence <= upTo)
  const changes = changesIn(rows)
  const { results, ...told } = summaryOf(work, begunWith(rows), changes)
  const spoke = rows.findLast(({ role }) => role === 'user')
  const words = spoke && spoke.sequence <= upTo ? Array.from(saidOf(spoke).text.trim()) : []
  const files = gone.flatMap((row) =>
    row.role === 'user'
      ? (saidOf(row).attachments ?? []).flatMap((one) =>
          typeof one === 'object' && 'file' in one ? [{ file: one.file, name: one.name }] : [],
        )
      : [],
  )
  const waiting = changes.flatMap((change) =>
    change.number <= upTo && change.status === 'pending' && may.ability(change.ability)
      ? [
          {
            change: change.number,
            operation: change.operation,
            objects: openIn(change).map((line) => change.lines[line - 1]!.object.name),
          },
        ]
      : [],
  )
  return {
    ...told,
    results: results.filter(({ object }) => may.object(object.type)),
    ...(words.length
      ? { latest: words.slice(0, LATEST).join('') + (words.length > LATEST ? '…' : '') }
      : {}),
    ...(files.length ? { files } : {}),
    ...(waiting.length ? { waiting } : {}),
  }
}
