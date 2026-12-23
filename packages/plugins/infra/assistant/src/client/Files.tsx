import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { DownloadIcon, XIcon } from 'lucide-react'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { icon } from './controls.tsx'
import { fileMark } from './file-mark.tsx'
import { shared } from './shared.styles.ts'

const s = stylex.create({
  chip: {
    minWidth: 0,
    maxWidth: 'min(100%, 240px)',
    gap: 8,
    paddingBlock: 5,
    paddingLeft: 5,
    paddingRight: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: t.border,
    backgroundColor: t.surface,
  },
  chipKey: {
    color: 'inherit',
    font: 'inherit',
    textAlign: 'start',
    cursor: 'pointer',
    backgroundColor: { default: t.surface, ':hover': t.hoverSurface },
  },
  chipSave: { flexShrink: 0, marginInlineEnd: 6, color: t.mutedForeground },
  chipMark: {
    width: 30,
    height: 30,
    flexShrink: 0,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 7,
    color: t.surfaceMutedForeground,
    backgroundColor: t.surfaceMuted,
  },
  chipName: { fontSize: 13, fontWeight: 500 },
  chipDetail: { fontSize: 11.5, color: t.mutedForeground },
  sent: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 6,
    marginBottom: 16,
  },
  sentFiles: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  sentBubble: { marginBottom: 0 },
})

// Something that goes with a message, a file or a thing pointed at: its mark,
// its name, and a file's size while it is still on this side.
export function Chip({
  name,
  detail,
  mark,
  onRemove,
  onDownload,
}: {
  name: string
  detail?: string | undefined
  mark: ReactNode
  onRemove?: (() => void) | undefined
  onDownload?: (() => void) | undefined
}) {
  const said = (
    <>
      <span {...stylex.props(s.chipMark)}>{mark}</span>
      <span {...stylex.props(shared.chipWords)}>
        <span {...stylex.props(shared.clip, s.chipName)}>{name}</span>
        {detail && <span {...stylex.props(s.chipDetail)}>{detail}</span>}
      </span>
      {onRemove && icon(m.remove(), <XIcon size={14} />, onRemove)}
      {onDownload && <DownloadIcon size={14} aria-hidden {...stylex.props(s.chipSave)} />}
    </>
  )
  return onDownload ? (
    <button
      type="button"
      data-testid="assistant-chip"
      title={m.downloadFile({ name })}
      {...stylex.props(shared.row, s.chip, s.chipKey)}
      onClick={onDownload}
    >
      {said}
    </button>
  ) : (
    <div data-testid="assistant-chip" {...stylex.props(shared.row, s.chip)}>
      {said}
    </div>
  )
}

// What the reader sent: the files it carried stand above the words, as the
// same chips they were in the composer, so a file reads as a file. What one
// holds is what the assistant was given, and is saved from there.
export function Sent({
  text,
  files,
  onFile,
}: {
  text: string
  files: readonly string[]
  /** saves one of them; none while the message is on its way */
  onFile?: (index: number) => void
}) {
  if (!files.length) return <div {...stylex.props(shared.bubble)}>{text}</div>
  return (
    <div {...stylex.props(s.sent)}>
      <div {...stylex.props(s.sentFiles)}>
        {files.map((name, i) => (
          <Chip
            key={i}
            name={name}
            mark={fileMark(name)}
            onDownload={onFile && (() => onFile(i))}
          />
        ))}
      </div>
      {text && <div {...stylex.props(shared.bubble, s.sentBubble)}>{text}</div>}
    </div>
  )
}
