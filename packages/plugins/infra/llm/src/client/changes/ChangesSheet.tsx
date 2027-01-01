import * as stylex from '@stylexjs/stylex'
import { HistoryIcon } from 'lucide-react'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { FolioBody } from '@qualy/ui/folio'
import { linkStyles } from '@qualy/ui/link-styles'
import { Nothing } from '@qualy/ui/nothing'
import { waveAt, Words } from '@qualy/ui/outline'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useArrival } from '@qualy/ui/use-arrival'
import { cursorPages, useApi, useApiQuery, useLoadFailure, useRunApi } from '@qualy/web-runtime'
import { useInfiniteQuery } from '@qualy/web-runtime/query'
import { useWhen } from '@qualy/web-runtime/when'
import type { ChangeRow } from '../../api.ts'
import { llmApi } from '../api.ts'
import { changesRead } from '../reads.ts'
import * as m from '#messages'

// Every change to the settings, the latest first (§32.111 ⑥): what was done
// and to what, with what stood there before beside what stands there now. The
// terms that were confirmed with one are a press away, as they were shown.

const styles = stylex.create({
  row: {
    display: 'grid',
    gridTemplateColumns: {
      default: '148px 112px minmax(0, 1fr) auto',
      [breakpoints.phone]: 'minmax(0, 1fr) auto',
    },
    alignItems: 'baseline',
    columnGap: 16,
    rowGap: 3,
    paddingBlock: 13,
    paddingInline: { default: 28, [breakpoints.phone]: layout.pageGutter },
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: { default: 14, [breakpoints.phone]: 15 },
    lineHeight: '22px',
  },
  at: {
    gridColumnStart: { default: 1, [breakpoints.phone]: 2 },
    gridRowStart: 1,
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
    color: tokens.surfaceMutedForeground,
  },
  who: {
    gridColumnStart: { default: 2, [breakpoints.phone]: 1 },
    gridRowStart: { default: 1, [breakpoints.phone]: 3 },
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    color: { default: tokens.surfaceMutedForeground, [breakpoints.phone]: tokens.mutedForeground },
  },
  what: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 1 },
    gridRowStart: 1,
    display: 'flex',
    minWidth: 0,
    flexWrap: 'wrap',
    columnGap: 12,
    rowGap: 2,
  },
  did: { fontWeight: 600 },
  to: { color: tokens.surfaceMutedForeground },
  // what stood there, and what stands there now
  diff: {
    gridColumnStart: { default: 3, [breakpoints.phone]: 1 },
    gridColumnEnd: { default: 'auto', [breakpoints.phone]: -1 },
    gridRowStart: 2,
    display: 'grid',
    gridTemplateColumns: 'auto minmax(0, 1fr)',
    columnGap: 14,
    rowGap: 3,
    margin: 0,
    fontSize: 13,
    lineHeight: '20px',
  },
  field: { display: 'contents' },
  name: { color: tokens.mutedForeground },
  value: { minWidth: 0, margin: 0, overflowWrap: 'anywhere', color: tokens.surfaceMutedForeground },
  was: {
    marginInlineEnd: 8,
    color: tokens.mutedForeground,
    textDecorationLine: 'line-through',
    textDecorationColor: `color-mix(in oklab, ${tokens.foreground} 38%, transparent)`,
  },
  terms: {
    gridColumnStart: { default: 4, [breakpoints.phone]: 2 },
    gridRowStart: { default: 1, [breakpoints.phone]: 3 },
    fontSize: { default: 14, [breakpoints.phone]: 13 },
    justifySelf: 'end',
  },
  more: { display: 'flex', justifyContent: 'center', paddingBlock: 14 },
  fades: {
    overflow: 'hidden',
    maskImage: 'linear-gradient(to bottom, #000 30%, transparent 96%)',
  },
})

