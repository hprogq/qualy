'use client'

import * as React from 'react'
import { Menu as MMenu } from '@mantine/core'
import { useMergedRef } from '@mantine/hooks'

import clsx from 'clsx'
import * as stylex from '@stylexjs/stylex'

import { tokens } from '../theme/tokens.stylex.ts'
import { dropInOnInsert, dropOutOnly } from '../lib/overlay-motion.ts'
import { panel } from '../lib/panel.ts'
import { focusBack } from '../lib/focus-back.ts'
import { useFocusBack } from '../lib/use-focus-back.ts'
import { seatOf } from '../lib/xstyle.ts'
import { CheckIcon, ChevronRightIcon } from 'lucide-react'

// The Qualy dropdown menu keeps its compound shape over the widget menu,
// which shares the model almost part for part. Escape layering: while the
// menu is open, an Escape answered here must not also reach the window
// listener a modal underneath uses - the dropdown stops its propagation
// after the menu has handled it, so each press peels exactly one layer.

// A menu costs nothing until somebody reaches for it. The widget's menu is
// a popover with its own floating layer, listeners and timers, and a list
// that gives every row a menu paid for all of them on every render - on the
// structure page, most of the time a render of the tree took. Until its
// first press the trigger is the bare button; the press mounts the widget
// already open, and from then on the widget owns it as before.

interface MenuState {
  /** whether the widget is mounted: once pressed, it stays */
  readonly armed: boolean
  readonly opened: boolean
  /** the first press: mount the widget, open */
  readonly arm: () => void
  /** what the list was opened from */
  readonly trigger: React.RefObject<HTMLElement | null>
  /** the list itself, while it is up */
  readonly list: React.RefObject<HTMLDivElement | null>
}

const MenuCtx = React.createContext<MenuState>({
  armed: true,
  opened: false,
  arm: () => {},
  trigger: { current: null },
  list: { current: null },
})

/** the focus back on the trigger, for what an action does from there on */
const useBackAtTrigger = () => {
  const { trigger } = React.use(MenuCtx)
  // before the action and not after it: a dialog it opens remembers this as
  // the place to come back to, and a field it goes to keeps the focus
  return () => focusBack(trigger.current)
}

function DropdownMenu({
  open,
  defaultOpen,
  onOpenChange,
  align = 'start',
  width,
  children,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /** which edge of its trigger the list keeps to, as far as the window lets it */
  align?: 'start' | 'end'
  /** in pixels; as wide as its longest row otherwise */
  width?: number
  children?: React.ReactNode
}) {
  const [inner, setInner] = React.useState(defaultOpen ?? false)
  const opened = open ?? inner
  const [armed, setArmed] = React.useState(opened)
  // opened from outside before anybody pressed it
  if (opened && !armed) setArmed(true)
  const change = (next: boolean) => {
    setInner(next)
    onOpenChange?.(next)
  }
  const trigger = React.useRef<HTMLElement>(null)
  const list = React.useRef<HTMLDivElement>(null)
  useFocusBack(opened, trigger, list)
  const state: MenuState = {
    armed,
    opened,
    arm: () => {
      setArmed(true)
      change(true)
    },
    trigger,
    list,
  }
  if (!armed) return <MenuCtx value={state}>{children}</MenuCtx>
  return (
    <MMenu
      withinPortal
      offset={4}
      // parity with the previous substrate: the dropdown stays visible even
      // if the trigger leaves the viewport (hideDetached would blank it)
      hideDetached={false}
      // mounted open on its first press, so it enters by keyframe rather
      // than by the widget's transition, which would skip that first time
      transitionProps={dropOutOnly}
      // see lib/use-focus-back.ts
      returnFocus={false}
      opened={opened}
      onOpen={() => change(true)}
      onClose={() => change(false)}
      position={`bottom-${align}`}
      {...(width === undefined ? {} : { width })}
    >
      <MenuCtx value={state}>{children}</MenuCtx>
    </MMenu>
  )
}

function DropdownMenuTrigger({
  asChild = false,
  children,
  ...props
}: React.ComponentProps<'button'> & { asChild?: boolean }) {
  const { armed, opened, arm, trigger } = React.use(MenuCtx)
  const child = asChild ? (
    (React.Children.only(children) as React.ReactElement<Record<string, unknown>>)
  ) : (
    <button type="button" data-slot="dropdown-menu-trigger" {...props}>
      {children}
    </button>
  )
  const seen = useMergedRef(trigger, child.props['ref'] as React.Ref<HTMLElement> | undefined)
  if (!armed) {
    const own = child.props['onClick'] as ((event: React.MouseEvent) => void) | undefined
    return React.cloneElement(child, {
      'data-state': 'closed',
      'aria-haspopup': 'menu',
      'aria-expanded': false,
      onClick: (event: React.MouseEvent) => {
        own?.(event)
        if (!event.defaultPrevented) arm()
      },
    } as Record<string, unknown>)
  }
  // the previous substrate said open on the trigger with data-state; kept,
  // because trigger styling keys on it
  return (
    <MMenu.Target>
      {React.cloneElement(child, {
        'data-state': opened ? 'open' : 'closed',
        ref: seen,
      } as Record<string, unknown>)}
    </MMenu.Target>
  )
}

