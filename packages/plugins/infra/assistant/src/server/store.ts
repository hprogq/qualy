import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import type { Prompt } from 'effect/ai'
import type { ChangeStatus } from '../view.ts'
import { changed, untold, type Change, type ChangeRow } from './changes.ts'
import { db, history, type Conversation, type Message } from './db.ts'
import { encode, outcome } from './log.ts'
import type { Work } from './work.ts'

// One conversation, open for writing in one transaction that has it locked.
//
// Its revision does two things: it is the place of the last message, and it is
// how a reader tells that something on the screen is old. So whatever changes
// what a reader sees moves it on, with a message or without one, and numbers
// are skipped where nothing was said.

export interface Row {
  readonly prompt: Prompt.Prompt
  readonly artifact?: object | null
  readonly status?: string | null
}

export const open = Effect.fn('Assistant.open')(function* (row: Conversation) {
  const rows: Message[] = [...(yield* history(row))]
  let revision = row.revision
  let work: Work | undefined
  const append = Effect.fn('Assistant.append')(function* (
    turnId: string,
    { prompt, artifact = null, status = null }: Row,
  ) {
    const made = yield* db.query((k) =>
      k
        .insertInto('AssistantMessage')
        .values({
          tenantId: row.tenantId,
          conversationId: row.id,
          turnId,
          sequence: ++revision,
          // a row that says nothing to a model stands among the model's own
          role: prompt.content[0]?.role ?? 'assistant',
          parts: { ...encode(prompt) },
          artifact: artifact && { ...artifact },
          status,
        })
        .returning(['id', 'sequence', 'turnId', 'role', 'parts', 'artifact', 'status'])
        .executeTakeFirstOrThrow(),
    )
    rows.push(made)
    return made
  })
  const amend = Effect.fn('Assistant.amend')(function* (
    id: string,
    set: { readonly artifact?: object; readonly status?: string },
  ) {
    const artifact = set.artifact && { ...set.artifact }
    yield* db.query((k) =>
      k
        .updateTable('AssistantMessage')
        .set({
          ...(artifact ? { artifact } : {}),
          ...(set.status === undefined ? {} : { status: set.status }),
        })
        .where('tenantId', '=', row.tenantId)
        .where('conversationId', '=', row.id)
        .where('id', '=', id)
        .execute(),
    )
    revision++
    const at = rows.findIndex((one) => one.id === id)
    const before = rows[at]
    if (before)
      rows[at] = {
        ...before,
        ...(artifact ? { artifact } : {}),
        ...(set.status === undefined ? {} : { status: set.status }),
      }
  })
  return {
    /** everything said so far, with what this transaction adds */
    get rows(): readonly Message[] {
      return rows
    },
    get revision() {
      return revision
    },
    /** the number the next message will have */
    get next() {
      return revision + 1
    },
    append,
    amend,
    /** what became of a change, beside the message that asked for it */
    settle: (change: ChangeRow, status: ChangeStatus, set: Partial<Change> = {}) =>
      amend(change.messageId, { status, artifact: changed(change, set) }),
    /** all that a model has not been told yet, said now */
    tell: (turnId: string) =>
      Effect.forEach(untold(rows), (change) => append(turnId, outcome(change)), {
        discard: true,
      }),
    /** what the conversation is about, to be kept when it is saved */
    note: (next: Work) => {
      work = next
    },
    save: Effect.fn('Assistant.save')(function* (title?: string) {
      yield* db.query((k) =>
        k
          .updateTable('AssistantConversation')
          .set({
            // where its title came from is in there too, and stays
            ...(work ? { workRecord: { ...row.workRecord, ...work } } : {}),
            ...(title === undefined ? {} : { title }),
            revision,
            lastActiveAt: new Date(),
          })
          .where('tenantId', '=', row.tenantId)
          .where('id', '=', row.id)
          .execute(),
      )
    }),
  }
})
export type Log = Effect.Success<ReturnType<typeof open>>

/** the same id whoever comes to it, for a turn that nobody's message begins */
const idFor = (...of: readonly (string | number)[]): string => {
  const hex = createHash('sha256').update(JSON.stringify(of)).digest('hex')
  const variant = ((parseInt(hex[16]!, 16) & 0x3) | 0x8).toString(16)
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    '8' + hex.slice(13, 16),
    variant + hex.slice(17, 20),
    hex.slice(20, 32),
  ].join('-')
}

const begun = (row: Conversation, idempotencyKey: string) =>
  db.query((k) =>
    k
      .insertInto('AssistantTurn')
      .values({
        tenantId: row.tenantId,
        conversationId: row.id,
        idempotencyKey,
        status: 'running',
      })
      .onConflict((c) => c.columns(['tenantId', 'conversationId', 'idempotencyKey']).doNothing())
      .returning('id')
      .executeTakeFirst(),
  )
/** a turn for something a person sent; nothing when that very request began one already */
export const begin = (row: Conversation, key: string) => begun(row, key)
/** a turn for what became of a change, which only begins once */
export const goOn = (row: Conversation, change: number) => begun(row, idFor(row.id, change))
