import { StampIcon } from 'lucide-react'
import { NothingHere } from '../review/desk/NothingHere.tsx'
import type { Office } from './use-office.ts'
import * as m from '#messages'

/** a list with nothing in it: nothing was recorded, or nothing that is what somebody asked for */
export function NoRecords({
  work,
  onClear,
}: {
  work: Pick<Office, 'may' | 'item'>
  /** the list is narrowed, and this is how it is narrowed to nothing again */
  onClear?: (() => void) | undefined
}) {
  if (onClear !== undefined)
    return (
      <NothingHere
        state="narrowed"
        title={m.office_noMatch()}
        says={m.queue_noMatchSays()}
        onClear={onClear}
      />
    )
  return (
    <NothingHere
      state={work.may ? 'none' : 'shut'}
      icon={StampIcon}
      title={m.office_none()}
      says={work.may ? m.office_noneSays() : m.office_noneShut()}
    />
  )
}
