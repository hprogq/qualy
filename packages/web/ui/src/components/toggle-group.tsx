'use client'

import * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import { SegmentedControl } from '@mantine/core'

import { breakpoints } from '../theme/breakpoints.stylex.ts'
import { tokens } from '../theme/tokens.stylex.ts'
import { VisuallyHidden } from '../lib/visually-hidden.tsx'
import { seatOf } from '../lib/xstyle.ts'

// A choice between a few values, drawn as one unbroken run with a thumb
// under the chosen one.
//
// The widget takes its options as data; this takes them as children,
// because a screen writes a list of options far more legibly as elements -
// each with its own condition, count or icon - than as an array literal
// halfway up the file. The children are read, never rendered: an item is a
// declaration, and the widget draws the control.
//
// For a set that has to WRAP - a batch may configure ten reject reasons -
// use ChipGroup instead. A segmented control is a single run by definition.

const styles = stylex.create({
  // The widget's stock ground and thumb come from its own grey ramp, which
  // carries a blue cast the product's zero-chroma palette forbids.
  ground: {
    backgroundColor: tokens.surfaceMuted,
  },
  // the sliding thumb passes the pointer through to the option under it
  thumb: {
    backgroundColor: tokens.background,
    boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.08)',
    pointerEvents: 'none',
  },
  option: {
    fontFamily: 'inherit',
    color: { default: tokens.mutedForeground, ':is([data-active])': tokens.foreground },
  },
  // the run is 4px taller than its options at either edge
  touch: {
    display: 'grid',
    minHeight: { default: null, [breakpoints.phone]: 36 },
    placeItems: 'center',
    paddingBlock: { default: null, [breakpoints.phone]: 0 },
  },
  // twenty-eight in all, which a line of a table has room for
  lineGround: { padding: 2 },
  line: { height: 24, paddingBlock: 0, lineHeight: '24px' },
  // the control is the input's containing block, so each hit area covers
  // its own option rather than the whole run
  seat: {
    position: 'relative',
  },
  // The widget hides each radio as a zero-sized box and lets the label do
  // the clicking. That works for a pointer, but it leaves the control that
  // ANSWERS to the radio role unreachable - anything driving the page by
  // role finds a radio it cannot press. The input keeps its own hit area,
  // over its option, invisible.
  hit: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    width: '100%',
    height: '100%',
    margin: 0,
    cursor: 'pointer',
    opacity: 0,
    // above the widget's own label, which is painted over the input
    zIndex: 3,
  },
})

interface ItemProps {
  value: string
  disabled?: boolean
  children: React.ReactNode
  /** what an option is called that only draws a picture */
  'aria-label'?: string
}

/** one option of a ToggleGroup; a declaration, read by the group */
function ToggleGroupItem(_props: ItemProps): React.ReactNode {
  return null
}

function ToggleGroup({
  className,
  style,
  xstyle,
  value,
  onValueChange,
  orientation = 'horizontal',
  fill = false,
  shape = 'pill',
  size = 'sm',
  disabled,
  children,
  ...rest
}: {
  /** the option chosen; a value none of the options has leaves the thumb away, for a choice not made yet */
  value: string
  onValueChange: (value: string) => void
  orientation?: 'horizontal' | 'vertical'
  /**
   * `xs` for a control beside others that are small; `line`, lower still, for
   * one in a line of a table or a head; `touch` is as tall as a thumb needs on
   * a phone
   */
  size?: 'xs' | 'line' | 'sm' | 'touch'
  /** stretch across the row instead of hugging the options */
  fill?: boolean
  /** `field`: with a field's corners, standing among fields */
  shape?: 'pill' | 'field'
  disabled?: boolean
  children: React.ReactNode
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
  /** legacy interop hatch */
  className?: string
  style?: React.CSSProperties
  'aria-label'?: string
}) {
  const data = React.useMemo(() => {
    const options: { value: string; label: React.ReactNode; disabled?: boolean }[] = []
    React.Children.forEach(children, (child) => {
      if (!React.isValidElement<ItemProps>(child)) return
      const { value: optionValue, children: drawn, disabled: off, 'aria-label': name } = child.props
      // the widget calls an option by the words in it, and has no other seat for a name
      const label =
        name === undefined ? (
          drawn
        ) : (
          <>
            {drawn}
            <VisuallyHidden>{name}</VisuallyHidden>
          </>
        )
      options.push({ value: optionValue, label, ...(off === true ? { disabled: true } : {}) })
    })
    return options
  }, [children])

  return (
    <SegmentedControl
      data-slot="toggle-group"
      data={data}
      value={value}
      onChange={onValueChange}
      orientation={orientation}
      fullWidth={fill}
      disabled={disabled}
      size={size === 'touch' ? 'sm' : size === 'line' ? 'xs' : size}
      radius={shape === 'pill' ? 'xl' : 8}
      withItemsBorders={false}
      // The selected label's server-painted thumb uses these same variables
      // until Mantine measures and takes it over with its floating indicator.
      vars={() => ({
        root: {
          '--sc-color': tokens.background,
          '--sc-shadow': '0 1px 2px 0 rgb(0 0 0 / 0.08)',
          ...(size === 'line' ? { '--sc-padding': '0 10px', '--sc-font-size': '12.5px' } : {}),
        },
      })}
      classNames={{
        root: stylex.props(styles.ground, size === 'line' && styles.lineGround).className,
        indicator: stylex.props(styles.thumb).className,
        control: stylex.props(styles.seat).className,
        label: stylex.props(
          styles.option,
          size === 'touch' && styles.touch,
          size === 'line' && styles.line,
        ).className,
        input: stylex.props(styles.hit).className,
      }}
      {...rest}
      {...seatOf(stylex.props(xstyle), className, style)}
    />
  )
}

export { ToggleGroup, ToggleGroupItem }
