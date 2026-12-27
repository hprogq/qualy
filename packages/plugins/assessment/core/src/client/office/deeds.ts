import { lazy } from 'react'
import { titleOf } from '../claims/words.ts'
import type { ActDto, RecordDto, UnrecordedRow } from './use-office.ts'
import * as m from '#messages'

// What may be done from here: recording something on people, bringing a list
// of them in from a file, taking records back, and taking a copy away. Each
// is asked about in a window of its own.

/** a record about to be taken back: whose, which, and whether somebody contests it */
export interface Subject {
  readonly entryId: string
  readonly itemId: string
  readonly itemTitle: string
  /** whose it is and what it says, on one line */
  readonly says: string
  readonly contested: boolean
}

/** somebody already chosen as the window opens */
export type Chosen = Pick<
  UnrecordedRow,
  'participantId' | 'name' | 'businessNo' | 'unitId' | 'unitName' | 'has' | 'refused'
>

export type OfficeDeed =
  | { readonly kind: 'record'; readonly itemId: string | null; readonly people: readonly Chosen[] }
  | { readonly kind: 'import'; readonly itemId: string | null }
  /** `others` of the records somebody took cannot be taken back */
  | { readonly kind: 'revoke'; readonly on: readonly Subject[]; readonly others: number }
  /** all that is left of what one act recorded */
  | { readonly kind: 'revoke-act'; readonly act: ActDto }
  /** only these rows of the list, or as many of it as is chosen in the window */
  | { readonly kind: 'take'; readonly picked: readonly string[] }

export const subjectOf = (record: RecordDto): Subject => ({
  entryId: record.entryId,
  itemId: record.itemId,
  itemTitle: record.itemTitle,
  says: [
    record.participantName,
    record.unitName,
    record.itemTitle,
    titleOf(record.name, record.itemTitle),
  ]
    .filter((one, at, all) => one !== null && one !== '' && all.indexOf(one) === at)
    .join(m.records_comma()),
  contested: record.state === 'review' || record.state === 'owner' || record.state === 'stuck',
})

export const revocable = (records: readonly RecordDto[]) =>
  records.filter((record) => record.revoke.state === 'available')

const load = {
  open: () => import('./OpenRecord.tsx'),
  record: () => import('./RecordDialog.tsx'),
  import: () => import('./ImportDialog.tsx'),
  revoke: () => import('./RevokeDialog.tsx'),
  take: () => import('./OfficeExport.tsx'),
}
export const OpenRecord = lazy(() => load.open().then((one) => ({ default: one.OpenRecord })))
export const RecordDialog = lazy(() => load.record().then((one) => ({ default: one.RecordDialog })))
export const ImportDialog = lazy(() => load.import().then((one) => ({ default: one.ImportDialog })))
export const RevokeDialog = lazy(() => load.revoke().then((one) => ({ default: one.RevokeDialog })))
export const OfficeExport = lazy(() => load.take().then((one) => ({ default: one.OfficeExport })))

/** brings what opens over the page before anybody asks for it; settled with the drawer */
export const fetchLayers = () => {
  const { open, ...others } = load
  for (const one of Object.values(others)) one().catch(() => {})
  return open()
}
