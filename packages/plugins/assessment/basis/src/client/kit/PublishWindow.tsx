import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { Field, FormDialog } from '@qualy/ui/admin'
import { Button } from '@qualy/ui/button'
import { Input } from '@qualy/ui/input'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useIsMobile } from '@qualy/ui/use-mobile'
import * as m from '#messages'

const styles = stylex.create({
  beside: { marginInlineEnd: 'auto' },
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
    textWrap: 'var(--q-tidy-wrap)',
  },
})

/**
 * The last look at an edition of something before it is what others go by:
 * what the edition is called, and what is different in it.
 */
export function PublishWindow({
  title,
  first = '',
  placeholder,
  sums,
  see = [],
  says,
  busy,
  testId,
  children,
  go = m.act_publish(),
  beside,
  onPublish,
  onClose,
}: {
  readonly title: string
  /** what it may be called, as far as it says so itself */
  readonly first?: string
  readonly placeholder: string
  readonly sums: readonly string[]
  /** where more of that is to be seen */
  readonly see?: readonly { readonly name: string; readonly onSee: () => void }[]
  readonly says: string
  readonly busy: boolean
  readonly testId: string
  /** what else there is to say of it */
  readonly children?: ReactNode
  /** what publishing it is called, where it is done in spite of something */
  readonly go?: string
  /** what may be done with it instead */
  readonly beside?: ReactNode
  readonly onPublish: (label: string) => void
  readonly onClose: () => void
}) {
  const hand = useIsMobile()
  const [label, setLabel] = useState(first)
  const ready = label.trim() !== '' && !busy
  return (
    <FormDialog
      open
      restfulFocus={first !== '' || hand}
      title={title}
      onClose={onClose}
      footer={
        <>
          {beside !== undefined && <span {...stylex.props(styles.beside)}>{beside}</span>}
          <Button variant="outline" onClick={onClose}>
            {m.common_cancel()}
          </Button>
          <Button data-testid={testId} disabled={!ready} onClick={() => onPublish(label.trim())}>
            {go}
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
              placeholder={placeholder}
              // one that says nothing yet waits for somebody to write in it
              autoFocus={first === '' && !hand}
              onChange={(event) => setLabel(event.target.value)}
            />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
      {(sums.length > 0 || see.length > 0) && (
        <div {...stylex.props(styles.sums)}>
          {sums.map((words) => (
            <span key={words} {...stylex.props(styles.sum)}>
              {words}
            </span>
          ))}
          {see.map(({ name, onSee }) => (
            <span key={name} {...stylex.props(styles.sum)}>
              <button type="button" onClick={onSee} {...stylex.props(styles.see)}>
                {name}
              </button>
            </span>
          ))}
        </div>
      )}
      {children}
      <p {...stylex.props(styles.says)}>{says}</p>
    </FormDialog>
  )
}
