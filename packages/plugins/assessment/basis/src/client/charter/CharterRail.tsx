import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  FileMinusIcon,
  HistoryIcon,
  ListChecksIcon,
  type LucideIcon,
  ScrollTextIcon,
  Share2Icon,
  SpellCheckIcon,
} from 'lucide-react'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { BookRail } from '../kit/BookRail.tsx'
import { type Chapter, sectionName } from './clause-names.ts'
import type { View } from './place.ts'
import * as m from '#messages'

// A charter's own rail: everything there is of it, with its chapters under
// its clauses.

const styles = stylex.create({
  parts: {
    display: { default: 'flex', [at.slim]: 'none' },
    flexDirection: 'column',
    marginBlock: '3px 8px',
    marginInline: '24px 12px',
  },
  part: {
    display: 'flex',
    width: '100%',
    minHeight: 32,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlock: 0,
    paddingInlineStart: 13,
    paddingInlineEnd: 6,
    borderWidth: 0,
    borderInlineStartWidth: 1,
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    fontSize: 13.5,
    lineHeight: '20px',
    textAlign: 'start',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  partOn: {
    fontWeight: 600,
    color: tokens.foreground,
    borderInlineStartColor: tokens.foreground,
  },
  partName: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  partMany: { fontWeight: 400, color: tokens.mutedForeground },
})

const ENTRY: Readonly<Record<View | 'sharing', readonly [() => string, LucideIcon]>> = {
  proof: [m.view_proof, SpellCheckIcon],
  text: [m.view_text, ScrollTextIcon],
  left: [m.view_left, FileMinusIcon],
  versions: [m.view_versions, HistoryIcon],
  uses: [m.view_uses, ListChecksIcon],
  sharing: [m.view_sharing, Share2Icon],
}

export interface RailLine {
  readonly at: View | 'sharing'
  readonly count?: number
  /** the count is of things somebody still has to do */
  readonly due?: boolean
}

export function CharterRail({
  name,
  state,
  tone,
  entries,
  view,
  chapters,
  chapter,
  facts,
  onDetails,
  onView,
  onChapter,
}: {
  readonly name: string
  readonly state: string
  readonly tone?: 'ok' | 'due' | undefined
  readonly entries: readonly RailLine[]
  readonly view: View
  /** what stands under the entry of the clauses while that is open */
  readonly chapters: readonly Chapter[]
  readonly chapter: string | null
  readonly facts: readonly (readonly [string, ReactNode])[]
  /** changes what is written of it; missing where that may not be */
  readonly onDetails?: (() => void) | undefined
  readonly onView: (view: View | 'sharing') => void
  readonly onChapter: (id: string) => void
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
      facts={facts}
      details={onDetails === undefined ? undefined : { label: m.details_open(), onOpen: onDetails }}
      onPick={onView}
      under={(id) =>
        id === 'text' &&
        view === 'text' &&
        chapters.length > 1 && (
          <div {...stylex.props(styles.parts)}>
            {chapters.map(
              ({ section, clauses }) =>
                section !== null && (
                  <button
                    key={section.id}
                    type="button"
                    aria-current={chapter === section.id || undefined}
                    onClick={() => onChapter(section.id)}
                    {...stylex.props(styles.part, chapter === section.id && styles.partOn)}
                  >
                    <span title={sectionName(section)} {...stylex.props(styles.partName)}>
                      {sectionName(section)}
                    </span>
                    <span {...stylex.props(styles.partMany)}>
                      {clauses.filter(({ kind }) => kind === 'clause').length}
                    </span>
                  </button>
                ),
            )}
          </div>
        )
      }
    />
  )
}
