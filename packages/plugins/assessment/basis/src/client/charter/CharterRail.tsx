import type { ReactNode } from 'react'
import {
  HistoryIcon,
  ListChecksIcon,
  type LucideIcon,
  ScrollTextIcon,
  Share2Icon,
} from 'lucide-react'
import { BookRail } from '../kit/BookRail.tsx'
import type { View } from './place.ts'
import * as m from '#messages'

const ENTRY: Readonly<Record<View | 'sharing', readonly [() => string, LucideIcon]>> = {
  text: [m.view_text, ScrollTextIcon],
  versions: [m.view_versions, HistoryIcon],
  uses: [m.view_uses, ListChecksIcon],
  sharing: [m.view_sharing, Share2Icon],
}

export interface RailLine {
  readonly at: View | 'sharing'
  readonly count?: number
}

/** a charter's own rail: everything there is of it, and under that what stands in it */
export function CharterRail({
  name,
  state,
  tone,
  entries,
  view,
  children,
  onDetails,
  onView,
}: {
  readonly name: string
  readonly state: string
  readonly tone?: 'ok' | 'due' | undefined
  readonly entries: readonly RailLine[]
  readonly view: View
  /** its headings and articles, while its text is open */
  readonly children?: ReactNode
  /** changes what is written of it; missing where that may not be */
  readonly onDetails?: (() => void) | undefined
  readonly onView: (view: View | 'sharing') => void
}) {
  return (
    <BookRail<View | 'sharing'>
      back={{ page: 'assessment-basis/charters', label: m.library_title() }}
      testId="charter-state"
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
      details={onDetails === undefined ? undefined : { label: m.details_open(), onOpen: onDetails }}
      onPick={onView}
    >
      {children}
    </BookRail>
  )
}