function DropdownMenuContent({
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
  sideOffset?: number
}) {
  const { armed, opened, list } = React.use(MenuCtx)
  const { align: _align, side: _side, sideOffset: _sideOffset, ...rest } = props
  if (!armed) return null
  return (
    <MMenu.Dropdown
      ref={list}
      data-slot="dropdown-menu-content"
      // presses inside this layer belong to it: a menu or popover BENEATH
      // listens for outside presses on mousedown, and a portal makes this
      // list "outside" - without the stop, holding the mouse on an option
      // unmounted everything under the cursor before the click could land
      onMouseDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      // while open, the Escape the menu answers stops here instead of
      // travelling on to a modal's window listener underneath
      onKeyDown={(event) => {
        if (event.key === 'Escape' && opened) event.stopPropagation()
      }}
      {...rest}
      {...seatOf(stylex.props(panel.material, dropInOnInsert.entrance, styles.content), className)}
    >
      {children}
    </MMenu.Dropdown>
  )
}

// Which row is active is the widget's to say: it grounds a row under the
// pointer, under keyboard focus and under its own data-menu-active mark, and
// it reads that ground from --menu-item-hover. The product states the
// colour through that variable and leaves the states to the widget. (The
// rows used to answer to a data-hovered mark the widget stopped writing, so
// they wore the widget's own grey ramp instead, and a row that removes
// something never took its own tint.)
//
// The row's own look is stated here. What a caller puts INSIDE a row - an
// icon, a second line of muted text - is reached by relation in theme.css,
// which a compiled style cannot do.
const styles = stylex.create({
  content: {
    minWidth: '12rem',
    overflowX: 'hidden',
    overflowY: 'auto',
    padding: 4,
  },
  subContent: {
    minWidth: '9rem',
    overflow: 'hidden',
    padding: 4,
  },
  // What a caller writes inside a row - an icon and its words - is wrapped by
  // the widget in a label element of its own, so the row's flex never reaches
  // it and an icon lands above the words. The wrapper is what has to be the
  // line, and this is the seat the widget offers for saying so.
  itemLabel: { display: 'flex', minWidth: 0, alignItems: 'center', gap: 10 },
  item: {
    position: 'relative',
    display: 'flex',
    width: '100%',
    cursor: 'default',
    alignItems: 'center',
    gap: 10,
    borderRadius: tokens.radiusMd,
    paddingInline: 10,
    paddingBlock: 7,
    fontSize: 14,
    lineHeight: '1.25rem',
    outlineStyle: 'none',
    userSelect: 'none',
    '--menu-item-hover': tokens.hoverSurface,
    pointerEvents: { default: null, '[data-disabled]': 'none' },
    opacity: { default: null, '[data-disabled]': 0.5 },
  },
  // a row that removes something says so in its own ink, and answers the
  // pointer in its own tint rather than in the wash
  itemDestructive: {
    color: tokens.danger,
    '--menu-item-hover': tokens.dangerSurface,
  },
  // room for the indicator column, kept whether or not this row has one
  // Restating the resting value rather than leaving it null: styles compose
  // by property, so `default: null` here does not leave an earlier padding
  // standing - it leaves the property unset. It happens to land on the same
  // twelve pixels through the shorthand above, which is exactly the kind of
  // coincidence that stops being one when somebody changes a number.
  inset: {
    paddingLeft: { default: 12, '[data-inset]': 38 },
  },
  ticked: {
    paddingBlock: 8,
    paddingRight: 32,
    paddingLeft: 12,
  },
  indicator: {
    pointerEvents: 'none',
    position: 'absolute',
    right: 8,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    paddingInline: 12,
    paddingBlock: 10,
    fontSize: 12,
    lineHeight: '1rem',
    color: tokens.mutedForeground,
    paddingLeft: { default: null, '[data-inset]': 38 },
  },
  separator: {
    marginInline: -4,
    marginBlock: 4,
    borderColor: `color-mix(in oklab, ${tokens.border} 50%, transparent)`,
  },
  shortcut: {
    marginLeft: 'auto',
    fontSize: 12,
    lineHeight: '1rem',
    letterSpacing: '0.1em',
    color: tokens.mutedForeground,
  },
  subTriggerGap: {
    gap: 8,
  },
  trailing: {
    marginLeft: 'auto',
  },
})

