import type { ChangeNote, GroupState, QuestionPartName, QuestionState } from './changes-db.ts'

// What somebody changed about the questions of a round and the groups they
// count in, told from what the database noted before and after.

/** one thing that is different; a group by the name it has, and nothing for none */
export type PaperEdit =
  | { readonly of: 'name'; readonly from: string; readonly to: string }
  /** the group a question counts in, or the one a group adds up into */
  | { readonly of: 'group'; readonly from: string | null; readonly to: string | null }
  | {
      readonly of: 'cap' | 'floor'
      readonly from: string | null
      readonly to: string | null
    }
  /** how many claims somebody may make; null for no limit */
  | { readonly of: 'most'; readonly from: number | null; readonly to: number | null }
  /** something in one of the parts a question is set up in; its versions say what */
  | { readonly of: 'part'; readonly part: QuestionPartName }

export type PaperAct = 'created' | 'edited' | 'published' | 'stopped' | 'resumed' | 'deleted'

export interface PaperChange {
  readonly id: string
  readonly kind: 'item' | 'group'
  readonly subjectId: string
  /** what it was called then */
  readonly name: string
  readonly act: PaperAct
  readonly edits: readonly PaperEdit[]
  readonly version: number | null
  readonly at: number
  readonly actorName: string | null
  readonly reason: string | null
}

const actOf = ({ before, after }: ChangeNote): PaperAct => {
  if (after === null) return 'deleted'
  if (before === null) return 'created'
  const from = (before as QuestionState).status
  const to = (after as QuestionState).status
  if (from === to) return 'edited'
  return to === 'voided' ? 'stopped' : from === 'voided' ? 'resumed' : 'published'
}

export const paperChange = (
  note: ChangeNote,
  groupNames: ReadonlyMap<string, string>,
): PaperChange => {
  const { id, kind, subjectId, before, after, version, at, actorName, reason, parts } = note
  const act = actOf(note)
  const titled = (state: GroupState | QuestionState) =>
    kind === 'item' ? (state as QuestionState).title : (state as GroupState).name
  const named = (group: string | null) => (group === null ? null : (groupNames.get(group) ?? null))
  const edits: PaperEdit[] = []
  if (before !== null && after !== null) {
    if (titled(before) !== titled(after)) {
      edits.push({ of: 'name', from: titled(before), to: titled(after) })
    }
    if (kind === 'group') {
      const [was, is] = [before as GroupState, after as GroupState]
      if (was.parent !== is.parent) {
        edits.push({ of: 'group', from: named(was.parent), to: named(is.parent) })
      }
      if (was.cap !== is.cap) edits.push({ of: 'cap', from: was.cap, to: is.cap })
      if (was.floor !== is.floor) edits.push({ of: 'floor', from: was.floor, to: is.floor })
    } else {
      const [was, is] = [before as QuestionState, after as QuestionState]
      if (was.group !== is.group) {
        edits.push({ of: 'group', from: named(was.group), to: named(is.group) })
      }
      if (was.most !== is.most) edits.push({ of: 'most', from: was.most, to: is.most })
      edits.push(...parts.map((part): PaperEdit => ({ of: 'part', part })))
    }
  }
  return {
    id,
    kind,
    subjectId,
    name: titled((after ?? before)!),
    act,
    edits,
    version: act === 'deleted' ? null : version,
    at,
    actorName,
    reason,
  }
}
