import * as stylex from '@stylexjs/stylex'
import { Checkbox } from '@qualy/ui/checkbox'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { sizeWords } from '../../kit/files.ts'
import { FileRow, FileRows, MoreFiles } from '../../kit/FileRows.tsx'
import type { BroughtFile, Files } from './use-files.ts'
import * as m from '#messages'

const styles = stylex.create({
  name: {
    minWidth: 0,
    flexGrow: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  quiet: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  wrong: {
    margin: 0,
    paddingBlockEnd: 10,
    paddingInline: '40px 14px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.danger,
  },
  told: {
    margin: 0,
    paddingBlockEnd: 10,
    paddingInline: '40px 14px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
  },
  tables: { paddingBlockEnd: 7, paddingInline: '40px 14px' },
  table: {
    display: 'flex',
    minHeight: 34,
    alignItems: 'center',
    gap: 11,
    fontSize: 14,
    cursor: 'pointer',
  },
})

/** what holds a list and can be opened; anything else says so once it was tried */
export const KINDS_TAKEN = '.xlsx,.xls,.csv,.tsv,.txt,.md,.docx,.pdf'

const pagesWords = ([from, to]: readonly [number, number]): string =>
  from === to ? m.import_page({ page: from }) : m.import_pages({ from, to })

function OneFile({ file, files }: { readonly file: BroughtFile; readonly files: Files }) {
  const { id, name, size, done, failure, opened, chosen } = file
  const waits = opened === null && failure === null
  return (
    <FileRow
      name={name}
      says={
        <>
          <span role={waits ? 'status' : undefined} {...stylex.props(styles.quiet)}>
            {!waits
              ? sizeWords(size)
              : done === null
                ? m.reads_reading()
                : m.import_sent({ share: Math.round(done * 100) })}
          </span>
          {waits && <Spinner />}
        </>
      }
      onDrop={() => files.drop(id)}
    >
      {failure !== null && (
        <p role="alert" {...stylex.props(styles.wrong)}>
          {failure}
        </p>
      )}
      {opened !== null && (opened.scanned || opened.unread > 0) && (
        <p {...stylex.props(styles.told)}>
          {opened.scanned ? m.bring_scanned() : m.bring_unread({ count: opened.unread })}
        </p>
      )}
      {opened !== null && opened.tables.length > 1 && (
        <div {...stylex.props(styles.tables)}>
          {opened.tables.map((table, at) => (
            <label key={at} {...stylex.props(styles.table)}>
              <Checkbox
                checked={chosen.has(at)}
                onCheckedChange={(on) => files.choose(id, at, on)}
              />
              <span title={table.name} {...stylex.props(styles.name)}>
                {table.name || m.bring_tableAt({ number: at + 1 })}
              </span>
              {table.pages !== null && (
                <span {...stylex.props(styles.quiet)}>{pagesWords(table.pages)}</span>
              )}
              <span {...stylex.props(styles.quiet)}>{m.rows_many({ count: table.rows })}</span>
            </label>
          ))}
        </div>
      )}
    </FileRow>
  )
}

/** the files somebody chose, each with the tables that are in it */
export function FileList({
  files,
  several,
}: {
  readonly files: Files
  /** more of them may come */
  readonly several: boolean
}) {
  return (
    <FileRows>
      {files.files.map((file) => (
        <OneFile key={file.id} file={file} files={files} />
      ))}
      {several && <MoreFiles accept={KINDS_TAKEN} onFiles={files.add} />}
    </FileRows>
  )
}
