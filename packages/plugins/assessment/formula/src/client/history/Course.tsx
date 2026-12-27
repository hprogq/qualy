import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { ContentsHead, ContentsLine, ContentsList } from '@qualy/ui/folio'
import { Button } from '@qualy/ui/button'
import { Skeleton } from '@qualy/ui/skeleton'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useLocale } from '@qualy/web-i18n'
import { LoadFailure, useLoadFailure } from '@qualy/web-runtime'
import { CheckIcon } from 'lucide-react'
import type { FormulaHistoryEntry, FormulaVersionView } from '../../api.ts'
import { useShortWhen } from '../library/library-styles.ts'
import { changeWords } from '../words/change-words.ts'
import { stateKey, type StatePlace } from '../workbench/place.ts'
import type { useHistory } from './use-history.ts'
import * as m from '#messages'

// What became of a formula, on one thread: the draft as it is, every save with
// what it changed, and what was published, which stands out from them.

const THREAD = `color-mix(in oklab, ${tokens.foreground} 16%, transparent)`

const styles = stylex.create({
  lead: { display: 'grid', width: 18, flexShrink: 0, marginInlineEnd: 12, placeItems: 'center' },
  // the thread goes from the middle of one line to the middle of the next
  up: {
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlockStart: 0,
      insetBlockEnd: '50%',
      insetInlineStart: 20.5,
      width: 1,
      backgroundColor: THREAD,
    },
  },
  down: {
    '::after': {
      content: '""',
      position: 'absolute',
      insetBlockStart: '50%',
      insetBlockEnd: 0,
      insetInlineStart: 20.5,
      width: 1,
      backgroundColor: THREAD,
    },
  },
  node: {
    position: 'relative',
    zIndex: 1,
    boxSizing: 'border-box',
    display: 'grid',
    placeItems: 'center',
    borderRadius: '50%',
  },
  saved: {
    width: 7,
    height: 7,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1.5px ${marks.past}, 0 0 0 3px ${tokens.surfaceInset}`,
  },
  onPaper: {
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1.5px ${marks.past}, 0 0 0 3px ${tokens.surface}`,
  },
  published: { width: 18, height: 18, color: tokens.surface, backgroundColor: marks.settled },
  current: {
    width: 18,
    height: 18,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 2px ${tokens.foreground}`,
    '::after': {
      content: '""',
      width: 4,
      height: 4,
      borderRadius: 2,
      backgroundColor: tokens.foreground,
    },
  },
  when: { fontSize: 12.5, whiteSpace: 'nowrap' },
  more: { alignSelf: 'flex-start', marginBlockStart: 10, marginInlineStart: 34 },
  waiting: { display: 'flex', flexDirection: 'column', gap: 18, padding: '8px 14px 8px 42px' },
})

const Lead = ({
  first,
  last,
  children,
}: {
  readonly first: boolean
  readonly last: boolean
  readonly children: ReactNode
}) => (
  <span aria-hidden {...stylex.props(styles.lead, !first && styles.up, !last && styles.down)}>
    {children}
  </span>
)

/** what a save is, where it is not simply what was typed */
const originWords = (revision: FormulaHistoryEntry): string | null => {
  switch (revision.origin) {
    case 'created':
      return m.history_revisionCreated()
    case 'copied-from-template':
      return m.history_revisionCopied()
    case 'restored-from-version':
      return m.history_revisionRestoredRelease({ name: revision.sourceVersion?.releaseName ?? '' })
    case 'restored-from-draft':
      return m.history_restoredEarlier()
    case 'saved':
      return null
  }
}

/** a save in a few words: what it changed, or where it came from */
export const revisionWords = (revision: FormulaHistoryEntry): string => {
  const origin = originWords(revision)
  if (origin !== null) return origin
  const changed = revision.changes === null ? null : changeWords(revision.changes)
  return changed === null ? m.history_revisionSaved() : m.history_saved({ changes: changed })
}

/** where a publication is at work, and who was offered it */
export const releaseWords = ({ usedCount = 0, sharedCount = 0 }: FormulaVersionView): string =>
  [
    usedCount === 0 ? m.release_unused() : m.release_usedBy({ count: usedCount }),
    sharedCount === 0 ? m.sharing_private() : m.release_sharedWith({ count: sharedCount }),
  ].join(m.words_and())

export function Course({
  history,
  chosen,
  titled,
  draft,
  onPick,
}: {
  readonly history: ReturnType<typeof useHistory>
  /** null where none of them is open beside the list */
  readonly chosen: StatePlace | null
  /** left out where the page over it says what it is */
  readonly titled: boolean
  /** the draft as it is now: when it was last saved, and how it stands */
  readonly draft: { readonly at: string; readonly words: string }
  readonly onPick: (state: StatePlace) => void
}) {
  const locale = useLocale()
  const when = useShortWhen()
  const loadFailure = useLoadFailure()
  const { read, course } = history
  const time = (at: string) => (
    <time dateTime={at} {...stylex.props(styles.when)}>
      {when(at, locale)}
    </time>
  )
  const on = chosen === null ? null : stateKey(chosen)
  return (
    <>
      {titled && <ContentsHead title={m.history_title()} />}
      <ContentsList label={m.history_title()}>
        <ContentsLine
          id="draft"
          lead={
            <Lead first last={course.length === 0}>
              <span {...stylex.props(styles.node, styles.current)} />
            </Lead>
          }
          name={m.history_current()}
          under={draft.words}
          figure={time(draft.at)}
          chosen={on === 'draft'}
          strong
          tall
          onPick={() => onPick({ kind: 'draft' })}
        />
        {course.map((entry, index) => {
          const last = index === course.length - 1 && !read.hasNextPage
          if (entry.kind === 'release') {
            const { version } = entry
            const state: StatePlace = { kind: 'release', versionNo: version.versionNo }
            const key = stateKey(state)
            return (
              <ContentsLine
                key={key}
                id={key}
                lead={
                  <Lead first={false} last={last}>
                    <span {...stylex.props(styles.node, styles.published)}>
                      <CheckIcon size={11} strokeWidth={3.4} />
                    </span>
                  </Lead>
                }
                name={version.releaseName}
                under={releaseWords(version)}
                figure={time(version.publishedAt)}
                chosen={on === key}
                strong
                tall
                onPick={() => onPick(state)}
              />
            )
          }
          const { revision } = entry
          const state: StatePlace = { kind: 'revision', revisionNo: revision.revisionNo }
          const key = stateKey(state)
          return (
            <ContentsLine
              key={key}
              id={key}
              lead={
                <Lead first={false} last={last}>
                  <span
                    {...stylex.props(styles.node, styles.saved, on === key && styles.onPaper)}
                  />
                </Lead>
              }
              name={revisionWords(revision)}
              figure={time(revision.savedAt)}
              chosen={on === key}
              small
              onPick={() => onPick(state)}
            />
          )
        })}
        {read.isPending && (
          <div role="status" {...stylex.props(styles.waiting)}>
            {['72%', '58%', '66%'].map((width, index) => (
              <Skeleton key={index} height={11} width={width} radius={4} />
            ))}
          </div>
        )}
        {read.isError && course.length === 0 && (
          <LoadFailure
            size="section"
            failure={loadFailure.of(read.error)}
            onRetry={() => void read.refetch()}
            retrying={read.isFetching}
          />
        )}
        {read.hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="formula-history-more"
            disabled={read.isFetchingNextPage}
            onClick={() => void read.fetchNextPage()}
            className={stylex.props(styles.more).className}
          >
            {m.history_earlier()}
          </Button>
        )}
      </ContentsList>
    </>
  )
}
