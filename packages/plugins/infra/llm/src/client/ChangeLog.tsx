'use client'
import { useState } from 'react'
import { keepPreviousData } from '@tanstack/react-query'
import * as stylex from '@stylexjs/stylex'
import { useList } from '@qualy/web-i18n'
import { useApiQuery, useLoadFailure } from '@qualy/web-runtime'
import { useQuery } from '@qualy/web-runtime/query'
import { AsyncSection } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { CursorPager } from '@qualy/ui/pager'
import { Card, CardEmpty, CardFoot, CardHead, TableSkeleton } from '@qualy/ui/screen'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@qualy/ui/dialog'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import type { ChangeRow } from '../api.ts'
import { llmApi } from './api.ts'
import { changesRead } from './change-page.ts'
import { FIELDS } from './InstitutionFields.tsx'
import { SnapshotText } from './Terms.tsx'
import { When } from './When.tsx'
import * as m from '#messages'

// Every change to the settings, newest first (§32.111 ⑥). A row says what
// was done and names at most two things it was done to; the rest, the values
// before and after, and the terms that were confirmed are a press away. A
// row with nothing more to say offers nothing to press.

const COLUMNS = '9.5rem 7rem minmax(0, 1fr) minmax(3rem, 6rem) 2.5rem'
const styles = stylex.create({
  table: { fontSize: 13 },
  head: {
    display: { default: 'grid', [breakpoints.phone]: 'none' },
    gridTemplateColumns: COLUMNS,
    alignItems: 'center',
    columnGap: 12,
    height: 32,
    paddingInline: 16,
    backgroundColor: tokens.surfaceInset,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 11,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  row: {
    display: 'grid',
    gridTemplateColumns: { default: COLUMNS, [breakpoints.phone]: 'auto auto minmax(0, 1fr) auto' },
    gridTemplateAreas: {
      default: '"time what body who more"',
      [breakpoints.phone]: '"what body body more" "time time who more"',
    },
    alignItems: 'center',
    alignContent: 'center',
    columnGap: 12,
    rowGap: 2,
    minHeight: 48,
    paddingInline: 16,
    paddingBlock: 8,
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  time: { gridArea: 'time', fontSize: 12, color: tokens.mutedForeground },
  what: { gridArea: 'what', fontWeight: 500 },
  body: { gridArea: 'body', minWidth: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' },
  who: { gridArea: 'who', fontSize: 12, color: tokens.mutedForeground },
  more: { gridArea: 'more', justifySelf: 'end', marginInlineEnd: -10 },
  meta: { display: 'flex', gap: 12, fontSize: 12, color: tokens.mutedForeground },
  detail: { width: '100%', borderCollapse: 'collapse', fontSize: 13, lineHeight: 1.6 },
  detailHead: {
    paddingBottom: 8,
    paddingInline: 0,
    textAlign: 'start',
    fontSize: 12,
    fontWeight: 400,
    color: tokens.mutedForeground,
  },
  detailCell: {
    paddingBlock: 10,
    paddingInlineStart: 0,
    paddingInlineEnd: 12,
    textAlign: 'start',
    verticalAlign: 'top',
    fontWeight: 400,
    overflowWrap: 'anywhere',
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
  },
  label: { width: '8rem' },
  quiet: { color: tokens.mutedForeground },
  spring: { flexGrow: 1 },
})

const KIND = {
  enable: m.change_enable,
  disable: m.change_disable,
  open: m.change_open,
  close: m.change_close,
  details: m.change_details,
  reconfirm: m.change_reconfirm,
} as const

const fieldName = (field: string) => FIELDS.find((x) => x.key === field)?.label() ?? field

/** what the row was done to, in as many words as a row has room for */
function useBrief() {
  const list = useList()
  return (row: ChangeRow) => {
    if (row.kind === 'details') return list(row.fields.map(fieldName))
    const names = list(row.capabilities.map((x) => x.name))
    if (row.version !== null) return m.change_agreement({ version: row.version })
    return row.count > row.capabilities.length ? m.change_more({ names, count: row.count }) : names
  }
}

export function ChangeLog() {
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const brief = useBrief()
  const [open, setOpen] = useState<ChangeRow | null>(null)
  // the pages walked through to get here, by where each one starts
  const [walked, walk] = useState<readonly string[]>([])
  const history = useQuery({
    ...query.llmFeatures.changes.queryOptions(changesRead(walked.at(-1))),
    placeholderData: keepPreviousData,
  })
  const rows = history.data?.items ?? []
  const next = history.data?.nextCursor ?? null
  return (
    <Card>
      <CardHead title={m.change_title()} />
      <AsyncSection
        pending={history.isPending}
        error={history.isError ? failures.of(history.error) : null}
        loadingLabel={m.ai_loading()}
        retryLabel={m.ai_retry()}
        onRetry={() => void history.refetch()}
        skeleton={<TableSkeleton rows={3} />}
      >
        {rows.length === 0 ? (
          <CardEmpty>{m.change_empty()}</CardEmpty>
        ) : (
          <div
            role="table"
            aria-label={m.change_title()}
            data-testid="ai-changes"
            {...stylex.props(styles.table)}
          >
            <div role="row" {...stylex.props(styles.head)}>
              <span role="columnheader">{m.change_time()}</span>
              <span role="columnheader">{m.change_what()}</span>
              <span role="columnheader">{m.change_body()}</span>
              <span role="columnheader">{m.change_who()}</span>
              <span role="columnheader" aria-label={m.change_detail()} />
            </div>
            {rows.map((row) => (
              <div role="row" key={row.id} data-kind={row.kind} {...stylex.props(styles.row)}>
                <span role="cell" {...stylex.props(styles.time)}>
                  <When at={row.occurredAt} />
                </span>
                <span role="cell" {...stylex.props(styles.what)}>
                  {KIND[row.kind]()}
                </span>
                <span role="cell" {...stylex.props(styles.body, brief(row) === '' && styles.quiet)}>
                  {brief(row) || '——'}
                </span>
                <span role="cell" {...stylex.props(styles.who)}>
                  {row.actor.displayName}
                </span>
                <span role="cell" {...stylex.props(styles.more)}>
                  {row.hasDetails && (
                    <Button variant="ghost" size="sm" onClick={() => setOpen(row)}>
                      {m.change_detail()}
                    </Button>
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
        {(walked.length > 0 || next !== null) && (
          <CardFoot>
            <CursorPager
              testId="ai-changes-pager"
              label={m.change_pager()}
              previousLabel={m.change_previous()}
              nextLabel={m.change_next()}
              page={walked.length + 1}
              hasNext={next !== null}
              disabled={history.isPlaceholderData}
              onPrevious={() => walk(walked.slice(0, -1))}
              onNext={() => next !== null && walk([...walked, next])}
            />
          </CardFoot>
        )}
      </AsyncSection>
      {open !== null && <ChangeDialog row={open} onClose={() => setOpen(null)} />}
    </Card>
  )
}

function ChangeDialog({ row, onClose }: { row: ChangeRow; onClose: () => void }) {
  const [snapshot, showSnapshot] = useState(false)
  const query = useApiQuery(llmApi)
  const failures = useLoadFailure()
  const list = useList()
  const detail = useQuery(query.llmFeatures.changeDetail.queryOptions({ params: { id: row.id } }))
  const data = detail.data
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent size={snapshot ? '50rem' : '34rem'} restfulFocus>
        <DialogHeader>
          <DialogTitle>{snapshot ? m.change_snapshot() : KIND[row.kind]()}</DialogTitle>
          <div {...stylex.props(styles.meta)}>
            <When at={row.occurredAt} />
            <span>{row.actor.displayName}</span>
          </div>
        </DialogHeader>
        <DialogBody data-testid="ai-change">
          {snapshot ? (
            <SnapshotText id={row.id} />
          ) : (
            <AsyncSection
              pending={detail.isPending}
              error={detail.isError ? failures.of(detail.error) : null}
              loadingLabel={m.ai_loading()}
              retryLabel={m.ai_retry()}
              onRetry={() => void detail.refetch()}
            >
              {data && data.changes.length > 0 && (
                <Facts
                  head={[m.change_field(), m.change_before(), m.change_after()]}
                  rows={data.changes.map((x) => [
                    fieldName(x.field),
                    x.before ?? '',
                    x.after ?? '',
                  ])}
                />
              )}
              {data?.details && (
                <Facts
                  rows={[
                    ...(data.version === null
                      ? []
                      : [[m.condition_agreement(), data.version] as const]),
                    ...FIELDS.map((x) => [x.label(), data.details![x.key]] as const),
                  ]}
                />
              )}
              {data && data.changes.length === 0 && data.capabilities.length > 0 && (
                <Facts
                  head={[m.change_capability(), m.change_reads()]}
                  rows={data.capabilities.map((x) => [x.name, list(x.data)])}
                />
              )}
            </AsyncSection>
          )}
        </DialogBody>
        <DialogFooter>
          {row.hasSnapshot && (
            <Button variant="link" onClick={() => showSnapshot(!snapshot)}>
              {snapshot ? m.change_back() : m.change_snapshot()}
            </Button>
          )}
          <span {...stylex.props(styles.spring)} />
          <Button variant="outline" onClick={onClose}>
            {m.ai_close()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** names down the side, what each one was beside it */
function Facts({ head, rows }: { head?: readonly string[]; rows: readonly (readonly string[])[] }) {
  return (
    <table {...stylex.props(styles.detail)}>
      {head && (
        <thead>
          <tr>
            {head.map((x) => (
              <th key={x} scope="col" {...stylex.props(styles.detailHead)}>
                {x}
              </th>
            ))}
          </tr>
        </thead>
      )}
      <tbody>
        {rows.map(([name, ...values]) => (
          <tr key={name}>
            <th
              scope="row"
              {...stylex.props(styles.detailCell, styles.label, !head && styles.quiet)}
            >
              {name}
            </th>
            {values.map((value, i) => (
              <td
                key={i}
                {...stylex.props(styles.detailCell, values.length > 1 && i === 0 && styles.quiet)}
              >
                {value}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
