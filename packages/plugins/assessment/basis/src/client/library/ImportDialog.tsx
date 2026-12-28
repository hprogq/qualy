import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { UploadIcon } from 'lucide-react'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Dropzone } from '@qualy/ui/dropzone'
import { toast } from '@qualy/ui/toast'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { UnitField } from '@qualy/web-table/unit-field'
import type { LibraryUnit } from '../api.ts'
import * as m from '#messages'

const styles = stylex.create({
  drop: { minHeight: 176, borderRadius: 14 },
  glyph: { width: 20, height: 20, marginBlockEnd: 5, color: tokens.mutedForeground },
  word: { fontSize: 14, lineHeight: '22px', fontWeight: 500, color: tokens.foreground },
  more: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
})

/** a file larger than this is not opened by the server */
const FILE_MOST = 20 * 1024 * 1024

/** which unit the files are of, and the files: they are on their way as soon as they are chosen */
export function ImportDialog({
  open,
  units,
  first,
  onFiles,
  onClose,
}: {
  readonly open: boolean
  readonly units: readonly LibraryUnit[]
  /** the unit that is open on the page, where it is one of them */
  readonly first: string | null
  readonly onFiles: (files: readonly File[], unitId: string) => void
  readonly onClose: () => void
}) {
  const [chosen, setChosen] = useState<string | null>(null)
  const unit = chosen ?? units.find(({ id }) => id === first)?.id ?? units[0]?.id ?? null
  return (
    <FormDialog
      open={open}
      restfulFocus
      title={m.import_title()}
      onClose={onClose}
      footer={
        <Button variant="outline" onClick={onClose}>
          {m.common_cancel()}
        </Button>
      }
    >
      {units.length > 1 && (
        <Field label={m.charter_unit()} hint={m.import_unitHint()}>
          {(id) => (
            <UnitField
              id={id}
              label={m.charter_unit()}
              placeholder={m.import_unitPlaceholder()}
              units={units.map((one) => ({ ...one, many: 0, within: 0 }))}
              chosen={unit}
              onChoose={setChosen}
            />
          )}
        </Field>
      )}
      <Dropzone
        multiple
        maxSize={FILE_MOST}
        disabled={unit === null}
        xstyle={styles.drop}
        onRejected={(refused) =>
          toast.error(
            m.import_tooLarge({ names: refused.map(({ file }) => file.name).join(m.words_and()) }),
          )
        }
        onFiles={(files) => {
          if (unit === null || files.length === 0) return
          onFiles(files, unit)
          onClose()
        }}
      >
        <UploadIcon aria-hidden {...stylex.props(styles.glyph)} />
        <span {...stylex.props(styles.word)}>{m.import_drop()}</span>
        <span {...stylex.props(styles.more)}>{m.import_dropHint()}</span>
      </Dropzone>
    </FormDialog>
  )
}
