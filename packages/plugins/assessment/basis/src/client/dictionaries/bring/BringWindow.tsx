import * as stylex from '@stylexjs/stylex'
import { UploadIcon } from 'lucide-react'
import { Dropzone } from '@qualy/ui/dropzone'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { WorkBody, WorkWindow } from '@qualy/ui/work-window'
import { KINDS } from '../../../dictionaries/columns.ts'
import type { BringPreview, ColumnKind, DictionaryColumn } from '../../api.ts'
import { Uploads } from '../../library/Reads.tsx'
import { broughtWords, KIND } from '../../words/dictionary-words.ts'
import {
  choiceOf,
  chosen,
  headOf,
  into,
  NAMES,
  NEW,
  NONE,
  OTHER_NAMES,
  retyped,
} from './mapping.ts'
import { type Bringing, useBringing } from './use-bringing.ts'
import * as m from '#messages'

const styles = stylex.create({
  step: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexDirection: 'column',
    gap: 24,
    overflowY: 'auto',
    padding: 26,
  },
  drop: { minHeight: 220, borderRadius: 14 },
  glyph: { width: 20, height: 20, marginBlockEnd: 5, color: tokens.mutedForeground },
  word: { fontSize: 14, lineHeight: '22px', fontWeight: 500, color: tokens.foreground },
  more: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  way: { width: 280 },
  rulesName: { margin: 0, fontSize: 14, lineHeight: '22px', fontWeight: 600 },
  rules: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    margin: 0,
    marginBlockStart: 8,
    paddingInlineStart: 18,
    listStyleType: 'disc',
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
  },
  wrong: { margin: 0, fontSize: 14, lineHeight: '22px', color: tokens.danger },
  // ---- what the file says, column by column ----
  scroll: { minHeight: 0, flexGrow: 1, overflow: 'auto', overscrollBehavior: 'contain' },
  asked: {
    display: 'flex',
    flexShrink: 0,
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 28,
    rowGap: 10,
    paddingBlock: 12,
    paddingInline: '26px 24px',
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
  },
  ask: { display: 'flex', alignItems: 'center', gap: 10 },
  // which row it is, by its place and by what it says
  headRow: { display: 'inline-flex', minWidth: 0, maxWidth: 300, gap: 8 },
  headSays: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  table: {
    width: '100%',
    borderCollapse: 'separate',
    borderSpacing: 0,
    tableLayout: 'fixed',
    fontSize: 14,
    lineHeight: '20px',
  },
  th: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 1,
    height: 38,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.border,
    fontSize: 13,
    fontWeight: 500,
    textAlign: 'start',
    backgroundColor: tokens.surfaceInset,
  },
  td: {
    height: 54,
    paddingBlock: 0,
    paddingInline: 12,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  name: { width: '21%', paddingInlineStart: 26, fontWeight: 600 },
  into: { width: 214 },
  kind: { width: 150, paddingInlineEnd: 24 },
  quiet: { color: tokens.mutedForeground },
  unnamed: { fontWeight: 400, color: tokens.mutedForeground },
})

/** a row that is none, as a choice of a list */
const NO_HEAD = 'none'

/** a file larger than this is not opened by the server */
const FILE_MOST = 20 * 1024 * 1024

/** where the file is handed over, and what it may be */
function FileStep({ bringing }: { readonly bringing: Bringing }) {
  const { sending, failure, send } = bringing
  return (
    <div {...stylex.props(styles.step)}>
      <Dropzone
        multiple={false}
        maxFiles={1}
        maxSize={FILE_MOST}
        disabled={sending !== null}
        xstyle={styles.drop}
        onRejected={() => toast.error(m.upload_tooLarge())}
        onFiles={([file]) => file !== undefined && send(file)}
      >
        {sending === null ? (
          <>
            <UploadIcon aria-hidden {...stylex.props(styles.glyph)} />
            <span {...stylex.props(styles.word)}>{m.import_drop()}</span>
            <span {...stylex.props(styles.more)}>{m.bring_kinds()}</span>
          </>
        ) : sending.done === null ? (
          <>
            <Spinner />
            <span {...stylex.props(styles.word)}>{m.reads_reading()}</span>
          </>
        ) : (
          <span {...stylex.props(styles.way)}>
            <Uploads done={sending.done} />
          </span>
        )}
      </Dropzone>
      {failure !== null && (
        <p role="alert" {...stylex.props(styles.wrong)}>
          {failure}
        </p>
      )}
      <div>
        <h3 {...stylex.props(styles.rulesName)}>{m.bring_rules()}</h3>
        <ul {...stylex.props(styles.rules)}>
          <li>{m.bring_ruleHead()}</li>
          <li>{m.bring_ruleName()}</li>
          <li>{m.bring_ruleKnown()}</li>
        </ul>
      </div>
    </div>
  )
}

