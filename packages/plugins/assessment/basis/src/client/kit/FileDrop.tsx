import * as stylex from '@stylexjs/stylex'
import { UploadIcon } from 'lucide-react'
import { Dropzone, DropWords } from '@qualy/ui/dropzone'
import { Spinner } from '@qualy/ui/spinner'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { toast } from '@qualy/ui/toast'
import { FILE_MOST } from './files.ts'
import { Uploads } from './Uploads.tsx'
import * as m from '#messages'

const styles = stylex.create({
  drop: { minHeight: 148, gap: 2, borderRadius: 12, borderWidth: 1.5 },
  tall: { minHeight: 220 },
  glyph: { width: 20, height: 20, marginBlockEnd: 5, color: tokens.mutedForeground },
  word: { fontSize: 14, lineHeight: '22px', fontWeight: 600, color: tokens.foreground },
  more: { fontSize: 13, lineHeight: '20px', color: tokens.mutedForeground },
  way: { width: 280, maxWidth: '100%' },
})

/** a file on its way: how much of it is there, and null once something is made of it */
export interface Sending {
  readonly done: number | null
}

/** where files are handed over, with what they may be, and how far one of them has got */
export function FileDrop({
  hint,
  several = false,
  tall = false,
  disabled = false,
  sending = null,
  onFiles,
}: {
  readonly hint: string
  /** more than one of them may come at a time */
  readonly several?: boolean
  /** it has a whole window to itself */
  readonly tall?: boolean
  readonly disabled?: boolean
  readonly sending?: Sending | null
  readonly onFiles: (files: readonly File[]) => void
}) {
  return (
    <Dropzone
      multiple={several}
      {...(several ? {} : { maxFiles: 1 })}
      maxSize={FILE_MOST}
      disabled={disabled || sending !== null}
      xstyle={[styles.drop, tall && styles.tall]}
      onRejected={(refused) => {
        const large = refused.filter(({ reason }) => reason === 'too-large')
        toast.error(
          large.length === 0
            ? m.drop_oneOnly()
            : several
              ? m.import_tooLarge({ names: large.map(({ file }) => file.name).join(m.words_and()) })
              : m.upload_tooLarge(),
        )
      }}
      onFiles={onFiles}
    >
      {sending === null ? (
        <>
          <UploadIcon aria-hidden {...stylex.props(styles.glyph)} />
          <span {...stylex.props(styles.word)}>
            <DropWords drop={m.import_drop()} press={m.import_press()} />
          </span>
          <span {...stylex.props(styles.more)}>{hint}</span>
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
  )
}
