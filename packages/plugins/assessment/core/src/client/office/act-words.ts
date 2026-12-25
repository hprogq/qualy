import type { ActRow } from './use-office.ts'
import * as m from '#messages'

// Each time the office did something, in a few words.

/** what was done, and to how many */
export const actTitle = ({ kind, many }: Pick<ActRow, 'kind' | 'many'>): string => {
  const count = { count: many }
  switch (kind) {
    case 'recorded':
      return m.office_didRecord(count)
    case 'imported':
      return m.office_didImport(count)
    case 'revoked':
      return m.office_didRevoke(count)
    default:
      return m.office_didAnew(count)
  }
}

/** what it recorded, in the fewest words that tell it: what was said, or the file it came in */
export const actAbout = (act: Pick<ActRow, 'kind' | 'name' | 'filename' | 'reason'>): string => {
  if (act.kind === 'imported') return act.filename ?? ''
  if (act.kind === 'revoked') return act.reason ?? ''
  return act.name
    .map(({ label, value }) => (label === null ? value : `${label} ${value}`))
    .join(m.records_comma())
}

/** why it was done, where that is not what it is told by already */
export const actReason = ({ kind, reason }: Pick<ActRow, 'kind' | 'reason'>): string | null =>
  kind === 'revoked' ? null : reason

/** how much of it was taken back since */
export const actLeft = ({ kind, many, left }: Pick<ActRow, 'kind' | 'many' | 'left'>) =>
  (kind !== 'recorded' && kind !== 'imported') || left === many
    ? null
    : left === 0
      ? m.office_actGone()
      : m.office_actPartly({ count: many - left })