function MappingStep({
  bringing: { asking, read },
  preview,
  columns,
  empty,
}: {
  readonly bringing: Bringing
  readonly preview: BringPreview
  /** the columns the dictionary has */
  readonly columns: readonly DictionaryColumn[]
  /** there is nothing in it yet, and the file's columns become its own */
  readonly empty: boolean
}) {
  const { tables, table, head, heads } = preview
  const own: readonly (readonly [string, string])[] = empty
    ? [
        [NAMES, m.bring_asNames()],
        [OTHER_NAMES, m.bring_asOtherNames()],
        [NEW, m.bring_asColumn()],
        [NONE, m.bring_leave()],
      ]
    : [
        ...columns.map(({ key, name }) => [into(key), name] as const),
        [NEW, m.bring_new()],
        [NONE, m.bring_leave()],
      ]
  return (
    <>
      <div {...stylex.props(styles.asked)}>
        {tables.length > 1 && (
          <label {...stylex.props(styles.ask)}>
            {m.bring_table()}
            <Select
              value={String(table)}
              // another table has other columns, and says itself which row names them
              onValueChange={(next) => read(({ existing }) => ({ table: Number(next), existing }))}
            >
              <SelectTrigger aria-label={m.bring_table()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tables.map(({ name, rows: many }, at) => (
                  <SelectItem key={at} value={String(at)}>
                    {m.bring_tableOf({
                      name: name || m.bring_tableAt({ number: at + 1 }),
                      count: many,
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
        )}
        <label {...stylex.props(styles.ask)}>
          {m.bring_head()}
          <Select
            value={head === null ? NO_HEAD : String(head)}
            // and another row calls the columns something else
            onValueChange={(next) =>
              read(({ table: of, existing }) => ({
                table: of,
                existing,
                head: next === NO_HEAD ? null : Number(next),
              }))
            }
          >
            <SelectTrigger aria-label={m.bring_head()}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {heads.map((cells, at) => (
                <SelectItem key={at} value={String(at)}>
                  <span {...stylex.props(styles.headRow)}>
                    {m.rows_at({ number: at + 1 })}
                    <span {...stylex.props(styles.headSays)}>{cells.join(m.words_and())}</span>
                  </span>
                </SelectItem>
              ))}
              <SelectItem value={NO_HEAD}>{m.bring_noHead()}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {!empty && (
          <label {...stylex.props(styles.ask)}>
            {m.bring_existing()}
            <Select
              value={preview.existing}
              onValueChange={(next) =>
                read((reading) => ({ ...reading, existing: next as 'update' | 'keep' }))
              }
            >
              <SelectTrigger aria-label={m.bring_existing()}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="update">{m.bring_update()}</SelectItem>
                <SelectItem value="keep">{m.bring_keep()}</SelectItem>
              </SelectContent>
            </Select>
          </label>
        )}
      </div>
      <div aria-busy={asking || undefined} {...stylex.props(styles.scroll)}>
        <table {...stylex.props(styles.table)}>
          <thead>
            <tr>
              <th scope="col" {...stylex.props(styles.th, styles.name)}>
                {m.bring_fileColumn()}
              </th>
              <th scope="col" {...stylex.props(styles.th)}>
                {m.bring_seen()}
              </th>
              <th scope="col" {...stylex.props(styles.th, styles.into)}>
                {m.bring_into()}
              </th>
              <th scope="col" {...stylex.props(styles.th, styles.kind)}>
                {m.columns_kind()}
              </th>
            </tr>
          </thead>
          <tbody>
            {preview.columns.map((column) => {
              const choice = choiceOf(column)
              const name = headOf(column)
              const seen = column.seen.join(m.words_and())
              return (
                <tr key={column.at} data-testid="bring-column">
                  <td title={name} {...stylex.props(styles.td, styles.name)}>
                    {column.name.trim() === '' ? (
                      <span {...stylex.props(styles.unnamed)}>
                        {m.bring_columnAt({ number: column.at + 1 })}
                      </span>
                    ) : (
                      name
                    )}
                  </td>
                  <td title={seen} {...stylex.props(styles.td, styles.quiet)}>
                    {seen}
                  </td>
                  <td {...stylex.props(styles.td, styles.into)}>
                    <Select
                      value={choice}
                      onValueChange={(next) =>
                        read(({ mappings, ...reading }) => ({
                          ...reading,
                          mappings: chosen(mappings, column, next),
                        }))
                      }
                    >
                      <SelectTrigger aria-label={m.bring_intoOf({ name })}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {own.map(([value, word]) => (
                          <SelectItem key={value} value={value}>
                            {word}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </td>
                  <td {...stylex.props(styles.td, styles.kind, styles.quiet)}>
                    {choice === NEW ? (
                      <Select
                        value={column.kind}
                        onValueChange={(next) =>
                          read(({ mappings, ...reading }) => ({
                            ...reading,
                            mappings: retyped(mappings, column.at, next as ColumnKind),
                          }))
                        }
                      >
                        <SelectTrigger aria-label={m.columns_kindOf({ name })}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {KINDS.map((kind) => (
                            <SelectItem key={kind} value={kind}>
                              {KIND[kind][0]()}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      choice !== NONE && KIND[column.kind][0]()
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

/** what taking it in would come to, in the words of the foot */
const comesTo = ({ counts, existing }: BringPreview): string => {
  const { rows, fresh, changed, same, repeated, nameless } = counts
  if (fresh + changed === 0) {
    return same === 0
      ? m.bring_nothing()
      : existing === 'keep'
        ? m.bring_allKept()
        : m.bring_allSame()
  }
  const parts = [
    ...broughtWords(counts),
    ...(same > 0 ? [existing === 'keep' ? m.bring_restKept() : m.bring_restSame()] : []),
  ]
  return [
    m.bring_counts({ rows, parts: parts.join(m.dictionary_comma()) }),
    ...(nameless > 0 ? [m.bring_nameless({ count: nameless })] : []),
    ...(repeated > 0 ? [m.bring_repeated({ count: repeated })] : []),
  ].join(m.dictionary_stop())
}

function Bring({
  dictionaryId,
  columns,
  empty,
  onDone,
  onClose,
}: {
  readonly dictionaryId: string
  readonly columns: readonly DictionaryColumn[]
  readonly empty: boolean
  readonly onDone: () => void
  readonly onClose: () => void
}) {
  const bringing = useBringing(dictionaryId, onDone)
  const { preview, asking, applying } = bringing
  const nameKey = columns.find(({ role }) => role === 'name')?.key
  const named =
    preview?.columns.some(
      ({ to, as }) => as?.role === 'name' || (to !== null && to === nameKey),
    ) === true
  const any = preview !== null && preview.counts.fresh + preview.counts.changed > 0
  return (
    <WorkWindow
      open
      testId="dictionary-bring-window"
      width="1000px"
      title={m.bring_title()}
      about={preview !== null && <span {...stylex.props(styles.quiet)}>{preview.fileName}</span>}
      onClose={onClose}
    >
      <WorkBody
        onClose={onClose}
        first={null}
        second={{
          name: m.bring_title(),
          body:
            preview === null ? (
              <FileStep bringing={bringing} />
            ) : (
              <MappingStep bringing={bringing} preview={preview} columns={columns} empty={empty} />
            ),
        }}
        foot={{
          says: preview === null ? null : named ? comesTo(preview) : m.bring_wantsNames(),
          ready: named && any,
          key: m.bring_key(),
          disabled: preview === null || !named || !any || asking || applying,
          onAct: bringing.apply,
        }}
      />
    </WorkWindow>
  )
}

/** a file brought into a dictionary, looked at column by column before it is taken in */
export function BringWindow({
  open,
  ...bring
}: {
  readonly open: boolean
  readonly dictionaryId: string
  readonly columns: readonly DictionaryColumn[]
  readonly empty: boolean
  readonly onDone: () => void
  readonly onClose: () => void
}) {
  return open ? <Bring {...bring} /> : null
}
