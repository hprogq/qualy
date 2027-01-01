import * as m from '#messages'
import type { FileRefusal } from '../errors.ts'

// The files that go along with what is being written. Each is uploaded the
// moment it is chosen, so that a message is never held up by one, and what
// cannot be read is said while it can still be put right.

/** a file beside the words, and how far it has come */
export interface Along {
  /** tells two choices of one file apart */
  readonly key: string
  readonly name: string
  readonly size: number
  readonly state: 'coming' | 'there' | 'failed'
  /** how much of it is there, of 1; once all of it is, it is being opened */
  readonly part: number
  /** what it is sent by */
  readonly id?: string | undefined
  readonly pages?: number | null | undefined
  /** why it cannot go along */
  readonly why?: FileRefusal | undefined
}

/** the kinds that can be read, for the window files are chosen in */
export const ACCEPTED =
  '.pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,image/png,image/jpeg,image/webp,application/pdf,text/plain'
export const FILE_BYTES = 20 * 1024 * 1024
/** as many as go with one message */
export const FILES_AT_ONCE = 10

const WHY: Readonly<Record<FileRefusal, () => string>> = {
  'too-large': m.fileTooLarge,
  'space-full': m.fileSpaceFull,
  'uploads-exceeded': m.fileUploadsExceeded,
  'tenant-full': m.fileTenantFull,
  locked: m.fileLocked,
  unopened: m.fileUnopened,
  'too-long': m.fileTooLong,
  broken: m.fileBroken,
  empty: m.fileEmpty,
  later: m.fileLater,
}
export const whyOf = (why: FileRefusal | undefined): string => WHY[why ?? 'later']()
