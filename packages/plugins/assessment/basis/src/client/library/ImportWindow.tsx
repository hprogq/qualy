import { useRef, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitField } from '@qualy/web-table/unit-field'
import type { LibraryUnit } from '../api.ts'
import { FileDrop } from '../kit/FileDrop.tsx'
import { sizeWords } from '../kit/files.ts'
import { FileRow, FileRows, MoreFiles } from '../kit/FileRows.tsx'
import * as m from '#messages'

const styles = stylex.create({
  size: {
    flexShrink: 0,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
})

interface Chosen {
  readonly id: number
  readonly file: File
}

function ImportForm({
  units,
  first,
  brought,
  onFiles,
  onClose,
}: {
  readonly units: readonly LibraryUnit[]
  readonly first: string | null
  readonly brought: readonly File[]
  readonly onFiles: (files: readonly File[], unit: LibraryUnit) => void
  readonly onClose: () => void
}) {
  const next = useRef(0)
  const numbered = (files: readonly File[]): readonly Chosen[] =>
    files.map((file) => ({ id: next.current++, file }))
  const [files, setFiles] = useState(() => numbered(brought))
  const [chosen, setChosen] = useState<string | null>(null)
  const unit =
    units.find(({ id }) => id === chosen) ?? units.find(({ id }) => id === first) ?? units[0]
  const add = (more: readonly File[]) => setFiles((all) => [...all, ...numbered(more)])
  return (
    <FormDialog
      open
      restfulFocus
      size="medium"
      title={m.import_title()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="charter-import"
            disabled={files.length === 0 || unit === undefined}
            onClick={() => {
              if (unit === undefined) return
              onFiles(
                files.map(({ file }) => file),
                unit,
              )
              onClose()
            }}
          >
            {files.length === 0 ? m.bring_key() : m.import_many({ count: files.length })}
          </Button>
        </>
      }
    >
      {files.length === 0 ? (
        <FileDrop several hint={m.import_dropHint()} onFiles={add} />
      ) : (
        <FileRows>
          {files.map(({ id, file }) => (
            <FileRow
              key={id}
              name={file.name}
              says={<span {...stylex.props(styles.size)}>{sizeWords(file.size)}</span>}
              onDrop={() => setFiles((all) => all.filter((one) => one.id !== id))}
            />
          ))}
          <MoreFiles onFiles={add} />
        </FileRows>
      )}
      {units.length > 1 && (
        <Field label={m.import_into()}>
          {(id) => (
            <UnitField
              id={id}
              label={m.import_into()}
              placeholder={m.import_unitPlaceholder()}
              units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
              chosen={unit?.id ?? null}
              onChoose={setChosen}
            />
          )}
        </Field>
      )}
    </FormDialog>
  )
}

/** the one way files come in, wherever they were chosen or let go: what is brought, and whose it is to be */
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
  readonly onFiles: (files: readonly File[], unit: LibraryUnit) => void
  readonly onClose: () => void
}) {
  return open ? <ImportForm {...form} /> : null
}
