import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import * as m from '#messages'

const styles = stylex.create({
  sums: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: 4,
    fontSize: 13.5,
    lineHeight: '20px',
    color: tokens.surfaceMutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  sum: {
    marginInlineStart: { default: 12, ':first-child': 0 },
    paddingInlineStart: { default: 12, ':first-child': 0 },
    borderInlineStartWidth: { default: 1, ':first-child': 0 },
    borderInlineStartStyle: 'solid',
    borderInlineStartColor: tokens.border,
    lineHeight: '14px',
  },
  see: {
    padding: 0,
    borderWidth: 0,
    borderRadius: 4,
    font: 'inherit',
    fontWeight: 500,
    color: tokens.foreground,
    backgroundColor: 'transparent',
    textDecorationLine: { default: 'none', ':hover': 'underline' },
    textUnderlineOffset: 3,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  says: {
    margin: 0,
    fontSize: 14,
    lineHeight: '22px',
    color: tokens.surfaceMutedForeground,
    textWrap: 'pretty',
  },
})

/** the last look at what was changed before it is what others look things up in */
export function PublishDialog({
  first,
  used,
  sums,
  repeated,
  busy,
  onPublish,
  onCompare,
  onRepeated,
  onClose,
}: {
  /** nothing of it was ever published */
  readonly first: boolean
  /** a round refers to it, and goes on with the edition it has */
  readonly used: boolean
  readonly sums: {
    readonly rows: number
    readonly changed: number
    readonly added: number
    readonly removed: number
  }
  /** how much of it is there more than once */
  readonly repeated: number
  readonly busy: boolean
  readonly onPublish: (label: string) => void
  readonly onCompare: () => void
  readonly onRepeated: () => void
  readonly onClose: () => void
}) {
  const [label, setLabel] = useState('')
  const ready = label.trim() !== '' && !busy
  const { rows, changed, added, removed } = sums
  const said = first
    ? [m.rows_total({ count: rows })]
    : [
        ...(changed === 0 ? [] : [m.publish_changed({ count: changed })]),
        ...(added === 0 ? [] : [m.publish_added({ count: added })]),
        ...(removed === 0 ? [] : [m.publish_removed({ count: removed })]),
        ...(changed + added + removed === 0 ? [m.publish_fields()] : []),
      ]
  return (
    <FormDialog
      open
      restfulFocus
      title={first ? m.dictionary_publishFirst() : m.dictionary_publishNew()}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button
            data-testid="dictionary-publish"
            disabled={!ready}
            onClick={() => onPublish(label.trim())}
          >
            {m.act_publish()}
          </Button>
        </>
      }
    >
      <form
        style={{ display: 'contents' }}
        onSubmit={(event) => {
          event.preventDefault()
          if (ready) onPublish(label.trim())
        }}
      >
        <Field label={m.dictionary_label()} required>
          {(id) => (
            <Input
              id={id}
              value={label}
              maxLength={100}
              placeholder={m.dictionary_labelPlaceholder()}
              onChange={(event) => setLabel(event.target.value)}
            />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
      <div {...stylex.props(styles.sums)}>
        {said.map((words) => (
          <span key={words} {...stylex.props(styles.sum)}>
            {words}
          </span>
        ))}
        {!first && (
          <span {...stylex.props(styles.sum)}>
            <button type="button" onClick={onCompare} {...stylex.props(styles.see)}>
              {m.publish_compare()}
            </button>
          </span>
        )}
        {repeated > 0 && (
          <span {...stylex.props(styles.sum)}>
            <button type="button" onClick={onRepeated} {...stylex.props(styles.see)}>
              {m.publish_repeated({ count: repeated })}
            </button>
          </span>
        )}
      </div>
      <p {...stylex.props(styles.says)}>
        {used ? m.dictionary_usesKeep() : m.dictionary_publishHint()}
      </p>
    </FormDialog>
  )
}
