import { Effect } from 'effect'
import type { ClaimAtHand, ClaimBeside, PromptWords } from '@qualy/plugin-assessment/plugin'
import type { Documents } from '@qualy/plugin-documents/server'
import type { AttachmentMeta, Storage } from '@qualy/plugin-storage/server'
import type { Reading } from '../../reading.ts'
import type { Asking } from '../asking.ts'
import { readingsOf } from '../db.ts'
import { materialOf } from '../material.ts'
import { READ } from '../prompts.ts'
import type { Sheet } from '../sheets.ts'
import { byFactsAlone, type Other, repeatsFound, shortlisted } from './repeats.ts'
import { toldOf } from './told.ts'

// A claim held beside what else its person handed in, from the claims
// themselves to what was found.
//
// Their files were read when they were looked at, if they ever were. Of the
// few that come near, whatever was never read is read now, a page or two of
// each: what was filed is short and may be wrong, and the number that tells
// two documents apart stands on the documents.

/** pages read of the other claims for one look, and of each of them */
const PAGES_MOST = 10
const PAGES_OF_ONE = 3
const FILES_OF_ONE = 2

/** what makes two stored files one: what they hold, whatever they are called */
const contentOf = ({ integrityAlgorithm, integrityValue, size }: AttachmentMeta) =>
  `${integrityAlgorithm}:${integrityValue}:${size}`

const linesOf = (sheets: readonly Pick<Sheet, 'lines'>[]) =>
  sheets.flatMap(({ lines }) => lines.map(({ text }) => text))

/** what is known of some files already, page after page */
const knownOf = (known: ReadonlyMap<string, Reading>, files: readonly string[]) => {
  const pages = [...known]
    .map(([at, reading]) => {
      const [file = '', page] = at.split(' ')
      return { file, page: Number(page), reading }
    })
    .filter(({ file }) => files.includes(file))
    .toSorted((a, b) => files.indexOf(a.file) - files.indexOf(b.file) || a.page - b.page)
  return linesOf(pages.map(({ reading }) => reading))
}

const mayBeRead = ({ files }: ClaimBeside) => files.slice(0, FILES_OF_ONE)

export const heldBeside = Effect.fn('Check.beside')(function* (input: {
  readonly claim: ClaimAtHand
  readonly sheets: readonly Sheet[]
  readonly beside: readonly ClaimBeside[]
  readonly storage: Storage['Service']
  readonly documents: Documents['Service']
  readonly words: PromptWords
  readonly ask: Asking
}) {
  const { claim, sheets, beside, storage, documents, words, ask } = input
  if (beside.length === 0) return { repeats: [] }
  const { tenantId, batchId, subject } = claim
  const person = { name: subject.name, number: subject.businessNo }
  const own = claim.files.map(({ attachmentId }) => attachmentId)
  const theirs = beside.flatMap(({ files }) => files)
  const contents = new Map(
    (yield* storage.metadataMany({
      tenantId,
      attachmentIds: [...new Set([...own, ...theirs])],
    })).map((meta) => [meta.id, contentOf(meta)]),
  )
  const ours = new Set(own.flatMap((id) => contents.get(id) ?? []))
  const known = yield* readingsOf(tenantId, theirs, READ.id)

  const told = toldOf(
    { title: claim.question.title, fields: claim.question.fields, note: claim.note },
    linesOf(sheets),
  )
  const others = beside.map((one): Other => ({
    entryId: one.entryId,
    batchId: one.batchId,
    revisionId: one.revisionId,
    round: one.batchId === batchId ? null : one.batchName,
    sameFile: one.files.some((file) => ours.has(contents.get(file) ?? '')),
    told: toldOf(one, knownOf(known, one.files)),
  }))
  const near = yield* shortlisted({ claim: told, others, person, ask })

  let left = PAGES_MOST
  const read: Other[] = []
  for (const other of near) {
    const one = beside.find(({ entryId }) => entryId === other.entryId)!
    if (other.told.lines.length > 0 || one.files.length === 0 || left === 0) {
      read.push(other)
      continue
    }
    const { held } = yield* materialOf({
      tenantId,
      files: mayBeRead(one).map((attachmentId) => ({ attachmentId })),
      most: Math.min(left, PAGES_OF_ONE),
      storage,
      documents,
      ask,
    })
    left -= held.filter(({ readByModel }) => readByModel).length
    read.push({ ...other, told: toldOf(one, linesOf(held.map(({ sheet }) => sheet))) })
  }
  return yield* repeatsFound({ claim: told, others: read, person, words, ask }).pipe(
    // what the program can tell by itself is still so
    Effect.catchTag('Unanswerable', () =>
      Effect.succeed(byFactsAlone({ claim: told, others: read, person })),
    ),
  )
})
