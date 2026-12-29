import {
  Columns3CogIcon,
  HistoryIcon,
  ListChecksIcon,
  type LucideIcon,
  Share2Icon,
  Table2Icon,
} from 'lucide-react'
import { BookRail } from '../kit/BookRail.tsx'
import type { View } from './place.ts'
import * as m from '#messages'

type Entry = View | 'sharing'

const ENTRY: Readonly<Record<Entry, readonly [() => string, LucideIcon]>> = {
  rows: [m.rows_title, Table2Icon],
  fields: [m.fields_title, Columns3CogIcon],
  versions: [m.view_versions, HistoryIcon],
  uses: [m.view_uses, ListChecksIcon],
  sharing: [m.view_sharing, Share2Icon],
}

export interface RailLine {
  readonly at: Entry
  readonly count?: number
}

/** a dictionary's own rail: its rows and fields, its editions, and who has to do with it */
export function DictionaryRail({
  name,
  state,
  tone,
  entries,
  view,
  onRename,
  onView,
}: {
  readonly name: string
  readonly state: string
  readonly tone?: 'ok' | 'due' | undefined
  readonly entries: readonly RailLine[]
  readonly view: View
  /** missing where it may not be called something else */
  readonly onRename?: (() => void) | undefined
  readonly onView: (view: Entry) => void
}) {
  return (
    <BookRail<Entry>
      back={{ page: 'assessment-basis/dictionaries', label: m.dictionaries_title() }}
      testId="dictionary-state"
      name={name}
      state={state}
      tone={tone}
      entries={entries.map(({ at: id, ...entry }) => ({
        ...entry,
        id,
        label: ENTRY[id][0](),
        icon: ENTRY[id][1],
      }))}
      chosen={view}
      facts={[]}
      details={
        onRename === undefined ? undefined : { label: m.dictionary_rename(), onOpen: onRename }
      }
      onPick={onView}
    />
  )
}
