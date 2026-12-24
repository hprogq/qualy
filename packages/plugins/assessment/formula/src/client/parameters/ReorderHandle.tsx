import * as stylex from '@stylexjs/stylex'
import type { ComponentProps } from 'react'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { GripVerticalIcon } from 'lucide-react'
import * as m from '#messages'

const styles = stylex.create({
  handle: {
    display: 'inline-flex',
    flexShrink: 0,
    width: 20,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    borderRadius: 5,
    padding: 0,
    backgroundColor: 'transparent',
    color: {
      default: `color-mix(in oklab, ${tokens.mutedForeground} 55%, transparent)`,
      ':hover': tokens.foreground,
    },
    cursor: { default: 'grab', ':active': 'grabbing' },
    touchAction: 'none',
  },
})

/** what a row is held by; see `use-reorder.ts` */
export function ReorderHandle({ name, ...rest }: { name: string } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-label={m.parameter_reorder({ name })}
      title={m.parameter_reorder({ name })}
      {...rest}
      {...stylex.props(styles.handle)}
    >
      <GripVerticalIcon size={13} aria-hidden />
    </button>
  )
}
