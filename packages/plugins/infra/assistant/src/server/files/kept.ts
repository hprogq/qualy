import { Effect } from 'effect'
import type { ToolContext } from '../../capability.ts'
import { filesOf, type Conversation, type Message } from '../db.ts'
import { saidOf } from '../log.ts'
import type { Filed } from './told.ts'

/** finds one by its number, for the tools of an ability */
export const fileAmong =
  (files: readonly Filed[]): ToolContext['file'] =>
  (number) => {
    const file = files.find((one) => one.number === number)
    return file && { attachmentId: file.attachmentId, name: file.name }
  }

/** the files of a conversation as they are called in it; the ones kept no more are not among them */
export const filed = (row: Pick<Conversation, 'tenantId' | 'id'>, rows: readonly Message[]) =>
  Effect.map(filesOf(row), (kept): readonly Filed[] => {
    const sent = new Map(
      rows.flatMap((one) =>
        one.role === 'user'
          ? (saidOf(one).attachments ?? []).flatMap((file) =>
              typeof file !== 'string' && 'file' in file ? [[file.file, file] as const] : [],
            )
          : [],
      ),
    )
    return kept.map(({ number, attachmentId }) => ({
      number,
      attachmentId,
      name: sent.get(number)?.name ?? '',
      given: sent.get(number)?.given ?? null,
    }))
  })
