import * as stylex from '@stylexjs/stylex'
import {
  DownloadIcon,
  FileIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  XIcon,
} from 'lucide-react'
import { downloadText, fileNameOf } from '@qualy/ui/download'
import { tokens as t } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { icon } from './controls.tsx'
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

// A file the reader attached, by its kind: the mark of its type, its name,
// and its size while it is still on this side.
export const fileMark = (name: string) => {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return ext === 'md' || ext === 'markdown'
    ? FileTypeIcon
    : ext === 'csv'
      ? FileSpreadsheetIcon
      : ext === 'json'
        ? FileJsonIcon
        : ext === 'txt'
          ? FileTextIcon
          : FileIcon
}
export const sizeOf = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`
export function Chip({
  name,
  detail,
  mark: Mark,
  onRemove,
  onDownload,
}: {
  name: string
  detail?: string | undefined
  mark: typeof FileIcon
  onRemove?: (() => void) | undefined
  onDownload?: (() => void) | undefined
}) {
  const said = (
    <>
      <span {...stylex.props(s.chipMark)}>
        <Mark size={16} aria-hidden />
      </span>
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

// A file sent with a message, and the text it held. The message keeps that
// text whole, one line for each file after the reader's own words, so what
// is saved is what the assistant was given.
export type Attached = { readonly name: string; readonly content?: string | undefined }
export function attachedTo(names: readonly string[], sent: string): Attached[] {
  const lines = names.length > 0 ? sent.split('\n').slice(-names.length) : []
  return names.map((name, i) => {
    try {
      const { attachmentId, text } = JSON.parse(lines[i] ?? '') as Record<string, unknown>
      return { name, content: attachmentId && typeof text === 'string' ? text : undefined }
    } catch {
      return { name }
    }
  })
}

// What the reader sent: the files it carried stand above the words, as the
// same chips they were in the composer, so a file reads as a file
export function Sent({ text, attachments }: { text: string; attachments: readonly Attached[] }) {
  if (!attachments.length) return <div {...stylex.props(shared.bubble)}>{text}</div>
  return (
    <div {...stylex.props(s.sent)}>
      <div {...stylex.props(s.sentFiles)}>
        {attachments.map(({ name, content }, i) => (
          <Chip
            key={i}
            name={name}
            mark={fileMark(name)}
            onDownload={
              content === undefined
                ? undefined
                : () => downloadText({ filename: fileNameOf([name], ''), text: content })
            }
          />
        ))}
      </div>
      {text && <div {...stylex.props(shared.bubble, s.sentBubble)}>{text}</div>}
    </div>
  )
}
