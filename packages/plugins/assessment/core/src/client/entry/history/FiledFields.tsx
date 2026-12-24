import * as stylex from '@stylexjs/stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'
import { AttachmentLink } from '../AttachmentLink.tsx'
import { answerOf, displayValueOf, fieldsOf } from '../model.ts'
import { historyStyles } from './styles.ts'

// What was filed, and what a reviewer suggested it should say.

const styles = stylex.create({
  mutedInk: {
    color: tokens.mutedForeground,
  },
  asideNote: {
    flexShrink: 0,
    fontSize: 12,
    whiteSpace: 'nowrap',
    color: tokens.mutedForeground,
  },
  filed: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
  },
  filedTerm: {
    minWidth: 0,
    overflowWrap: 'anywhere',
    textWrap: 'pretty',
    color: tokens.mutedForeground,
  },
  filedFiles: {
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    gap: 4,
  },
})

export function Suggestion({
  payload,
  formConfig,
  subject,
}: {
  payload: unknown
  formConfig?: unknown
  subject: string | undefined
}) {
  return (
    <div {...stylex.props(historyStyles.card)} data-testid="trail-suggestion">
      <div {...stylex.props(historyStyles.headRow)}>
        <p {...stylex.props(historyStyles.cardTitle)}>{m.entry_suggestionTitle()}</p>
        <span {...stylex.props(historyStyles.spacer)} />
        <p {...stylex.props(styles.asideNote)}>{m.entry_suggestionAdvisory()}</p>
      </div>
      <FiledFields payload={payload} formConfig={formConfig} />
      <p {...stylex.props(historyStyles.softNote)}>
        {(subject === undefined ? m.entry_suggestionHint : m.entry_suggestionHintOut)()}
      </p>
    </div>
  )
}

/**
 * Business data as the person filed it, under the names they answered, in
 * the order the form asked - file fields included. Files used to be pulled
 * out and stacked at the bottom, which turned "certificate" and "photo of
 * the award" into one anonymous pile; each file field keeps its place and
 * its files sit under its own name. Values the form no longer names stand
 * under their raw handle, and files nothing cites any more close the list:
 * the account must never come up short.
 */
export function FiledFields({
  payload,
  formConfig,
  attachments,
  note = null,
}: {
  payload: unknown
  formConfig?: unknown
  attachments?: readonly { readonly attachmentId: string }[]
  /** the words filed beside the fields, under the name they go by */
  note?: { readonly label: string; readonly text: string } | null
}) {
  if (typeof payload !== 'object' || payload === null) return null
  const record = payload as Record<string, unknown>
  const fields = fieldsOf(formConfig ?? null)
  const known = new Set(fields.map((field) => field.key))
  const filesOf = (value: unknown): readonly string[] =>
    Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
  const rows: {
    key: string
    label: string
    value: { kind: 'text'; text: string } | { kind: 'files'; ids: readonly string[] }
  }[] = []
  for (const field of fields) {
    const value = answerOf(record, field.key)
    if (field.type === 'attachment') {
      const ids = filesOf(value)
      if (ids.length > 0)
        rows.push({ key: field.key, label: field.label, value: { kind: 'files', ids } })
      continue
    }
    // a field somebody filled and then cleared is part of what they filed:
    // the row stands and says it is empty, rather than reading as a field
    // that was never there
    if (typeof value === 'string' || typeof value === 'number') {
      rows.push({
        key: field.key,
        label: field.label,
        // through the field's own words: a number prints, a choice reads as
        // the administrator's label rather than the stable value
        value: { kind: 'text', text: displayValueOf(field, value) },
      })
    }
  }
  for (const key of Object.keys(record)) {
    if (known.has(key)) continue
    const value = record[key]
    if (typeof value === 'string') {
      rows.push({ key, label: key, value: { kind: 'text', text: value } })
    }
  }
  // files this version carries that no field claims any more: still filed,
  // so still shown, at the end rather than nowhere
  const cited = new Set(rows.flatMap((row) => (row.value.kind === 'files' ? row.value.ids : [])))
  const orphaned = (attachments ?? []).map((one) => one.attachmentId).filter((id) => !cited.has(id))
  if (rows.length === 0 && orphaned.length === 0 && note === null) return null
  return (
    <div {...stylex.props(styles.filed)}>
      <dl {...stylex.props(historyStyles.grid)}>
        {rows.map((row) => (
          <div key={row.key} {...stylex.props(historyStyles.gridRow)}>
            <dt {...stylex.props(styles.filedTerm)}>{row.label}</dt>
            {row.value.kind === 'text' ? (
              <dd {...stylex.props(historyStyles.detail, row.value.text === '' && styles.mutedInk)}>
                {row.value.text === '' ? m.entry_fieldCleared() : row.value.text}
              </dd>
            ) : (
              <dd {...stylex.props(styles.filedFiles)}>
                {row.value.ids.map((attachmentId) => (
                  <AttachmentLink key={attachmentId} attachmentId={attachmentId} variant="line" />
                ))}
              </dd>
            )}
          </div>
        ))}
        {note !== null && (
          <div data-testid="filed-note" {...stylex.props(historyStyles.gridRow)}>
            <dt {...stylex.props(styles.filedTerm)}>{note.label}</dt>
            <dd {...stylex.props(historyStyles.detail)}>{note.text}</dd>
          </div>
        )}
      </dl>
      {orphaned.map((attachmentId) => (
        <AttachmentLink key={attachmentId} attachmentId={attachmentId} variant="line" />
      ))}
    </div>
  )
}
