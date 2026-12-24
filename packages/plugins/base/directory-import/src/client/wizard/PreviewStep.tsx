import * as stylex from '@stylexjs/stylex'
import { DownloadIcon } from 'lucide-react'
import { useState } from 'react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { Button } from '@qualy/ui/button'
import { Pager } from '@qualy/ui/pager'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { csvOf } from '../take-away.ts'
import { issueText } from '../words.ts'
import { chainText, type Preview } from './model.ts'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

const styles = stylex.create({
  cardFills: { minHeight: 0, flexGrow: 1 },
  cardHead: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 42,
    paddingInline: 14,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
    fontSize: 13,
  },
  cardFoot: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingInline: 14,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: tokens.divider,
    fontSize: 12,
    color: tokens.mutedForeground,
  },
  scroller: { minHeight: 0, flexGrow: 1, overflowY: 'auto' },
  // ---- step 4: the check -----------------------------------------------
  tally: {
    display: 'grid',
    flexShrink: 0,
    gap: 10,
    gridTemplateColumns: {
      default: 'minmax(0, 1.3fr) minmax(0, 1fr) minmax(0, 1fr)',
      [breakpoints.phone]: 'repeat(2, minmax(0, 1fr))',
    },
  },
  tallyCell: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 3,
    paddingInline: 14,
    paddingBlock: 12,
    borderRadius: 12,
    backgroundColor: tokens.surface,
    boxShadow: `0 0 0 1px ${tokens.border}`,
  },
  tallyLabel: { fontSize: 11.5, color: tokens.mutedForeground },
  tallyValue: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    fontWeight: 500,
    fontVariantNumeric: 'tabular-nums',
  },
  found: {
    display: 'grid',
    minHeight: 0,
    flexGrow: 1,
    gap: 14,
    gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)',
  },
  bad: { color: tokens.danger },
  badDot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: tokens.danger,
  },
  okDot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    borderRadius: '9999px',
    backgroundColor: tokens.success,
  },
  issue: {
    display: 'grid',
    gridTemplateColumns: { default: '5rem minmax(0, 1fr)', [breakpoints.phone]: 'minmax(0, 1fr)' },
    columnGap: 12,
    rowGap: 3,
    alignItems: 'baseline',
    paddingInline: 14,
    paddingBlock: { default: 10, [breakpoints.phone]: 10 },
    borderBottomWidth: { default: 1, ':last-child': 0 },
    borderBottomStyle: 'solid',
    borderBottomColor: tokens.divider,
  },
  issueWhere: { fontSize: 12.5, fontVariantNumeric: 'tabular-nums', color: tokens.mutedForeground },
  issueWhat: { fontSize: 13, lineHeight: 1.5 },
  nodePath: {
    display: 'flex',
    alignItems: 'center',
    minHeight: 32,
    paddingInline: 14,
    fontSize: 12.5,
    lineHeight: 1.5,
    wordBreak: 'break-word',
  },
  clean: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    paddingInline: 14,
    paddingBlock: 14,
    fontSize: 13,
  },
})

/** problems of a checked file to a page */
const ISSUES_PER_PAGE = 10

