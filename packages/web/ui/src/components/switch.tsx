'use client'

import * as React from 'react'
import { Switch as MSwitch } from '@mantine/core'
import * as stylex from '@stylexjs/stylex'

// Something that is on or off, and changes the moment it is pressed. A
// choice that only counts once a form is saved is a checkbox.
//
// Underneath is a real input with the switch role, so Space and a label's
// click are the native ones. The track has no words of its own and is a label
// itself, the nearest one there is: the caller names it with `aria-label`,
// whether or not a label stands around it for the press.

const styles = stylex.create({
  // the press reaches past the track, which alone is too thin for a thumb
  body: { position: 'relative', alignItems: 'center', paddingBlock: 11, paddingInline: 7 },
  // The widget folds its input away to nothing and leaves the press to the
  // track's label. Laid over the whole of it instead, the control itself is
  // what is pressed, wherever that lands.
  input: {
    position: 'absolute',
    inset: 0,
    zIndex: 1,
    width: '100%',
    height: '100%',
    margin: 0,
    opacity: 0,
    cursor: { default: 'pointer', ':disabled': 'not-allowed' },
  },
})

export interface SwitchProps extends Omit<
  React.ComponentProps<'input'>,
  'checked' | 'defaultChecked' | 'onChange' | 'size' | 'type' | 'color'
> {
  checked: boolean
  onCheckedChange?: (checked: boolean) => void
}

// The knob of one that is on is what is written on the primary colour, which is
// light in one scheme and dark in the other: white on the paper of the dark
// scheme it would not be seen.
//
// Held still, it says which way it stands: the same colours, faded, where the
// widget's own disabled ones make on and off one blank shape.
const looks = (checked: boolean, held: boolean) => ({
  track: held
    ? {
        opacity: 0.45,
        ['--switch-bg' as string]: checked
          ? 'var(--q-primary)'
          : 'color-mix(in oklab, var(--q-foreground) 26%, transparent)',
      }
    : {},
  thumb: checked
    ? { ['--switch-thumb-bg' as string]: 'var(--q-primary-foreground)' }
    : held
      ? { ['--switch-thumb-bg' as string]: 'var(--q-surface)' }
      : {},
})

function Switch({ checked, onCheckedChange, ...props }: SwitchProps) {
  return (
    <MSwitch
      data-slot="switch"
      checked={checked}
      onChange={(event) => onCheckedChange?.(event.currentTarget.checked)}
      readOnly={onCheckedChange === undefined}
      color="var(--q-primary)"
      size="sm"
      withThumbIndicator={false}
      classNames={{
        body: stylex.props(styles.body).className ?? '',
        input: stylex.props(styles.input).className ?? '',
      }}
      styles={looks(checked, props.disabled === true)}
      {...props}
    />
  )
}

export { Switch }
