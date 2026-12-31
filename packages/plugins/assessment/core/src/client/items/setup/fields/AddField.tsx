import { useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { PlusIcon } from 'lucide-react'
import { KIND_ICON } from '@qualy/ui/kind-icon'
import { Popover, PopoverContent, PopoverTrigger } from '@qualy/ui/popover'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { type FieldType } from '../../editor/draft/shape.ts'
import { TYPE_LABEL } from '../../editor/words.ts'
import * as m from '#messages'

const styles = stylex.create({
  adds: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    height: 48,
    alignItems: 'center',
    gap: 9,
    paddingInline: 20,
    borderWidth: 0,
    borderBlockStartWidth: 1,
    borderBlockStartStyle: 'solid',
    borderBlockStartColor: tokens.divider,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    textAlign: 'start',
    color: { default: tokens.surfaceMutedForeground, ':hover': tokens.foreground },
    backgroundColor: { default: 'transparent', ':hover': tokens.surfaceInset },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  round: { borderEndStartRadius: 18, borderEndEndRadius: 18 },
  sign: { width: 15, height: 15 },
  panel: { display: 'block', padding: 7 },
  kinds: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 },
  kind: {
    display: 'flex',
    minHeight: { default: 44, [breakpoints.phone]: 56 },
    alignItems: 'center',
    gap: { default: 10, [breakpoints.phone]: 12 },
    paddingInline: 8,
    borderWidth: 0,
    borderRadius: 11,
    fontFamily: 'inherit',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    textAlign: 'start',
    color: tokens.foreground,
    backgroundColor: { default: 'transparent', ':hover': tokens.hoverSurface },
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `inset 0 0 0 2px ${tokens.focusRing}` },
    cursor: 'pointer',
  },
  badge: {
    display: 'grid',
    width: { default: 30, [breakpoints.phone]: 36 },
    height: { default: 30, [breakpoints.phone]: 36 },
    flexShrink: 0,
    placeItems: 'center',
    borderRadius: 9,
    color: tokens.surfaceMutedForeground,
    backgroundColor: tokens.surfaceMuted,
  },
})

const TYPES: readonly { readonly type: FieldType; readonly name: () => string }[] = [
  { type: 'text', name: TYPE_LABEL.text },
  { type: 'decimal', name: m.items_typeNumber },
  { type: 'date', name: TYPE_LABEL.date },
  { type: 'choice', name: TYPE_LABEL.choice },
  { type: 'boolean', name: TYPE_LABEL.boolean },
  { type: 'attachment', name: TYPE_LABEL.attachment },
]

/** the kinds of field there are, each with its sign */
export function FieldKinds({ onPick }: { onPick: (type: FieldType) => void }) {
  return (
    <div data-testid="field-kinds" {...stylex.props(styles.kinds)}>
      {TYPES.map(({ type, name }) => {
        const Glyph = KIND_ICON[type]
        return (
          <button
            key={type}
            type="button"
            data-type={type}
            onClick={() => onPick(type)}
            {...stylex.props(styles.kind)}
          >
            <span aria-hidden {...stylex.props(styles.badge)}>
              <Glyph {...stylex.props(styles.sign)} />
            </span>
            {name()}
          </button>
        )
      })}
    </div>
  )
}

export function AddField({
  last,
  onAdd,
}: {
  /** nothing stands under it in its list */
  last: boolean
  onAdd: (type: FieldType, from: HTMLElement) => void
}) {
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState<HTMLElement | null>(null)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={setKey}
          type="button"
          data-testid="field-add"
          {...stylex.props(styles.adds, last && styles.round)}
        >
          <PlusIcon aria-hidden {...stylex.props(styles.sign)} />
          {m.items_formAdd()}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        width={268}
        aria-label={m.items_fieldType()}
        xstyle={styles.panel}
      >
        <FieldKinds
          onPick={(type) => {
            setOpen(false)
            if (key !== null) onAdd(type, key)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
