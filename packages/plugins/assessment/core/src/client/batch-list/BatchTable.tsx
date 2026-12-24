import * as stylex from '@stylexjs/stylex'
import type { ReactNode } from 'react'
import { Skeleton } from '@qualy/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@qualy/ui/table'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { BatchLocalTime } from '../batch/BatchZone.tsx'
import { listStyles } from './styles.ts'
import type { ListTime } from './row-words.ts'

// The rounds as a table, and its outline while they are read.

const styles = stylex.create({
  sheetScroller: {
    overflowX: 'auto',
  },
  // Fixed, so the declared column widths are the widths. Left automatic,
  // a column is never narrower than its own longest unbreakable run, and
  // the name - a single nowrap line - simply refused to give any of its
  // 304px back: at 768 the four columns and the name came to eighteen
  // pixels more than the page had, and the whole table grew a scrollbar
  // for them. Fixed makes the name the column that gives way, which is
  // what it was always meant to be.
  table: {
    minWidth: 640,
    tableLayout: 'fixed',
  },
  tableBone: { display: 'flex', alignItems: 'center', height: '1lh' },
  head: {
    height: 'auto',
    paddingTop: 10,
    paddingBottom: 12,
    paddingInline: 12,
    fontSize: 12,
    fontWeight: 500,
    color: tokens.mutedForeground,
  },
  // a tablet keeps all four columns by giving each of them a little less
  colStatus: { width: { default: 110, [breakpoints.tablet]: 96 } },
  colStage: { width: { default: 164, [breakpoints.tablet]: 132 } },
  colTime: { width: { default: 190, [breakpoints.tablet]: 172 } },
  colOpen: { width: 64 },
  // the header is not a row anybody opens, so it does not light up as one
  headRow: {
    backgroundColor: {
      default: null,
      ':hover': 'transparent',
    },
  },
})

export function RowTime({ time }: { time: ListTime }) {
  return (
    <span data-testid="batch-when">
      {time.at === null ? (
        time.text
      ) : (
        <BatchLocalTime at={time.at} zone={time.zone}>
          {time.text}
        </BatchLocalTime>
      )}
    </span>
  )
}

export function BatchTable({ children }: { children: ReactNode }) {
  return (
    <div {...stylex.props(styles.sheetScroller)}>
      <Table xstyle={styles.table}>
        <TableHeader>
          <TableRow xstyle={styles.headRow}>
            <TableHead xstyle={[styles.head, listStyles.leading]}>
              {m.batch_columnBatch()}
            </TableHead>
            <TableHead xstyle={[styles.head, styles.colStatus]}>{m.batch_filterStatus()}</TableHead>
            <TableHead xstyle={[styles.head, styles.colStage]}>{m.batch_columnStage()}</TableHead>
            <TableHead xstyle={[styles.head, styles.colTime]}>{m.batch_columnTime()}</TableHead>
            <TableHead
              aria-label={m.batch_enter()}
              xstyle={[styles.head, styles.colOpen, listStyles.trailing]}
            />
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </div>
  )
}

export function BatchTableSkeleton() {
  return (
    <div {...stylex.props(listStyles.sheet)}>
      <BatchTable>
        {['62%', '46%', '55%', '40%'].map((width) => (
          <TableRow key={width} xstyle={listStyles.rowHeight}>
            <TableCell xstyle={[listStyles.cell, listStyles.leading]}>
              <span {...stylex.props(listStyles.name, styles.tableBone)}>
                <Skeleton height={14} width={width} radius="sm" />
              </span>
            </TableCell>
            <TableCell xstyle={listStyles.cell}>
              <Skeleton height={12} width={42} radius="sm" />
            </TableCell>
            <TableCell xstyle={listStyles.cell}>
              <Skeleton height={13} width={64} radius="sm" />
            </TableCell>
            <TableCell xstyle={listStyles.cell}>
              <Skeleton height={13} width={110} radius="sm" />
            </TableCell>
            <TableCell xstyle={[listStyles.cell, listStyles.trailing]}>
              <span {...stylex.props(listStyles.openGlyph)}>
                <Skeleton height={14} width={14} radius="sm" />
              </span>
            </TableCell>
          </TableRow>
        ))}
      </BatchTable>
    </div>
  )
}
