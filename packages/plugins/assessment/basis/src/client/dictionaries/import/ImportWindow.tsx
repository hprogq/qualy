import { useEffect, useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { useQueryClient } from '@tanstack/react-query'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Checkbox } from '@qualy/ui/checkbox'
import { toast } from '@qualy/ui/toast'
import { useApi, useApiQuery, usePageNavigate, useRunApi } from '@qualy/web-runtime'
import { UnitField } from '@qualy/web-table/unit-field'
import { oneList } from '../../../dictionaries/lists.ts'
import { basisApi, type LibraryUnit } from '../../api.ts'
import { FileDrop } from '../../kit/FileDrop.tsx'
import { refusedWords } from '../sheet/use-saving.ts'
import { FileList } from './FileList.tsx'
import { useFiles } from './use-files.ts'
import * as m from '#messages'

const styles = stylex.create({
  together: { display: 'flex', alignItems: 'center', gap: 12, fontSize: 14, cursor: 'pointer' },
})

function ImportForm({
  units,
  first,
  brought,
  onReading,
  onClose,
}: {
  readonly units: readonly LibraryUnit[]
  readonly first: string | null
  readonly brought: readonly File[]
  readonly onReading: () => void
  readonly onClose: () => void
}) {
  const { assessmentBasis } = useApi(basisApi)
  const run = useRunApi()
  const query = useApiQuery(basisApi).assessmentBasis
  const queryClient = useQueryClient()
  const navigate = usePageNavigate()
  const files = useFiles()
  const { add } = files
  /** what was let go over the page is on its way as soon as the window is open, and once */
  const taken = useRef<readonly File[] | null>(null)
  useEffect(() => {
    if (taken.current === brought) return
    taken.current = brought
    if (brought.length > 0) add(brought)
  }, [brought, add])
  const [unit, setUnit] = useState(
    () => (units.find(({ id }) => id === first) ?? units[0])?.id ?? null,
  )
  const [asked, setAsked] = useState<boolean | null>(null)
  const [making, setMaking] = useState(false)

  const wanted = files.files.flatMap(({ opened, chosen }) =>
    opened === null || (chosen.size === 0 && !opened.scanned)
      ? []
      : [{ importId: opened.importId, tables: [...chosen].toSorted((a, b) => a - b), opened }],
  )
  const tables = wanted.flatMap(({ opened, tables: some }) =>
    some.map((at) => ({ name: '', heads: opened.tables[at]!.columns, rows: [] })),
  )
  // tables with their columns in common are one list, unless somebody says otherwise
  const together = asked ?? oneList(tables)
  const ready = wanted.length > 0 && !files.busy && unit !== null && !making
  const make = async () => {
    if (!ready || unit === null) return
    setMaking(true)
    try {
      const { dictionaryIds, reading } = await run(
        assessmentBasis.createDictionariesFromFiles({
          payload: {
            orgNodeId: unit,
            files: wanted.map(({ importId, tables: some }) => ({ importId, tables: some })),
            together: tables.length > 0 && (together || tables.length === 1),
          },
        }),
      )
      const [only, ...others] = dictionaryIds
      onClose()
      // what is read first is followed where everything stands that is not published
      if (reading > 0) onReading()
      else if (others.length > 0) toast.success(m.import_made({ count: dictionaryIds.length }))
      else if (only !== undefined) {
        navigate('assessment-basis/dictionary', { params: { dictionaryId: only } })
      }
    } catch (error) {
      toast.error(refusedWords(error))
      setMaking(false)
    } finally {
      void queryClient.invalidateQueries({ queryKey: query.key() })
    }
  }
  return (
    <FormDialog
      open
      restfulFocus
      size="medium"
      title={m.import_dictionary()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            disabled={!ready}
            onClick={() => void make()}
            data-testid="dictionary-import-make"
          >
            {m.bring_key()}
          </Button>
        </>
      }
    >
      {files.files.length === 0 ? (
        <FileDrop several hint={m.bring_kinds()} onFiles={files.add} />
      ) : (
        <FileList several files={files} />
      )}
      {tables.length > 1 && (
        <label {...stylex.props(styles.together)}>
          <Checkbox checked={together} onCheckedChange={setAsked} />
          {m.import_together()}
        </label>
      )}
      {units.length > 1 && (
        <Field label={m.import_into()}>
          {(id) => (
            <UnitField
              id={id}
              label={m.import_into()}
              placeholder={m.import_unitPlaceholder()}
              units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
              chosen={unit}
              onChoose={setUnit}
            />
          )}
        </Field>
      )}
    </FormDialog>
  )
}

/** files on their way to be dictionaries, each with the tables that are taken of it */
export function ImportWindow({
  open,
  ...form
}: {
  readonly open: boolean
  readonly units: readonly LibraryUnit[]
  /** the unit that is open on the page, where it is one of them */
  readonly first: string | null
  /** files that were let go over the page */
  readonly brought: readonly File[]
  /** some of them are read now, and become dictionaries after that */
  readonly onReading: () => void
  readonly onClose: () => void
}) {
  return open ? <ImportForm {...form} /> : null
}
