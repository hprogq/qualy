import * as stylex from '@stylexjs/stylex'
import { SearchIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { SearchSelect } from '@qualy/ui/search-select'
import { Skeleton } from '@qualy/ui/skeleton'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import * as m from '#messages'
import { reviewLayout } from '../queue-layout.stylex.ts'
import type { QueuePage } from '../queue.ts'
import type { Grouping } from './grouping.ts'
import { queueStyles } from './styles.ts'
import type { GroupFind } from './use-group-find.ts'
import { useQueueIndex } from './use-queue-index.ts'

// The questions or people the queue is made of, to jump between.

/** a select cannot carry an empty value, so the whole queue needs a name of its own */
const ALL = 'all'

/** the room the index needs beside a list of rows worth reading */
const BOARD_WIDE = reviewLayout.wide

const styles = stylex.create({
  scope: { display: { default: 'block', [BOARD_WIDE]: 'none' }, flex: '0 1 14rem', minWidth: 0 },
  indexFind: {
    display: 'flex',
    alignItems: 'center',
    gap: 6,
    height: 32,
    flexShrink: 0,
    marginBottom: 6,
    paddingInline: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: 8,
    backgroundColor: tokens.surface,
  },
  indexFindIcon: { width: 13, height: 13, flexShrink: 0, color: tokens.mutedForeground },
  indexFindInput: {
    width: '100%',
    minWidth: 0,
    borderWidth: 0,
    outline: 'none',
    backgroundColor: 'transparent',
    color: 'inherit',
    fontFamily: 'inherit',
    fontSize: 13,
  },
  indexNote: {
    margin: 0,
    paddingBlock: 8,
    paddingInline: 10,
    fontSize: 12.5,
    lineHeight: 1.5,
    color: tokens.mutedForeground,
  },
  indexNameOn: { fontWeight: 600 },
  indexCount: {
    flexShrink: 0,
    fontSize: 12.5,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  indexCountOn: { color: tokens.foreground },
  boneScope: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    height: 36,
    paddingInline: 12,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: tokens.border,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surface,
  },
})

export interface IndexEntry {
  readonly key: string
  readonly name: string
  readonly note: string | null
  readonly count: number
}

/** an index longer than this is found in by name as well as read down */
const FINDABLE = 10

export function QueueIndex({
  label,
  findLabel,
  total,
  all,
  entries,
  find,
  found,
  picked,
  groupPager,
  onPick,
}: {
  label: string
  findLabel: string
  /** how many groups the whole queue holds, beyond this page of them */
  total: number
  all: IndexEntry
  entries: readonly IndexEntry[]
  find: GroupFind
  /** what was found in the whole queue; null while this page of it is all there is */
  found: readonly IndexEntry[] | null
  picked: string
  groupPager: ReactNode
  onPick: (key: string) => void
}) {
  const needle = find.text.trim().toLowerCase()
  const shown =
    needle === ''
      ? entries
      : (found ??
        entries.filter((entry) =>
          [entry.name, entry.note ?? ''].some((part) => part.toLowerCase().includes(needle)),
        ))
  const more = (find.matches?.groupTotal ?? 0) - shown.length
  const row = (entry: IndexEntry) => {
    const on = entry.key === picked
    return (
      <li key={entry.key === '' ? ALL : entry.key}>
        <button
          type="button"
          data-testid="queue-index-row"
          data-key={entry.key}
          data-count={entry.count}
          aria-current={on || undefined}
          onClick={() => onPick(entry.key)}
          {...stylex.props(queueStyles.indexRow, on && queueStyles.indexRowOn)}
        >
          <span {...stylex.props(queueStyles.indexWords)}>
            <span
              title={entry.name}
              {...stylex.props(queueStyles.indexName, on && styles.indexNameOn)}
            >
              {entry.name}
            </span>
            {entry.note !== null && (
              <span {...stylex.props(queueStyles.indexNote)}>{entry.note}</span>
            )}
          </span>
          <span {...stylex.props(styles.indexCount, on && styles.indexCountOn)}>{entry.count}</span>
        </button>
      </li>
    )
  }
  return (
    <nav aria-label={label} data-testid="queue-index" {...stylex.props(queueStyles.index)}>
      <span {...stylex.props(queueStyles.indexHead)}>
        {label}
        <span>{total}</span>
      </span>
      {(total > FINDABLE || needle !== '') && (
        <label {...stylex.props(styles.indexFind)}>
          <SearchIcon aria-hidden className={stylex.props(styles.indexFindIcon).className} />
          <input
            type="search"
            aria-label={findLabel}
            placeholder={findLabel}
            value={find.text}
            maxLength={200}
            onChange={(event) => find.onText(event.target.value)}
            {...stylex.props(styles.indexFindInput)}
          />
        </label>
      )}
      <ul {...stylex.props(queueStyles.indexList)}>
        {needle === '' && row(all)}
        {shown.map(row)}
      </ul>
      {needle !== '' && !find.looking && (shown.length === 0 || more > 0) && (
        <p role="status" data-testid="queue-index-found" {...stylex.props(styles.indexNote)}>
          {shown.length === 0 ? m.review_findNone() : m.review_findMore({ count: more })}
        </p>
      )}
      {needle === '' && groupPager}
    </nav>
  )
}

export function QueueScope({
  grouping,
  data,
  find,
  loadingSelection,
  onPick,
}: {
  grouping: Grouping
  data: QueuePage
  find: GroupFind
  loadingSelection: string | null
  onPick: (key: string) => void
}) {
  const { all, entries, entriesOf } = useQueueIndex(grouping, data)
  const value = (loadingSelection ?? data.selected) || ALL
  const found = find.matches === null ? null : entriesOf(find.matches.groups)
  // the one picked stays among them, or the select could not say its name
  const offered =
    found === null
      ? entries
      : [
          ...entries.filter(
            (entry) => entry.key === value && !found.some(({ key }) => key === entry.key),
          ),
          ...found,
        ]
  const label =
    grouping === 'person'
      ? m.review_findPerson()
      : grouping === 'time'
        ? m.review_findDay()
        : m.review_findItem()
  return (
    <div data-testid="queue-scope" {...stylex.props(styles.scope)}>
      <SearchSelect
        id="review-queue-scope"
        aria-label={label}
        value={value}
        placeholder={label}
        noMatches={find.looking ? commonMessages.state_loading() : m.review_findNone()}
        onSearch={find.onText}
        options={[
          { value: ALL, label: all.name, count: all.count },
          ...offered.map((entry) => ({
            value: entry.key,
            label: entry.name,
            count: entry.count,
            keywords: entry.note === null ? [] : [entry.note],
          })),
        ]}
        onValueChange={(next) => onPick(next === ALL ? '' : next)}
      />
    </div>
  )
}

export function QueueScopeSkeleton() {
  return (
    <div aria-hidden {...stylex.props(styles.scope)}>
      <div {...stylex.props(styles.boneScope)}>
        <Skeleton width={54} height={10} />
        <Skeleton width={16} height={16} radius={4} />
      </div>
    </div>
  )
}