/** what the import would do, and everything that keeps it from being made */
export function PreviewStep({
  errand: { uploaded },
  preview,
  phone,
}: {
  errand: ImportErrand
  preview: Preview
  phone: boolean
}) {
  const businessNo = useTerm(authTerms.businessNumber)
  const [issuePage, setIssuePage] = useState(1)
  const errors = preview.users.errors
  return (
    <div
      {...stylex.props(wizardStyles.fills, wizardStyles.stack)}
      data-testid="import-preview"
      data-errors={preview.users.errors}
    >
      <div {...stylex.props(styles.tally)}>
        {!phone && (
          <div {...stylex.props(styles.tallyCell)}>
            <span {...stylex.props(styles.tallyLabel)}>{m.preview_chain()}</span>
            <span {...stylex.props(styles.tallyValue)} title={chainText(preview)}>
              {chainText(preview)}
            </span>
          </div>
        )}
        <div {...stylex.props(styles.tallyCell)}>
          <span {...stylex.props(styles.tallyLabel)}>{m.preview_usersLabel()}</span>
          <span {...stylex.props(styles.tallyValue)}>
            {m.preview_users({
              create: preview.users.create,
              existing: preview.users.existing,
            })}
          </span>
        </div>
        <div {...stylex.props(styles.tallyCell)}>
          <span {...stylex.props(styles.tallyLabel)}>{m.preview_nodesLabel()}</span>
          <span {...stylex.props(styles.tallyValue)}>
            {m.preview_nodes({
              reused: preview.nodes.reused,
              created: preview.nodes.created,
            })}
          </span>
        </div>
      </div>

      <div {...stylex.props(phone ? wizardStyles.fills : styles.found)}>
        <div {...stylex.props(wizardStyles.card, styles.cardFills)} data-testid="import-issues">
          {errors === 0 ? (
            <div {...stylex.props(styles.clean)}>
              <span aria-hidden {...stylex.props(styles.okDot)} />
              {m.preview_clean()}
            </div>
          ) : (
            <>
              <div {...stylex.props(styles.cardHead)}>
                <span aria-hidden {...stylex.props(styles.badDot)} />
                <span {...stylex.props(wizardStyles.cardTitle, styles.bad)}>
                  {m.preview_errors({ count: errors })}
                </span>
              </div>
              <div {...stylex.props(styles.scroller)}>
                {preview.issues
                  .slice((issuePage - 1) * ISSUES_PER_PAGE, issuePage * ISSUES_PER_PAGE)
                  .map((issue, index) => (
                    <div key={index} {...stylex.props(styles.issue)} data-testid="import-issue">
                      <span {...stylex.props(styles.issueWhere)}>
                        {issue.rowNo === null ? m.issue_file() : m.issue_row({ row: issue.rowNo })}
                      </span>
                      <span {...stylex.props(styles.issueWhat)}>
                        {issueText(issue, businessNo)}
                      </span>
                    </div>
                  ))}
              </div>
              {/* A file is fixed where it was written, which is not
                        here - so the way out of this step is taking the list
                        of what to fix with you. */}
              <div {...stylex.props(styles.cardFoot)}>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    takeAway(
                      uploaded?.filename ?? '',
                      preview.issues.map((issue) => [
                        issue.rowNo === null ? m.issue_file() : m.issue_row({ row: issue.rowNo }),
                        issueText(issue, businessNo),
                      ]),
                      [m.record_columnRow(), m.preview_issuesColumn()],
                    )
                  }
                >
                  <DownloadIcon aria-hidden />
                  {m.preview_issuesTakeAway()}
                </Button>
                <span {...stylex.props(wizardStyles.spring)} />
                {!phone && preview.issues.length > ISSUES_PER_PAGE && (
                  <Pager
                    testId="import-issues-pager"
                    label={m.pager()}
                    page={issuePage}
                    pageSize={ISSUES_PER_PAGE}
                    total={preview.issues.length}
                    onPage={setIssuePage}
                  />
                )}
              </div>
            </>
          )}
        </div>

        {!phone && (
          <div {...stylex.props(wizardStyles.card, styles.cardFills)}>
            <div {...stylex.props(styles.cardHead)}>
              <span {...stylex.props(wizardStyles.cardTitle)}>{m.preview_createdNodes()}</span>
              <span {...stylex.props(wizardStyles.spring)} />
              <span {...stylex.props(styles.tallyLabel)}>
                {m.countOf({ count: preview.nodes.created })}
              </span>
            </div>
            <div {...stylex.props(styles.scroller)}>
              {preview.createdNodes.length === 0 ? (
                <span {...stylex.props(styles.nodePath, wizardStyles.quiet)}>
                  {m.preview_noNewNodes()}
                </span>
              ) : (
                preview.createdNodes.map((path) => (
                  <span key={path} {...stylex.props(styles.nodePath)}>
                    {path}
                  </span>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * The list of what to fix, as a file.
 *
 * A spreadsheet is corrected where it was written, and that is not in this
 * panel - so what the check found has to be able to leave with the reader.
 * The byte order mark is not decoration: without it a spreadsheet reads a
 * UTF-8 csv as the machine's own code page and every name comes out wrong.
 */
function takeAway(filename: string, rows: readonly (readonly string[])[], head: readonly string[]) {
  const body = csvOf([head, ...rows])
  const blob = new Blob([`﻿${body}`], { type: 'text/csv;charset=utf-8' })
  const href = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = href
  link.download = `${filename.replace(/\.[^.]+$/, '') || 'import'}.csv`
  link.click()
  URL.revokeObjectURL(href)
}
