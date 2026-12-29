import { useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FileSpreadsheetIcon, FileTextIcon, PlusIcon, XIcon } from 'lucide-react'
import { Checkbox } from '@qualy/ui/checkbox'
import { IconKey } from '@qualy/ui/icon-key'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import type { BroughtFile, Files } from './use-files.ts'
import * as m from '#messages'

const styles = stylex.create({
  list: {
    overflow: 'hidden',
    borderRadius: 12,
    boxShadow: `inset 0 0 0 1px ${tokens.border}`,
  },
  file: {
    borderBlockEndWidth: { default: 1, ':last-child': 0 },
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
  },
  line: {
    display: 'flex',
    minHeight: 44,
    alignItems: 'center',
    gap: 10,
    paddingInline: '14px 8px',
    fontSize: 14,
  },
  glyph: { width: 16, height: 16, flexShrink: 0, color: tokens.surfaceMutedForeground },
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
  cross: { width: 15, height: 15 },
  wrong: {
    margin: 0,
    paddingBlockEnd: 10,
    paddingInline: '40px 14px',
    fontSize: 13,
    lineHeight: '20px',
    color: tokens.danger,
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
  more: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 44,
    alignItems: 'center',
    gap: 10,
    margin: 0,
    paddingBlock: 0,
    paddingInline: 14,
    borderWidth: 0,
    fontSize: 14,
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
})

const FILE_MOST = 20 * 1024 * 1024
/** what holds a list and can be opened; anything else says so once it was tried */
export const KINDS_TAKEN = '.xlsx,.xls,.csv,.tsv,.txt,.md,.docx,.pdf'

const sizeWords = (bytes: number): string =>
  bytes < 1024 * 1024
    ? m.import_kilobytes({ size: Math.max(1, Math.round(bytes / 1024)) })
    : m.import_megabytes({ size: Math.round((bytes / 1024 / 1024) * 10) / 10 })

const pagesWords = ([from, to]: readonly [number, number]): string =>
  from === to ? m.import_page({ page: from }) : m.import_pages({ from, to })

function OneFile({ file, files }: { readonly file: BroughtFile; readonly files: Files }) {
  const { id, name, size, done, failure, opened, chosen } = file
  const Glyph = /\.(?:xlsx?|csv|tsv)$/iu.test(name) ? FileSpreadsheetIcon : FileTextIcon
  const waits = opened === null && failure === null
  return (
    <div data-testid="brought-file" {...stylex.props(styles.file)}>
      <div {...stylex.props(styles.line)}>
        <Glyph aria-hidden {...stylex.props(styles.glyph)} />
        <span title={name} {...stylex.props(styles.name)}>
          {name}
        </span>
        <span role={waits ? 'status' : undefined} {...stylex.props(styles.quiet)}>
          {!waits
            ? sizeWords(size)
            : done === null
              ? m.reads_reading()
              : m.import_sent({ share: Math.round(done * 100) })}
        </span>
        {waits && <Spinner />}
        <IconKey label={m.import_dropFile({ name })} onClick={() => files.drop(id)}>
          <XIcon aria-hidden {...stylex.props(styles.cross)} />
        </IconKey>
      </div>
      {failure !== null && (
        <p role="alert" {...stylex.props(styles.wrong)}>
          {failure}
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
    </div>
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
  const input = useRef<HTMLInputElement>(null)
  return (
    <div {...stylex.props(styles.list)}>
      {files.files.map((file) => (
        <OneFile key={file.id} file={file} files={files} />
      ))}
      {several && (
        <>
          <button
            type="button"
            onClick={() => input.current?.click()}
            {...stylex.props(styles.more)}
          >
            <PlusIcon aria-hidden {...stylex.props(styles.glyph)} />
            {m.import_more()}
          </button>
          <input
            ref={input}
            type="file"
            hidden
            multiple
            accept={KINDS_TAKEN}
            onChange={(event) => {
              const chosen = [...(event.target.files ?? [])]
              event.target.value = ''
              const large = chosen.filter(({ size }) => size > FILE_MOST)
              if (large.length > 0) {
                toast.error(
                  m.import_tooLarge({ names: large.map(({ name }) => name).join(m.words_and()) }),
                )
              }
              files.add(chosen.filter(({ size }) => size <= FILE_MOST))
            }}
          />
        </>
      )}
    </div>
  )
}
