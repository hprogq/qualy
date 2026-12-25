import type { EvidencePayload } from './evidence-spec.ts'
import { answerOf, fieldsOf, type EntryDto, type ItemDto } from './model.ts'

/** what the round has granted so far, as the result endpoint reports it */
export interface Standing {
  total: string
  groups: readonly {
    groupId: string
    parentGroupId: string | null
    name: string
    itemsTotal: string
    childrenTotal: string
    raw: string
    final: string
    cap: string | null
    floor: string | null
  }[]
  lines: readonly {
    lineId: string
    kind:
      | 'entry'
      | 'entry-not-counted'
      | 'excluded-evidence'
      | 'item-voided'
      | 'group-adjustment'
      | 'derived'
    label: string
    value: string
    itemId?: string | undefined
    provenance?: { entryId?: string | undefined } | undefined
  }[]
}

export type AbandonConsequence =
  | 'appeal-and-result'
  | 'appeal'
  | 'reopen-and-result'
  | 'reopen'
  | 'result'
  | 'claim'

/**
 * What giving a claim up takes with it, as its owner has to be told before
 * they confirm (ruling of 2026-09-25 #16): giving up is the whole claim,
 * never only what is running on it - an appeal the owner made or a
 * re-examination staff opened ends with it, each named as what it is, and
 * a decided claim's result leaves the score.
 */
export const abandonConsequence = (
  entry: Pick<EntryDto, 'status' | 'openRound'>,
): AbandonConsequence => {
  const running = entry.openRound?.origin
  // only an approval counts toward the score; a refusal stays on it at zero
  const counted = entry.status === 'approved'
  if (running === 'appeal') return counted ? 'appeal-and-result' : 'appeal'
  if (running === 'reopen') return counted ? 'reopen-and-result' : 'reopen'
  return counted ? 'result' : 'claim'
}

/** what one approved claim is worth, when the question pays a flat amount */
export const eachWorth = (item: ItemDto): string | undefined =>
  (
    item.currentRevision?.scoringConfig as
      | { calculator?: { config?: { value?: string } } }
      | undefined
  )?.calculator?.config?.value

/**
 * The two review routes as the participant may know them: step names and
 * nothing else. Who each step lands on - levels, roles, people - is the
 * round's business; a name like "班委初审" is the whole of what this reader
 * is owed. Unnamed steps come back null and the caller numbers them.
 */
export const chainNamesOf = (
  item: ItemDto,
): { normal: readonly (string | null)[]; escalation: readonly (string | null)[] } => {
  const stored = item.currentRevision?.reviewPolicy as
    | ({
        mode?: unknown
        normal?: { stages?: unknown }
        escalation?: { stages?: unknown }
      } | null)
    | undefined
  if (stored == null || stored.mode === 'none') return { normal: [], escalation: [] }
  const nameOf = (stage: unknown): string | null => {
    const label = (stage as { label?: unknown } | null)?.label
    return typeof label === 'string' && label.trim() !== '' ? label.trim() : null
  }
  const listOf = (held: unknown): readonly (string | null)[] =>
    Array.isArray(held) ? held.map(nameOf) : []
  return {
    normal: listOf(stored.normal?.stages),
    escalation: listOf(stored.escalation?.stages),
  }
}

/**
 * The answers so far, read against the question as it now stands.
 *
 * A field is the same field across versions when it keeps its identity - its
 * own id, or its key where it has none - so a renamed key carries its answer
 * with it. Anything whose type
 * changed is left behind rather than reinterpreted: the same characters mean
 * one thing in a date and another in a sentence, and guessing which is not
 * this screen's to do. Fields the new form does not ask for simply stop being
 * asked; new ones arrive empty, which is what a new question deserves.
 */
export const carryPayload = (
  from: ItemDto,
  to: ItemDto,
  payload: EvidencePayload,
): EvidencePayload => {
  const was = fieldsOf(from.currentRevision?.formConfig)
  const now = fieldsOf(to.currentRevision?.formConfig)
  const identity = (field: { id?: string; key: string }) => field.id ?? field.key
  const held = new Map(was.map((field) => [identity(field), field] as const))
  const carried: EvidencePayload = {}
  for (const field of now) {
    const before = held.get(identity(field))
    if (before === undefined || before.type !== field.type) continue
    const value = answerOf(payload, before.key)
    if (value !== undefined) carried[field.key] = value
  }
  return carried
}
