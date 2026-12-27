import * as stylex from '@stylexjs/stylex'
import { authTerms } from '@qualy/auth-contract/terms'
import { useTerm } from '@qualy/plugin-settings/client/terms'
import { AsyncSection } from '@qualy/ui/admin'
import { ResourceState } from '@qualy/ui/resource-state'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as commonMessages from '@qualy/web-i18n/messages'
import { useLoadFailure } from '@qualy/web-runtime'
import { workbookRefusal } from '../words.ts'
import { lettersTo, NAME, NUMBER } from './model.ts'
import type { Errand } from './use-import.ts'
import * as m from '#messages'

// The file as it is: its heading and its first rows, with what each column is
// taken for over it, and the cells something is wrong with marked.

const styles = stylex.create({
  room: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  book: { width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 },
  letter: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    height: 28,
    paddingInline: 10,
    fontSize: 12,
    fontWeight: 400,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    backgroundColor: tokens.surfaceInset,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  letterOn: { fontWeight: 600, color: tokens.foreground, backgroundColor: tokens.surfaceMuted },
  row: { width: 44, textAlign: 'center' },
  cell: {
    height: 33,
    maxWidth: 260,
    paddingInline: 10,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
    borderInlineEndWidth: 1,
    borderInlineEndStyle: 'solid',
    borderInlineEndColor: tokens.divider,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  cellOn: { color: tokens.foreground },
  heading: { fontWeight: 600, backgroundColor: tokens.surfaceInset },
  bad: {
    color: tokens.warningForeground,
    backgroundColor: `color-mix(in oklab, ${tokens.warning} 16%, ${tokens.surface})`,
  },
  more: { margin: 0, padding: 14, fontSize: 13, color: tokens.mutedForeground },
})

export function FileHalf({ errand }: { errand: Errand }) {
  const failures = useLoadFailure()
  const number = useTerm(authTerms.businessNumber)
  const { workbook, table, levels, columnOf, check } = errand
  const refused = workbook.isError ? workbookRefusal(workbook.error, number) : null
  if (refused !== null) {
    return (
      <ResourceState
        kind="unavailable"
        size="section"
        title={refused.title}
        {...(refused.says === null ? {} : { description: refused.says })}
        data-testid="import-unreadable"
      />
    )
  }
  if (table === undefined) {
    return (
      <AsyncSection
        pending={workbook.isPending}
        error={workbook.isError ? failures.of(workbook.error) : null}
        retrying={workbook.isFetching}
        loadingLabel={m.upload_uploading()}
        retryLabel={commonMessages.action_retry()}
        onRetry={() => void workbook.refetch()}
      >
        {null}
      </AsyncSection>
    )
  }
  const taken = new Map<string, string>()
  const take = (key: string, name: string) => {
    const column = columnOf(key)
    if (column !== '') taken.set(column, name)
  }
  take(NAME, m.record_columnName())
  take(NUMBER, number)
  for (const { id, name } of levels) take(id, name)
  const last = table.headers.at(-1)?.column ?? 'A'
  const letters = lettersTo(last)
  const heading = new Map(table.headers.map(({ column, text }) => [column, text]))
  /** the cells something is wrong with, by the row and the column */
  const bad = new Set(
    (check.data?.issues ?? []).flatMap(({ rowNo, field, severity }) => {
      if (rowNo === null || field === null || severity !== 'error') return []
      const column =
        field === 'businessNo' ? columnOf(NUMBER) : field === 'displayName' ? columnOf(NAME) : field
      return [`${column}${String(rowNo)}`]
    }),
  )
  return (
    <div {...stylex.props(styles.room)} data-testid="import-file">
      <table aria-label={m.win_contents()} {...stylex.props(styles.book)}>
        <thead>
          <tr>
            <th aria-hidden {...stylex.props(styles.letter, styles.row)} />
            {letters.map((letter) => (
              <th
                key={letter}
                scope="col"
                data-taken={taken.get(letter)}
                {...stylex.props(styles.letter, taken.has(letter) && styles.letterOn)}
              >
                {taken.get(letter) ?? letter}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td {...stylex.props(styles.letter, styles.row)}>{table.headerRow}</td>
            {letters.map((letter) => (
              <td
                key={letter}
                {...stylex.props(styles.cell, styles.heading, taken.has(letter) && styles.cellOn)}
              >
                {heading.get(letter)}
              </td>
            ))}
          </tr>
          {table.sample.map(({ rowNo, cells }) => (
            <tr key={rowNo}>
              <td {...stylex.props(styles.letter, styles.row)}>{rowNo}</td>
              {letters.map((letter) => (
                <td
                  key={letter}
                  title={cells[letter]}
                  {...stylex.props(
                    styles.cell,
                    taken.has(letter) && styles.cellOn,
                    bad.has(`${letter}${String(rowNo)}`) && styles.bad,
                  )}
                >
                  {cells[letter]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rowCount > table.sample.length && (
        <p {...stylex.props(styles.more)}>
          {m.win_moreRows({ count: table.rowCount - table.sample.length })}
        </p>
      )}
    </div>
  )
}