const DID = {
  enable: m.change_enable,
  disable: m.change_disable,
  open: m.change_open,
  close: m.change_close,
  details: m.change_details,
  reconfirm: m.change_reconfirm,
  everyone: m.change_everyone,
  roles: m.change_roles,
} as const
const FIELD = {
  legalName: m.field_legalName,
  department: m.field_department,
  contact: m.field_contactShort,
} as const

function Waiting() {
  return (
    <div aria-hidden {...stylex.props(styles.fades)}>
      {[96, 148, 120, 84, 132, 104].map((width, at) => (
        <div key={width} {...stylex.props(styles.row, waveAt(at))}>
          <span {...stylex.props(styles.at)}>
            <Words w={[104, 92][at % 2]!} />
          </span>
          <span {...stylex.props(styles.who)}>
            <Words w={[70, 42, 56][at % 3]!} />
          </span>
          <span {...stylex.props(styles.what)}>
            <Words w={width} />
          </span>
        </div>
      ))}
    </div>
  )
}

function Row({ row, onTerms }: { row: ChangeRow; onTerms: () => void }) {
  const when = useWhen()
  const arrival = useArrival()
  const { kind, changes, capabilities, version } = row
  return (
    <div data-testid="ai-change" data-kind={kind} {...stylex.props(styles.row, arrival)}>
      <time dateTime={row.occurredAt} {...stylex.props(styles.at)}>
        {when.moment(Date.parse(row.occurredAt))}
      </time>
      <span {...stylex.props(styles.who)}>{row.actor.displayName}</span>
      <span {...stylex.props(styles.what)}>
        <span {...stylex.props(styles.did)}>{DID[kind]()}</span>
        {(kind === 'open' || kind === 'close' || kind === 'reconfirm') &&
          capabilities.map(({ code, name }) => (
            <span key={code} {...stylex.props(styles.to)}>
              {name}
            </span>
          ))}
        {version !== null && (
          <span {...stylex.props(styles.to)}>{m.agreement_version({ version })}</span>
        )}
      </span>
      {changes.length > 0 && (
        <dl {...stylex.props(styles.diff)}>
          {changes.map(({ field, before, after }) => (
            <div key={field} {...stylex.props(styles.field)}>
              <dt {...stylex.props(styles.name)}>{FIELD[field]()}</dt>
              <dd {...stylex.props(styles.value)}>
                {before !== null && <del {...stylex.props(styles.was)}>{before}</del>}
                {after}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {row.hasTerms && (
        <button type="button" onClick={onTerms} {...stylex.props(linkStyles.link, styles.terms)}>
          {m.terms_view()}
        </button>
      )}
    </div>
  )
}

export function ChangesSheet({ onTerms }: { onTerms: (row: ChangeRow) => void }) {
  const api = useApi(llmApi)
  const run = useRunApi()
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const read = useInfiniteQuery({
    queryKey: [...query.llmFeatures.changes.key(changesRead()), 'pages'],
    queryFn: ({ pageParam }) => run(api.llmFeatures.changes(changesRead(pageParam))),
    ...cursorPages,
  })
  const rows = read.data?.pages.flatMap(({ items }) => items) ?? []
  return (
    <FolioBody data-testid="ai-changes">
      <AsyncSection
        pending={read.isPending}
        error={read.isError && rows.length === 0 ? failures.of(read.error) : null}
        retrying={read.isFetching}
        loadingLabel={m.ai_loading()}
        retryLabel={m.ai_retry()}
        onRetry={() => void read.refetch()}
        skeleton={<Waiting />}
      >
        {rows.length === 0 ? (
          <Nothing fills icon={HistoryIcon} title={m.change_empty()} />
        ) : (
          rows.map((row) => <Row key={row.id} row={row} onTerms={() => onTerms(row)} />)
        )}
        {read.hasNextPage && (
          <div {...stylex.props(styles.more)}>
            <Button
              variant="ghost"
              size="sm"
              disabled={read.isFetchingNextPage}
              onClick={() => void read.fetchNextPage()}
            >
              {m.changes_more()}
            </Button>
          </div>
        )}
      </AsyncSection>
    </FolioBody>
  )
}
