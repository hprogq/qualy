'use client'

import * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import { Popover as MPopover, type PopoverProps as MPopoverProps } from '@mantine/core'
import { useMergedRef } from '@mantine/hooks'

import { tokens } from '../theme/tokens.stylex.ts'
import { dropIn } from '../lib/overlay-motion.ts'
import { panel } from '../lib/panel.ts'
import { useFocusBack } from '../lib/use-focus-back.ts'
import { seatOf } from '../lib/xstyle.ts'

// The Qualy popover keeps its compound shape over the widget library's own
// Target/Dropdown model, which is close enough that the adapter is mostly
// renaming. Two deliberate mechanisms, both from the library's documented
// vocabulary:
//
// - `trapFocus`: focus moves into the dropdown while it is open, so Escape
//   fires from inside it.
// - `data-mantine-stop-propagation`: worn by the dropdown always and by the
//   trigger while open. A modal underneath listens for Escape on window and
//   ignores events from marked elements - this is what makes Escape peel
//   one layer at a time instead of closing everything at once.

// The dropdown's measure is a prop, not a compiled style: the widget writes
// the dropdown's width as an inline style, which outranks every class on the
// element. A width stated in a caller's xstyle was silently dropped and the
// panel shrank to whatever it happened to contain.
const styles = stylex.create({
  // The anchored panels' material (lib/panel.ts), a step lighter than a
  // dialog's, laid out as a column of blocks. The widget's own border,
  // radius and shadow are stated away by the material rather than left to
  // show through.
  content: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: 14,
    // size and leading travel together, as the utility this replaces did
    fontSize: 13,
    lineHeight: '1.25rem',
    outlineStyle: 'none',
  },
  header: {
    display: 'flex',
    flexDirection: 'column',
    gap: 2,
    fontSize: 13,
  },
  title: {
    fontSize: 14,
    lineHeight: '1.25rem',
    fontWeight: 600,
  },
  description: {
    color: tokens.mutedForeground,
  },
})

interface PopoverState {
  opened: boolean
  /** with a controlled root the library's target does not toggle on click;
      the trigger wires it through here instead */
  controlled: boolean
  toggle: () => void
  /** what the panel was opened from, and the panel itself while it is up */
  trigger: React.RefObject<HTMLElement | null>
  panel: React.RefObject<HTMLDivElement | null>
}
const PopoverCtx = React.createContext<PopoverState>({
  opened: false,
  controlled: false,
  toggle: () => {},
  trigger: { current: null },
  panel: { current: null },
})

const positionOf = (side: string, align: string) =>
  (align === 'center' ? side : `${side}-${align}`) as NonNullable<MPopoverProps['position']>

interface ContentDecl {
  'aria-label'?: string
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
  className?: string
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'right' | 'bottom' | 'left'
  sideOffset?: number
  /** how wide the panel is; `'target'` matches the trigger it opened from */
  width?: number | string
  /** Constrain a scrollable panel to the space available beside its anchor. */
  fitViewport?: boolean
}

