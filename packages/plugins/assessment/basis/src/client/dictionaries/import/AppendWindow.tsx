import { useEffect, useMemo, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { ArrowRightIcon } from 'lucide-react'
import { FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@qualy/ui/select'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { useApi, useRunApi } from '@qualy/web-runtime'
import { COLUMNS_MOST, ROWS_MOST } from '../../../dictionaries/columns.ts'
import { matchColumns } from '../../../dictionaries/matching.ts'
import { basisApi } from '../../api.ts'
import { FileDrop } from '../../kit/FileDrop.tsx'
import type { Sheet } from '../sheet/state.ts'
import { refusedWords } from '../sheet/use-saving.ts'
import { type Brought, broughtInto, into, type Listed, NEW, NONE } from './brought.ts'
import { FileList } from './FileList.tsx'
import { useFiles } from './use-files.ts'
import * as m from '#messages'

const styles = stylex.create({
  lines: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' },
  line: {
    display: 'grid',
    minHeight: 43,
    gridTemplateColumns: 'minmax(0, 1fr) 16px minmax(0, 236px)',
    alignItems: 'center',
    gap: 14,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    fontSize: 14,
  },
  head: { minHeight: 28, fontSize: 13, color: tokens.mutedForeground },
  off: { color: tokens.mutedForeground },
  name: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  glyph: { width: 15, height: 15, color: tokens.mutedForeground },
  waits: { display: 'grid', minHeight: 84, placeItems: 'center' },
  whole: { width: '100%' },
})

/** a list out of a file read whole, however many answers it takes */
const useListed = (importId: string | null, tables: string) => {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const [listed, setListed] = useState<{ readonly of: string; readonly list: Listed } | null>(null)
  const of = `${importId ?? ''} ${tables}`
  useEffect(() => {
    if (importId === null || tables === '') return
    let on = true
    const load = async () => {
      const ask = (from: number) =>
        run(
          assessmentBasis.listDictionaryImportRows({
            params: { importId },
            query: { tables, ...(from === 0 ? {} : { from: String(from) }) },
          }),
        )
      const first = await ask(0)
      const rows = [...first.rows]
      while (on && rows.length < first.total) rows.push(...(await ask(rows.length)).rows)
      if (on) setListed({ of, list: { columns: first.columns, rows } })
    }
    load().catch((error: unknown) => {
      if (on) toast.error(refusedWords(error))
    })
    return () => {
      on = false
    }
  }, [importId, tables, of, assessmentBasis, run])
  return listed?.of === of ? listed.list : null
}

/** what a column without a name is known by: a few of the things in it */
const seenIn = (rows: Listed['rows'], at: number): string =>
  [...new Set(rows.slice(0, 40).map((row) => row[at] ?? ''))]
    .filter((cell) => cell !== '')
    .slice(0, 2)
    .join(m.words_and())

function AppendForm({
  sheet,
  onDone,
  onClose,
}: {
  readonly sheet: Sheet
  readonly onDone: (done: Brought) => void
  readonly onClose: () => void
}) {
  const files = useFiles({ scans: false })
  const [file] = files.files
  const tables = file === undefined ? '' : [...file.chosen].toSorted((a, b) => a - b).join(',')
  const importId = file?.opened?.importId ?? null
  const listed = useListed(importId, tables)
  const [said, setSaid] = useState<ReadonlyMap<number, string>>(() => new Map())
  // other tables have other columns, about which nobody has said anything yet
  useEffect(() => setSaid(new Map()), [importId, tables])
  const proposed = useMemo(
    () =>
      listed === null
        ? []
        : matchColumns(
            sheet.columns,
            sheet.rows.map(({ cells }) => cells),
            listed.columns.map(({ name }) => name),
            listed.rows,
          ),
    // as the list was when the file came: nothing on this page changes it meanwhile
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listed],
  )
  const choices = proposed.map(({ at, to }) => said.get(at) ?? (to === null ? NONE : into(to)))
  const choose = (at: number, choice: string) =>
    setSaid((before) => {
      const next = new Map(before).set(at, choice)
      // a column takes the words of one of the file's, and of the last that was put to it
      choices.forEach((other, place) => {
        if (place !== at && choice.startsWith(into('')) && other === choice) next.set(place, NONE)
      })
      return next
    })
  const many = listed?.rows.length ?? 0
  const news = choices.filter((choice) => choice === NEW).length
  const taken = choices.some((choice) => choice !== NONE)
  const full = sheet.columns.length + news > COLUMNS_MOST || sheet.rows.length + many > ROWS_MOST
  const ready = listed !== null && taken && many > 0 && !full
  return (
    <FormDialog
      open
      restfulFocus
      size="medium"
      title={m.bring_title()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={!ready}
            data-testid="dictionary-append"
            title={full ? m.dictionary_refusedTooMany() : undefined}
            onClick={() => {
              if (listed !== null && importId !== null) {
                onDone(broughtInto(sheet, listed, choices, importId))
              }
            }}
          >
            {listed === null ? m.bring_key() : m.bring_rows({ count: many })}
          </Button>
        </>
      }
    >
      {file === undefined ? (
        <FileDrop hint={m.bring_kinds()} onFiles={files.add} />
      ) : (
        <FileList several={false} files={files} />
      )}
      {file?.opened !== null && file !== undefined && tables !== '' && listed === null && (
        <div {...stylex.props(styles.waits)}>
          <Spinner />
        </div>
      )}
      {listed !== null && (
        <div data-testid="bring-columns" {...stylex.props(styles.lines)}>
          <div {...stylex.props(styles.line, styles.head)}>
            <span>{m.bring_fileColumn()}</span>
            <span />
            <span>{m.bring_ownField()}</span>
          </div>
          {listed.columns.map((column, at) => {
            const named = !/^\d+$/u.test(column.name)
            const name = named
              ? column.name
              : m.bring_columnSeen({
                  name: m.bring_columnAt({ number: at + 1 }),
                  seen: seenIn(listed.rows, at),
                })
            const choice = choices[at] ?? NONE
            return (
              <div
                key={at}
                data-testid="bring-column"
                {...stylex.props(styles.line, choice === NONE && styles.off)}
              >
                <span title={name} {...stylex.props(styles.name)}>
                  {name}
                </span>
                <ArrowRightIcon aria-hidden {...stylex.props(styles.glyph)} />
                <Select value={choice} onValueChange={(next) => choose(at, next)}>
                  <SelectTrigger aria-label={m.bring_fieldOf({ name })} xstyle={styles.whole}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sheet.columns.map(({ key, name: own }) => (
                      <SelectItem key={key} value={into(key)}>
                        {own}
                      </SelectItem>
                    ))}
                    <SelectItem value={NEW}>{m.bring_newField()}</SelectItem>
                    <SelectItem value={NONE}>{m.bring_leave()}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )
          })}
        </div>
      )}
    </FormDialog>
  )
}

/** a file whose list goes into the one that is open, column by column */
export function AppendWindow({
  open,
  ...form
}: {
  readonly open: boolean
  readonly sheet: Sheet
  readonly onDone: (done: Brought) => void
  readonly onClose: () => void
}) {
  return open ? <AppendForm {...form} /> : null
}
