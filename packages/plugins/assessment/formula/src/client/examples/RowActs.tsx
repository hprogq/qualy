import * as stylex from '@stylexjs/stylex'
import { useEffect, useState } from 'react'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { ArrowRightToLineIcon, CheckCheckIcon, CopyIcon, Trash2Icon } from 'lucide-react'
import { IconKey } from '../workbench/IconKey.tsx'
import * as m from '#messages'

// What can be done with one example, at the end of its line: a mark each, in
// the same places on every line, told apart by what it is and not by a word.

const styles = stylex.create({
  acts: { display: 'grid', gridTemplateColumns: 'repeat(4, 27px)' },
  key: { color: { default: 'inherit', ':hover:not(:disabled)': tokens.foreground } },
  adopt: { gridColumnStart: '1', color: marks.settled },
  // the first of those every line has, whether or not there is one before it
  first: { gridColumnStart: '2' },
  sure: {
    color: tokens.danger,
    backgroundColor: `color-mix(in oklab, ${tokens.danger} 11%, transparent)`,
  },
})

/** how long a first press on what cannot be taken back waits for the second */
const SURE_MS = 3_000

/** takes something away at the second of two presses */
export function RemoveKey({
  label,
  onRemove,
  xstyle,
  testId,
}: {
  readonly label: string
  readonly onRemove: () => void
  readonly xstyle?: stylex.StyleXStyles
  readonly testId?: string
}) {
  const [sure, setSure] = useState(false)
  useEffect(() => {
    if (!sure) return
    const timer = setTimeout(() => setSure(false), SURE_MS)
    return () => clearTimeout(timer)
  }, [sure])
  return (
    <IconKey
      label={label}
      hint={sure ? m.editor_removeConfirm() : label}
      data-testid={testId}
      data-sure={sure || undefined}
      onClick={() => (sure ? onRemove() : setSure(true))}
      onBlur={() => setSure(false)}
      xstyle={[styles.key, xstyle, sure && styles.sure]}
    >
      <Trash2Icon size={15} aria-hidden />
    </IconKey>
  )
}

export function RowActs({
  onAdopt,
  onTry,
  onCopy,
  onRemove,
}: {
  /** makes what it came to what it should; left out where it already is */
  readonly onAdopt?: (() => void) | undefined
  readonly onTry: () => void
  /** left out where there may be no more of them */
  readonly onCopy?: (() => void) | undefined
  readonly onRemove?: (() => void) | undefined
}) {
  return (
    <span {...stylex.props(styles.acts)}>
      {onAdopt !== undefined && (
        <IconKey
          label={m.examples_adopt()}
          data-testid="formula-example-adopt"
          onClick={onAdopt}
          xstyle={styles.adopt}
        >
          <CheckCheckIcon size={16} strokeWidth={2.2} aria-hidden />
        </IconKey>
      )}
      <IconKey
        label={m.editor_loadIntoTry()}
        data-testid="formula-example-try"
        onClick={onTry}
        xstyle={[styles.key, styles.first]}
      >
        <ArrowRightToLineIcon size={15} aria-hidden />
      </IconKey>
      {onCopy !== undefined && (
        <IconKey
          label={m.editor_copyTest()}
          data-testid="formula-example-copy"
          onClick={onCopy}
          xstyle={styles.key}
        >
          <CopyIcon size={15} aria-hidden />
        </IconKey>
      )}
      {onRemove !== undefined && (
        <RemoveKey
          label={m.editor_removeTest()}
          testId="formula-example-remove"
          onRemove={onRemove}
        />
      )}
    </span>
  )
}
