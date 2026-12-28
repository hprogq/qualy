import { Fragment, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import {
  ArrowLeftIcon,
  FileMinusIcon,
  HistoryIcon,
  ListChecksIcon,
  type LucideIcon,
  PencilIcon,
  ScrollTextIcon,
  Share2Icon,
  SpellCheckIcon,
} from 'lucide-react'
import { IconKey } from '@qualy/ui/icon-key'
import { RailEntry, RailFold, RailList } from '@qualy/ui/rail'
import { rail as at } from '@qualy/ui/rail/widths.stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { PageLink } from '@qualy/web-runtime'
import { type Chapter, sectionName } from './clause-names.ts'
import type { View } from './place.ts'
import * as m from '#messages'

// A charter's own rail: the way back to the others, what it is called and how
// it stands, everything there is of it - with its chapters under its clauses -
// and what is written of it besides.

const styles = stylex.create({
  head: { flexShrink: 0, paddingBlockStart: 8 },
  back: {
    display: 'inline-flex',
    boxSizing: 'border-box',
    height: { default: 30, [at.slim]: 52 },
    width: { default: 'auto', [at.slim]: 'calc(100% - 16px)' },
    flexDirection: { default: 'row', [at.slim]: 'column' },
    alignItems: 'center',
    justifyContent: 'center',
    gap: { default: 7, [at.slim]: 5 },
    marginInlineStart: { default: 16, [at.slim]: 8 },
    paddingInline: 7,
    borderRadius: 8,
    fontSize: { default: 13, [at.slim]: 11.5 },
    lineHeight: { default: '20px', [at.slim]: '14px' },
    whiteSpace: 'nowrap',
    textDecoration: 'none',
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
  },
  backIcon: {
    width: { default: 14, [at.slim]: 18 },
    height: { default: 14, [at.slim]: 18 },
    flexShrink: 0,
  },
  named: { display: { default: 'block', [at.slim]: 'none' } },
  nameLine: {
    display: 'flex',
    minWidth: 0,
    alignItems: 'flex-start',
    gap: 2,
    paddingBlockStart: 3,
    paddingInline: '24px 10px',
  },
  name: {
    minWidth: 0,
    margin: 0,
    fontSize: 16,
    lineHeight: '24px',
    fontWeight: 600,
    letterSpacing: '-0.005em',
    textWrap: 'pretty',
    overflowWrap: 'anywhere',
  },
  pencil: { width: 26, height: 24, flexShrink: 0 },
  state: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    margin: 0,
    paddingBlock: '2px 15px',
    paddingInline: '24px 12px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  dot: {
    width: 7,
    height: 7,
    flexShrink: 0,
    borderRadius: 4,
    backgroundColor: marks.past,
  },
  dotOk: { backgroundColor: marks.settled },
  dotDue: { backgroundColor: marks.due },
  icon: { width: '100%', height: '100%' },
  count: { paddingInlineEnd: 6, fontSize: 13, color: tokens.mutedForeground },
  countDue: {
    minWidth: 20,
    boxSizing: 'border-box',
    marginInlineEnd: 2,
    paddingInline: 6,
    borderRadius: 10,
    fontSize: 12,
    lineHeight: '20px',
    fontWeight: 600,
    textAlign: 'center',
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 22%, ${tokens.surface})`,
  },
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
  facts: {
    display: { default: 'grid', [at.slim]: 'none' },
    gridTemplateColumns: 'max-content minmax(0, 1fr)',
    columnGap: 12,
    rowGap: 6,
    margin: 0,
    marginBlockStart: 18,
    paddingInline: '24px 14px',
    fontSize: 13,
    lineHeight: '19px',
  },
  fact: { display: 'contents' },
  what: { color: tokens.mutedForeground },
  value: { margin: 0, overflowWrap: 'anywhere' },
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
  const icon = stylex.props(styles.icon)
  return (
    <>
      <div {...stylex.props(styles.head)}>
        <PageLink page="assessment-basis/charters" className={stylex.props(styles.back).className}>
          <ArrowLeftIcon aria-hidden {...stylex.props(styles.backIcon)} />
          {m.library_title()}
        </PageLink>
        <div {...stylex.props(styles.named)}>
          <div {...stylex.props(styles.nameLine)}>
            <h1 {...stylex.props(styles.name)}>{name}</h1>
            {onDetails !== undefined && (
              <IconKey label={m.details_open()} onClick={onDetails} xstyle={styles.pencil}>
                <PencilIcon size={14} aria-hidden />
              </IconKey>
            )}
          </div>
          <p role="status" data-testid="charter-state" {...stylex.props(styles.state)}>
            <span
              aria-hidden
              {...stylex.props(
                styles.dot,
                tone === 'ok' && styles.dotOk,
                tone === 'due' && styles.dotDue,
              )}
            />
            {state}
          </p>
        </div>
      </div>
      <RailList label={name}>
        {entries.map(({ at: one, count, due = false }) => {
          const [word, Icon] = ENTRY[one]
          return (
            <Fragment key={one}>
              <RailEntry
                id={one}
                icon={<Icon {...icon} />}
                label={word()}
                chosen={one === view}
                rides={due}
                onPick={() => onView(one)}
                {...(count === undefined
                  ? {}
                  : {
                      end: (
                        <span {...stylex.props(due ? styles.countDue : styles.count)}>{count}</span>
                      ),
                    })}
              />
              {one === 'text' && view === 'text' && chapters.length > 1 && (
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
              )}
            </Fragment>
          )
        })}
      </RailList>
      <dl {...stylex.props(styles.facts)}>
        {facts.map(([what, value]) => (
          <div key={what} {...stylex.props(styles.fact)}>
            <dt {...stylex.props(styles.what)}>{what}</dt>
            <dd {...stylex.props(styles.value)}>{value}</dd>
          </div>
        ))}
      </dl>
      <RailFold preference="workbench-rail-folded" label={m.rail_fold()} />
    </>
  )
}
