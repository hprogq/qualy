import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import * as commonMessages from '@qualy/web-i18n/messages'
import { numberedPages, useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { useReaderZone, useWhen } from '@qualy/web-runtime/when'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Nothing } from '@qualy/ui/nothing'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ActLogContext } from '@qualy/ui-contract'
import type { AuditActView } from '../api.ts'
import { ActDrawer } from './ActDrawer.tsx'
import { auditApi } from './api.ts'
import { Ended, Targets } from './cells.tsx'
import { ChangeWords } from './ChangeWords.tsx'
import { actorWord, actWord } from './words.ts'
import * as m from '#messages'

// What was done to the things a page is about, latest first: a line to each
// act, which opens beside the page. Part of the trail, and shown to whoever
// may read that.

const styles = stylex.create({
  row: {
    display: 'grid',
    boxSizing: 'border-box',
    width: '100%',
    gridTemplateColumns: {
      default: '148px 112px minmax(0, 1fr)',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'baseline',
    columnGap: 16,
    rowGap: 2,
    paddingBlock: 12,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderInlineWidth: 0,
    borderBlockStartWidth: 0,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    fontFamily: 'inherit',
    fontSize: 14,
    lineHeight: '22px',
    textAlign: 'start',
    color: 'inherit',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  // inside a part of a page, whose margins it keeps
  inset: { paddingInline: 0 },
  when: {
    gridColumnStart: { default: 1, [breakpoints.phone]: 2 },
    gridRowStart: 1,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
  },
  who: {
    gridColumnStart: { default: 2, [breakpoints.phone]: 1 },
    gridRowStart: { default: 1, [breakpoints.phone]: 2 },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: { default: 'inherit', [breakpoints.phone]: tokens.mutedForeground },
  },
  said: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 1 },
    gridRowStart: 1,
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 2,
  },
  act: { flexShrink: 0, fontWeight: 600 },
  changes: { minWidth: 0, flexBasis: '100%', color: tokens.surfaceMutedForeground },
  more: { display: 'flex', justifyContent: 'center', paddingBlockStart: 14 },
  waits: { cursor: 'default', backgroundColor: 'transparent' },
  fades: {
    overflow: 'hidden',
    maskImage: 'linear-gradient(to bottom, #000 30%, transparent 96%)',
  },
})

/** the lines before any of them is here, nobody knows how many */
function LogWaiting({ inset }: { inset: boolean }) {
  return (
    <div aria-hidden {...stylex.props(styles.fades)}>
      {[132, 96, 176, 118, 150].map((width, at) => (
        <div
          key={width}
          {...stylex.props(styles.row, styles.waits, inset && styles.inset, waveAt(at))}
        >
          <span {...stylex.props(styles.when)}>
            <Words w={[104, 92][at % 2]!} />
          </span>
          <span {...stylex.props(styles.who)}>
            <Words w={[70, 42, 56][at % 3]!} />
          </span>
          <span {...stylex.props(styles.said)}>
            <Words w={width} />
          </span>
        </div>
      ))}
    </div>
  )
}

export function ActLog(of: ActLogContext) {
  const { inset = false, unnamed = false, none } = of
  const api = useApi(auditApi)
  const query = useApiQuery(auditApi)
  const run = useRunApi()
  const failures = useLoadFailure()
  const zone = useReaderZone()
  const { moment } = useWhen()
  const [open, setOpen] = useState('')
  const asked = {
    zone,
    ...('kinds' in of
      ? { kinds: of.kinds.join(',') }
      : 'by' in of
        ? { actorId: of.by }
        : { targetKind: of.kind, targetId: of.id }),
  }
  const read = useInfiniteQuery({
    queryKey: [...query.audit.listAuditActs.key({ query: asked }), 'pages'],
    ...numberedPages,
    queryFn: ({ pageParam }) =>
      run(api.audit.listAuditActs({ query: { ...asked, page: String(pageParam) } })),
  })
  const acts: readonly AuditActView[] = read.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <>
      <AsyncSection
        pending={read.isPending && !read.isError}
        error={read.isError && acts.length === 0 ? failures.of(read.error) : null}
        retrying={read.isFetching}
        headingLevel={3}
        loadingLabel={commonMessages.state_loading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<LogWaiting inset={inset} />}
      >
        {acts.length === 0 ? (
          <Nothing small icon={HistoryIcon} title={none ?? m.log_none()} />
        ) : (
          acts.map((act) => (
            <button
              key={act.id}
              type="button"
              data-testid="act-line"
              data-act={act.actionCode}
              onClick={() => setOpen(act.id)}
              {...stylex.props(styles.row, inset && styles.inset)}
            >
              <time dateTime={act.at} {...stylex.props(styles.when)}>
                {moment(Date.parse(act.at))}
              </time>
              <span {...stylex.props(styles.who)}>{actorWord(act.actor)}</span>
              <span {...stylex.props(styles.said)}>
                <span {...stylex.props(styles.act)}>{actWord(act)}</span>
                {act.outcome !== 'success' && <Ended of={act} />}
                {(!unnamed || act.many > 1) && <Targets act={act} sought="" />}
                {act.changes.length > 0 && (
                  <span {...stylex.props(styles.changes)}>
                    <ChangeWords changes={act.changes} />
                  </span>
                )}
              </span>
            </button>
          ))
        )}
        {read.hasNextPage && (
          <div {...stylex.props(styles.more)}>
            <Button
              variant="ghost"
              size="sm"
              disabled={read.isFetchingNextPage}
              onClick={() => void read.fetchNextPage()}
            >
              {m.log_more()}
            </Button>
          </div>
        )}
      </AsyncSection>
      <ActDrawer eventId={open} onOpen={setOpen} onClose={() => setOpen('')} />
    </>
  )
}
