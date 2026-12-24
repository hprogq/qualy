import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon } from 'lucide-react'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection, Feedback, Field } from '@qualy/ui/admin'
import { Badge } from '@qualy/ui/badge'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import type { ResourceFailure } from '@qualy/ui/resource-state'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { getApiErrorCode } from '@qualy/web-i18n'
import { useLoadFailure } from '@qualy/web-runtime'
import * as m from '#messages'
import { type IssueLike, issueText } from '../words.ts'
import { sizeText, type Uploaded } from './model.ts'
import { wizardStyles } from './styles.ts'
import type { ImportErrand } from './use-import.ts'

const styles = stylex.create({
  // ---- step 2: the sheet -----------------------------------------------
  fileBar: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 12,
    paddingInline: 12,
    paddingBlock: 10,
    borderRadius: 12,
    backgroundColor: tokens.surfaceInset,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  fileMark: {
    display: 'inline-flex',
    width: 30,
    height: 30,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    backgroundColor: tokens.surface,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
    color: tokens.mutedForeground,
  },
  fileWords: { display: 'flex', minWidth: 0, flexDirection: 'column', gap: 2 },
  fileName: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: 13.5,
    fontWeight: 500,
  },
  fileFacts: { fontSize: 12, fontVariantNumeric: 'tabular-nums', color: tokens.mutedForeground },
  pair: {
    display: 'grid',
    flexShrink: 0,
    gap: 14,
    gridTemplateColumns: {
      default: 'repeat(2, minmax(0, 1fr))',
      [breakpoints.phone]: 'minmax(0, 1fr)',
    },
  },
})

/** the problems an invalid-import refusal lists, read without trusting its shape */
const issuesOf = (error: unknown): readonly IssueLike[] =>
  typeof error === 'object' && error !== null && 'issues' in error && Array.isArray(error.issues)
    ? error.issues.filter(isIssue)
    : []
const isIssue = (one: unknown): one is IssueLike =>
  typeof one === 'object' && one !== null && 'reason' in one && typeof one.reason === 'string'

/** which sheet of the file, and where its columns are named */
export function SheetStep({ errand, uploaded }: { errand: ImportErrand; uploaded: Uploaded }) {
  const failures = useLoadFailure()
  const businessNo = useTerm(authTerms.businessNumber)
  const { inspect, table, headers, headerRow, setHeaderRow, setSheet, restart } = errand
  // Why the sheet step could not read the file. Most of its refusals are
  // the file's own - not a workbook, a header row past its end, a file
  // gone from storage - and asking again changes nothing there, while
  // choosing another file or another row might.
  const inspectCode = inspect.isError ? getApiErrorCode(inspect.error) : undefined
  const fileAtFault =
    inspectCode === 'USER_IMPORT_INVALID' || inspectCode === 'USER_IMPORT_SOURCE_UNAVAILABLE'
  const inspectFailure = (error: unknown): ResourceFailure => {
    const code = getApiErrorCode(error)
    if (code === 'USER_IMPORT_INVALID') {
      const first = issuesOf(error)[0]
      return {
        kind: 'failed',
        title: m.sheet_unreadableTitle(),
        description: first === undefined ? m.error_invalid() : issueText(first, businessNo),
        retryable: false,
      }
    }
    if (code === 'USER_IMPORT_SOURCE_UNAVAILABLE') {
      return {
        kind: 'missing',
        title: m.sheet_sourceGoneTitle(),
        description: m.error_sourceUnavailable(),
        retryable: false,
      }
    }
    if (code === 'USER_IMPORT_BUSY') {
      return {
        ...failures.of(error),
        kind: 'unavailable',
        description: m.error_busy(),
        retryable: true,
      }
    }
    return failures.of(error)
  }

  return (
    <div {...stylex.props(wizardStyles.fills, wizardStyles.stack)}>
      <div {...stylex.props(styles.fileBar)}>
        <span aria-hidden {...stylex.props(styles.fileMark)}>
          <FileSpreadsheetIcon size={15} />
        </span>
        <span {...stylex.props(styles.fileWords)}>
          <span {...stylex.props(styles.fileName)}>{uploaded.filename}</span>
          <span {...stylex.props(styles.fileFacts)}>
            {[
              sizeText(uploaded.size),
              m.sheet_count({ count: inspect.data?.sheets.length ?? 0 }),
            ].join('　')}
          </span>
        </span>
        <span {...stylex.props(wizardStyles.spring)} />
        <Button variant="ghost" size="sm" onClick={restart}>
          {m.upload_replace()}
        </Button>
      </div>
      <div {...stylex.props(styles.pair)}>
        <Field label={m.sheet_label()}>
          {(id) => (
            <Select value={errand.sheet} onValueChange={setSheet}>
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(inspect.data?.sheets ?? []).map((one) => (
                  <SelectItem key={one.name} value={one.name}>
                    {one.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={m.sheet_headerRow()} hint={m.sheet_headerRowHint()}>
          {(id) => (
            <Input
              id={id}
              inputMode="numeric"
              value={headerRow}
              onChange={(event) => setHeaderRow(event.target.value)}
            />
          )}
        </Field>
      </div>
      <AsyncSection
        pending={inspect.isPending}
        error={inspect.isError ? inspectFailure(inspect.error) : null}
        errorAction={
          fileAtFault ? (
            <Button variant="outline" size="sm" onClick={restart}>
              {m.upload_replace()}
            </Button>
          ) : undefined
        }
        loadingLabel={m.mapping_checking()}
        retryLabel={m.records_retry()}
        onRetry={() => void inspect.refetch()}
        xstyle={wizardStyles.fills}
      >
        {table !== undefined && (
          <div {...stylex.props(wizardStyles.fills, wizardStyles.stack)}>
            <div {...stylex.props(wizardStyles.sectionHead)}>
              <span {...stylex.props(wizardStyles.sectionTitle)}>{m.sheet_sample()}</span>
              <Badge variant="secondary">
                {m.sheet_shape({
                  rows: table.rowCount,
                  columns: headers.length,
                })}
              </Badge>
            </div>
            {headers.length === 0 ? (
              <Feedback message={m.sheet_noHeaders()} />
            ) : (
              <div {...stylex.props(wizardStyles.sample, wizardStyles.fills)}>
                <table {...stylex.props(wizardStyles.table)}>
                  <thead>
                    <tr>
                      {headers.map((header) => (
                        <th key={header.column} {...stylex.props(wizardStyles.th)}>
                          {header.text}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.sample.map((sampleRow) => (
                      <tr key={sampleRow.rowNo}>
                        {headers.map((header) => (
                          <td key={header.column} {...stylex.props(wizardStyles.td)}>
                            {sampleRow.cells[header.column] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </AsyncSection>
    </div>
  )
}