function DropdownMenuItem({
  className,
  inset,
  variant = 'default',
  onSelect,
  disabled,
  ...props
}: React.ComponentProps<'button'> & {
  inset?: boolean
  variant?: 'default' | 'destructive'
  onSelect?: () => void
}) {
  const backAtTrigger = useBackAtTrigger()
  return (
    <MMenu.Item
      data-slot="dropdown-menu-item"
      data-inset={inset}
      data-variant={variant}
      classNames={{ itemLabel: stylex.props(styles.itemLabel).className }}
      {...(disabled === undefined ? {} : { disabled })}
      {...(onSelect === undefined
        ? {}
        : {
            onClick: () => {
              backAtTrigger()
              onSelect()
            },
          })}
      {...props}
      className={clsx(
        stylex.props(styles.item, variant === 'destructive' && styles.itemDestructive, styles.inset)
          .className,
        className,
      )}
    />
  )
}

function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  inset,
  onCheckedChange,
  disabled,
  ...props
}: React.ComponentProps<'button'> & {
  inset?: boolean
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
}) {
  return (
    <MMenu.Item
      role="menuitemcheckbox"
      aria-checked={checked === true}
      data-slot="dropdown-menu-checkbox-item"
      data-inset={inset}
      classNames={{ itemLabel: stylex.props(styles.itemLabel).className }}
      closeMenuOnClick={false}
      {...(disabled === undefined ? {} : { disabled })}
      onClick={() => onCheckedChange?.(!(checked === true))}
      {...props}
      className={clsx(stylex.props(styles.item, styles.ticked, styles.inset).className, className)}
    >
      <span {...stylex.props(styles.indicator)} data-slot="dropdown-menu-checkbox-item-indicator">
        {checked === true && <CheckIcon />}
      </span>
      {children}
    </MMenu.Item>
  )
}

const RadioCtx = React.createContext<{
  value: string | null
  onValueChange?: (value: string) => void
}>({ value: null })

function DropdownMenuRadioGroup({
  value,
  onValueChange,
  children,
}: {
  value?: string
  onValueChange?: (value: string) => void
  children?: React.ReactNode
}) {
  return (
    <div role="group" data-slot="dropdown-menu-radio-group">
      <RadioCtx
        value={{ value: value ?? null, ...(onValueChange === undefined ? {} : { onValueChange }) }}
      >
        {children}
      </RadioCtx>
    </div>
  )
}

function DropdownMenuRadioItem({
  className,
  children,
  inset,
  value,
  disabled,
  ...props
}: React.ComponentProps<'button'> & {
  inset?: boolean
  value: string
}) {
  const group = React.use(RadioCtx)
  const backAtTrigger = useBackAtTrigger()
  const checked = group.value === value
  return (
    <MMenu.Item
      role="menuitemradio"
      aria-checked={checked}
      data-slot="dropdown-menu-radio-item"
      data-inset={inset}
      classNames={{ itemLabel: stylex.props(styles.itemLabel).className }}
      {...(disabled === undefined ? {} : { disabled })}
      onClick={() => {
        backAtTrigger()
        group.onValueChange?.(value)
      }}
      {...props}
      className={clsx(stylex.props(styles.item, styles.ticked, styles.inset).className, className)}
    >
      <span {...stylex.props(styles.indicator)} data-slot="dropdown-menu-radio-item-indicator">
        {checked && <CheckIcon />}
      </span>
      {children}
    </MMenu.Item>
  )
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<'div'> & { inset?: boolean }) {
  return (
    <MMenu.Label
      data-slot="dropdown-menu-label"
      data-inset={inset}
      {...props}
      className={clsx(stylex.props(styles.label).className, className)}
    />
  )
}

function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <MMenu.Divider
      data-slot="dropdown-menu-separator"
      {...props}
      className={clsx(stylex.props(styles.separator).className, className)}
    />
  )
}

function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      {...props}
      {...seatOf(stylex.props(styles.shortcut), className)}
    />
  )
}

function DropdownMenuGroup({ children }: { children?: React.ReactNode }) {
  return (
    <div role="group" data-slot="dropdown-menu-group">
      {children}
    </div>
  )
}

function DropdownMenuSub({ children }: { children?: React.ReactNode }) {
  return (
    <MMenu.Sub offset={6} position="right-start">
      {children}
    </MMenu.Sub>
  )
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
}: React.ComponentProps<'button'> & { inset?: boolean }) {
  return (
    <MMenu.Sub.Target>
      <MMenu.Sub.Item
        data-slot="dropdown-menu-sub-trigger"
        data-inset={inset}
        className={clsx(
          stylex.props(styles.item, styles.subTriggerGap, styles.inset).className,
          className,
        )}
        rightSection={<ChevronRightIcon {...stylex.props(styles.trailing)} />}
      >
        {children}
      </MMenu.Sub.Item>
    </MMenu.Sub.Target>
  )
}

function DropdownMenuSubContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <MMenu.Sub.Dropdown
      data-slot="dropdown-menu-sub-content"
      {...props}
      className={clsx(stylex.props(panel.material, styles.subContent).className, className)}
    />
  )
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
}