function Popover({
  open,
  defaultOpen,
  onOpenChange,
  trapFocus = true,
  children,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  /**
   * Whether focus moves into the panel when it opens. Off for a panel that
   * opens under a resting pointer: a preview must not pull focus away from
   * wherever the reader was typing.
   */
  trapFocus?: boolean
  children?: React.ReactNode
}) {
  // uncontrolled state stays the library's; the adapter mirrors it so the
  // trigger knows when to wear the stop-propagation mark
  const [inner, setInner] = React.useState(defaultOpen ?? false)
  const opened = open ?? inner
  const observe = (next: boolean) => {
    setInner(next)
    onOpenChange?.(next)
  }
  // position lives on the Content in the established API but on the root
  // here; read the direct declaration before rendering
  let decl: ContentDecl = {}
  React.Children.forEach(children, (child) => {
    if (React.isValidElement(child) && child.type === PopoverContent) {
      decl = child.props as ContentDecl
    }
  })
  const side = decl.side ?? 'bottom'
  const align = decl.align ?? 'center'
  const controlled = open !== undefined
  const trigger = React.useRef<HTMLElement>(null)
  const shown = React.useRef<HTMLDivElement>(null)
  // a panel that never took the focus has none to give back
  useFocusBack(opened && trapFocus, trigger, shown)
  return (
    <MPopover
      withinPortal
      trapFocus={trapFocus}
      // see lib/use-focus-back.ts
      returnFocus={false}
      // parity with the previous substrate: the dropdown stays visible even
      // if the trigger leaves the viewport (hideDetached would blank it)
      hideDetached={false}
      // withRoles would overwrite the trigger's own id, severing any
      // label-for association a form built; the adapter wears the aria
      // state itself instead
      withRoles={false}
      position={positionOf(side, align)}
      width={decl.width ?? 288}
      offset={decl.sideOffset ?? 4}
      {...(decl.fitViewport
        ? { middlewares: { flip: true, shift: true, size: { padding: 12 } } }
        : {})}
      // an anchored surface travels a little out of its trigger, on
      // whichever side the placement landed (lib/overlay-motion.ts)
      transitionProps={dropIn}
      {...(defaultOpen === undefined ? {} : { defaultOpened: defaultOpen })}
      {...(controlled ? { opened: open } : {})}
      onChange={observe}
    >
      <PopoverCtx
        value={{ opened, controlled, toggle: () => observe(!opened), trigger, panel: shown }}
      >
        {children}
      </PopoverCtx>
    </MPopover>
  )
}

function PopoverTrigger({
  asChild = false,
  children,
  ...props
}: React.ComponentProps<'button'> & { asChild?: boolean }) {
  const { opened, controlled, toggle, trigger } = React.use(PopoverCtx)
  const child = asChild ? (
    (React.Children.only(children) as React.ReactElement<Record<string, unknown>>)
  ) : (
    <button type="button" data-slot="popover-trigger" {...props}>
      {children}
    </button>
  )
  const seen = useMergedRef(trigger, child.props['ref'] as React.Ref<HTMLElement> | undefined)
  const childOnClick = child.props.onClick as React.MouseEventHandler | undefined
  const extra: Record<string, unknown> = {
    ref: seen,
    'data-state': opened ? 'open' : 'closed',
    'aria-haspopup': 'dialog',
    'aria-expanded': opened,
    // while open, Escape may fire from the trigger (focus returns there
    // when the dropdown closes); the mark keeps a modal underneath out
    ...(opened ? { 'data-mantine-stop-propagation': 'true' } : {}),
    // the library's target only toggles on click for uncontrolled roots;
    // a controlled one gets the same behavior wired here
    ...(controlled
      ? {
          onClick: (event: React.MouseEvent) => {
            childOnClick?.(event)
            toggle()
          },
        }
      : {}),
  }
  return <MPopover.Target>{React.cloneElement(child, extra)}</MPopover.Target>
}

function PopoverContent({
  className,
  xstyle,
  children,
  'aria-label': label,
}: ContentDecl & { children?: React.ReactNode }) {
  const { panel: shown } = React.use(PopoverCtx)
  return (
    <MPopover.Dropdown
      ref={shown}
      data-slot="popover-content"
      data-mantine-stop-propagation="true"
      // presses inside this layer belong to it: a menu or popover BENEATH
      // listens for outside presses on mousedown, and a portal makes this
      // list "outside" - without the stop, holding the mouse on an option
      // unmounted everything under the cursor before the click could land
      onMouseDown={(event) => event.stopPropagation()}
      onTouchStart={(event) => event.stopPropagation()}
      // withRoles={false} on the root also dropped these two; the trap
      // needs a focusable dropdown for Escape to fire from inside it
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      {...seatOf(stylex.props(panel.material, styles.content, xstyle), className)}
    >
      {children}
    </MPopover.Dropdown>
  )
}

function PopoverHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="popover-header"
      {...props}
      {...seatOf(stylex.props(styles.header), className)}
    />
  )
}

function PopoverTitle({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <div data-slot="popover-title" {...props} {...seatOf(stylex.props(styles.title), className)} />
  )
}

function PopoverDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      data-slot="popover-description"
      {...props}
      {...seatOf(stylex.props(styles.description), className)}
    />
  )
}

export { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger }
