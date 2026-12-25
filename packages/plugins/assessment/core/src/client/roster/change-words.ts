import type { LucideIcon } from 'lucide-react'
import { ArrowLeftRightIcon, EqualIcon, MinusIcon, PlusIcon, UndoIcon } from 'lucide-react'
import type { ParticipantEventKind } from '../../roster/kinds.ts'
import { nameless } from './nameless.ts'
import type { ChangeRow } from './use-roster.ts'
import * as m from '#messages'

// What was done to the roster, in words: over the whole of it, where an act is
// about some number of people, and beside one of them, where it is about that
// one.

export const CHANGE_ICON: Readonly<Record<ParticipantEventKind, LucideIcon>> = {
  included: PlusIcon,
  excluded: MinusIcon,
  readmitted: UndoIcon,
  'placement-synced': ArrowLeftRightIcon,
  'placement-kept': EqualIcon,
}

/** the act, with how many people it was about */
export const changeTitle = ({ kind, many }: Pick<ChangeRow, 'kind' | 'many'>): string =>
  ({
    included: m.people_didAdd,
    excluded: m.people_didRemove,
    readmitted: m.people_didReadmit,
    'placement-synced': m.people_didSync,
    'placement-kept': m.people_didKeep,
  })[kind]({ count: many })

/** the same as it stands beside the one person it was about */
export const PERSON_CHANGE: Readonly<Record<ParticipantEventKind, () => string>> = {
  included: () => m.people_wasAdded(),
  excluded: () => m.people_wasRemoved(),
  readmitted: () => m.people_wasReadmitted(),
  'placement-synced': () => m.people_wasSynced(),
  'placement-kept': () => m.people_wasKept(),
}

export const moveSaid = ({ move }: Pick<ChangeRow, 'move'>): string | null =>
  move === null
    ? null
    : m.people_fromTo({ from: move.from ?? nameless(), to: move.to ?? nameless() })

/** the few words after it: where from, what was changed, or why */
export const changeAbout = (
  row: Pick<ChangeRow, 'kind' | 'units' | 'move' | 'reason'>,
  listed: (items: readonly string[]) => string,
): string | null => {
  const moved = moveSaid(row)
  if (moved !== null)
    return row.reason === null ? moved : m.people_andWhy({ what: moved, why: row.reason })
  if (row.kind === 'included')
    return row.units === null
      ? m.people_addedByName()
      : m.people_addedByUnit({ units: listed(row.units) })
  return row.reason ?? (row.kind === 'excluded' ? m.people_noReason() : null)
}
