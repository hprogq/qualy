import { REASON_ACTS, type ReasonAct } from '../review/reasons.ts'
import { type ResponseTerms, sameTerms } from '../review/terms.ts'

// What somebody changed about the settings of a round, told from what the
// database noted before and after (db/baseline/0001_state_changes.sql).
//
// Told from the notes rather than from a record of its own: they are there
// for every change whoever makes it, drafts included, and a second record
// would be one more thing each write has to remember.

/** one thing that is different */
export type SettingsEdit =
  | { readonly of: 'name'; readonly from: string; readonly to: string }
  | {
      readonly of: 'range'
      readonly from: { readonly start: string; readonly end: string }
      readonly to: { readonly start: string; readonly end: string }
    }
  | { readonly of: 'timezone'; readonly from: string; readonly to: string }
  /** the words of a description are not repeated: they can be pages long */
  | { readonly of: 'description' }
  /** how long somebody may be given to answer; null is a round that sets no deadlines */
  | {
      readonly of: 'terms'
      readonly from: ResponseTerms | null
      readonly to: ResponseTerms | null
    }
  | {
      readonly of: 'reason'
      readonly act: ReasonAct
      readonly did: 'added' | 'renamed' | 'removed' | 'enabled' | 'disabled'
      readonly label: string
      /** what it was called before, where that is what changed */
      readonly was: string | null
    }

export type SettingsAct =
  /** the round was made */
  | 'created'
  /** its first stage was given a time, and it is a draft no longer */
  | 'scheduled'
  /** that was taken back, and it is a draft again */
  | 'unscheduled'
  | 'ended'
  | 'reopened'
  | 'edited'

export interface SettingsChange {
  readonly act: SettingsAct
  readonly edits: readonly SettingsEdit[]
}

type Noted = Readonly<Record<string, unknown>>

const RANGE = /^\[(\d{4}-\d{2}-\d{2}),(\d{4}-\d{2}-\d{2})\)$/

const rangeOf = (noted: Noted) => {
  const match = RANGE.exec(String(noted['range'] ?? ''))
  return match === null ? null : { start: match[1]!, end: match[2]! }
}

/** null for a round without deadlines, and for one noted before there were any */
const termsOf = (noted: Noted): ResponseTerms | null =>
  (noted['terms'] as ResponseTerms | null | undefined) ?? null

interface NotedReason {
  readonly id: string
  readonly label: string
  readonly enabled: boolean
}

/** the reasons of one act, or null where they were still a list of words */
const reasonsOf = (noted: Noted, act: ReasonAct): readonly NotedReason[] | null => {
  const list = (noted['reviewReasons'] as Record<string, unknown> | null | undefined)?.[act]
  if (!Array.isArray(list) || list.some((one) => typeof one !== 'object')) return null
  return list as readonly NotedReason[]
}

const reasonEdits = (before: Noted, after: Noted): readonly SettingsEdit[] =>
  REASON_ACTS.flatMap((act): readonly SettingsEdit[] => {
    const was = reasonsOf(before, act)
    const now = reasonsOf(after, act)
    // the change from words to identities was the system's, not anybody's
    if (was === null || now === null) return []
    const edit = (
      did: Extract<SettingsEdit, { of: 'reason' }>['did'],
      label: string,
      old: string | null = null,
    ): SettingsEdit => ({ of: 'reason', act, did, label, was: old })
    const earlier = new Map(was.map((one) => [one.id, one]))
    const later = new Set(now.map((one) => one.id))
    return [
      ...now.flatMap((one) => {
        const old = earlier.get(one.id)
        if (old === undefined) return [edit('added', one.label)]
        return [
          ...(old.label === one.label ? [] : [edit('renamed', one.label, old.label)]),
          ...(old.enabled === one.enabled
            ? []
            : [edit(one.enabled ? 'enabled' : 'disabled', one.label)]),
        ]
      }),
      ...was.filter((one) => !later.has(one.id)).map((one) => edit('removed', one.label)),
    ]
  })

const actOf = (before: Noted, after: Noted): SettingsAct => {
  const from = before['status']
  const to = after['status']
  if (from === to) return 'edited'
  if (to === 'archived') return 'ended'
  if (from === 'archived') return 'reopened'
  return to === 'draft' ? 'unscheduled' : 'scheduled'
}

/** what the note after says that the one before did not; null where nothing anybody would look for */
export const settingsChange = (before: Noted | null, after: Noted): SettingsChange | null => {
  if (before === null) return { act: 'created', edits: [] }
  const edits: SettingsEdit[] = []
  if (before['name'] !== after['name']) {
    edits.push({ of: 'name', from: String(before['name']), to: String(after['name']) })
  }
  const from = rangeOf(before)
  const to = rangeOf(after)
  if (from !== null && to !== null && (from.start !== to.start || from.end !== to.end)) {
    edits.push({ of: 'range', from, to })
  }
  if (before['timezone'] !== after['timezone']) {
    edits.push({ of: 'timezone', from: String(before['timezone']), to: String(after['timezone']) })
  }
  if ((before['description'] ?? '') !== (after['description'] ?? '')) {
    edits.push({ of: 'description' })
  }
  if (!sameTerms(termsOf(before), termsOf(after))) {
    edits.push({ of: 'terms', from: termsOf(before), to: termsOf(after) })
  }
  edits.push(...reasonEdits(before, after))
  const act = actOf(before, after)
  return act === 'edited' && edits.length === 0 ? null : { act, edits }
}
