'use client'

import * as React from 'react'
import * as stylex from '@stylexjs/stylex'
import { Tabs as MTabs } from '@mantine/core'

import { tokens } from '../theme/tokens.stylex.ts'
import { breakpoints } from '../theme/breakpoints.stylex.ts'
import type { AheadHandlers } from '../hooks/use-ahead.ts'
import { useFaceFromTop } from '../hooks/use-hand-scroll.ts'
import { useSlidingMark } from '../hooks/use-sliding-mark.ts'
import { seatOf } from '../lib/xstyle.ts'

// A row of exclusive views under an underline. The behavior - roving
// focus, arrow keys, Home/End, the WAI-ARIA tablist contract - is the
// widget's, mounted with `variant="none"` so it brings no look of its own.
// The whole look is stated here: hover, focus and disabled as conditions
// on the style itself, and the selected view as an ordinary React
// comparison - the group knows which value is current, so no rule has to
// go looking for an attribute the widget stamped.
//
// View SWITCHERS - a segmented choice riding in a filter row - are not
// tabs; they are the `Segmented` control in @qualy/ui/screen.

/**
 * Two looks, one meaning.
 *
 * `line` is a row of views with the read one underlined: quiet, and right
 * when a tablist is the only thing on its line. `segmented` puts the same
 * views inside one bounded run with the read one raised out of the ground -
 * which is what a compact switcher needs, and the only thing that works when
 * two independent switchers sit side by side. Two underlined rows next to
 * each other read as ONE tablist with two things selected at once.
 *
 * Both are tabs: a tablist, tabs, aria-selected, arrow keys. The choice is
 * about the room the control sits in, never about what it means - a control
 * that picks a VALUE rather than a VIEW is a different component.
 */
export type TabsVariant = 'line' | 'segmented'

/** the value the group holds and the look it wears, read by every part */
const TabsCtx = React.createContext<{ value?: string; variant: TabsVariant }>({
  variant: 'line',
})

const styles = stylex.create({
  // A tablist is as wide as the views it names, never as wide as the room it
  // is in: sharing the row out equally pads the short names and crowds the
  // long ones into their own edges. It also never wraps - the widget's list
  // does by default, and a second row folded into a segmented run's fixed
  // height is crushed against the first. Where there is genuinely not enough
  // room the row scrolls, which keeps every name readable at its own width.
  list: {
    position: 'relative',
    isolation: 'isolate',
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'nowrap',
    maxWidth: '100%',
    overflowX: 'auto',
    overflowY: 'hidden',
    // the row scrolls by drag and by wheel; a bar inside a 36px control
    // would be most of the control
    scrollbarWidth: 'none',
  },
  // one bounded run: the ground holds the options together, which is what
  // tells a reader that two switchers on the same row are two questions.
  // 36px overall, because it stands in a filter row beside fields and
  // buttons and a row of controls only reads as a row when they agree.
  listSegmented: {
    // Smaller under a thumb. A switcher rides beside a page's own name, and
    // at the desk's 36px next to a 20px title on a 390px screen it read as
    // the louder of the two - and it pushed the band it sits in taller than
    // every other page's.
    // the same 30 from a tablet down, because that is the height the row a
    // page's name sits on keeps open for whatever rides beside it
    height: { default: 36, [breakpoints.phone]: 30, [breakpoints.tablet]: 30 },
    gap: 2,
    borderRadius: tokens.radiusMd,
    backgroundColor: tokens.surfaceMuted,
    padding: { default: 3, [breakpoints.phone]: 2, [breakpoints.tablet]: 2 },
  },
  trigger: {
    position: 'relative',
    display: 'inline-flex',
    // its own name's width, inside a row that scrolls rather than squeezes
    flexShrink: 0,
    // the product's control rhythm, so a tablist sitting in a row of fields
    // and buttons lines up with them
    height: 36,
    alignItems: 'center',
    gap: 6,
    borderRadius: tokens.radiusMd,
    paddingInline: 8,
    paddingBlock: 4,
    fontFamily: 'inherit',
    fontSize: 14,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    // 64%, not 60: over a segmented list's surface 60% read at 4.47:1, just
    // under WCAG AA's 4.5 for text this size (axe, on the review queue)
    color: {
      default: `color-mix(in oklab, ${tokens.foreground} 64%, transparent)`,
      ':hover': tokens.foreground,
    },
    outline: {
      default: null,
      ':focus-visible': 'none',
    },
    boxShadow: {
      default: null,
      ':focus-visible': `0 0 0 3px color-mix(in oklab, ${tokens.focusRing} 50%, transparent)`,
    },
    opacity: {
      default: null,
      ':disabled': 0.5,
    },
    pointerEvents: {
      default: null,
      ':disabled': 'none',
    },
    transitionProperty: 'color, box-shadow',
    transitionDuration: '150ms',
  },
  triggerReading: {
    color: tokens.foreground,
  },
  triggerSegmented: {
    // 30 inside the list's 3px padding: 36 again; 26 inside 2 on a phone
    height: { default: 30, [breakpoints.phone]: 26, [breakpoints.tablet]: 26 },
    borderRadius: `calc(${tokens.radiusMd} - 1px)`,
    paddingInline: { default: 10, [breakpoints.phone]: 9, [breakpoints.tablet]: 9 },
    paddingBlock: 0,
    fontSize: { default: 14, [breakpoints.phone]: 12.5, [breakpoints.tablet]: 12.5 },
    transitionProperty: 'color, background-color, box-shadow',
  },
  // raised out of the ground rather than underlined
  triggerSegmentedReading: {
    backgroundColor: tokens.background,
    boxShadow: '0 1px 2px 0 rgb(0 0 0 / 0.08)',
  },
  // The underline is an element of its own, drawn only under the view being
  // read. The adapter already knows which one that is, so nothing has to go
  // looking for an attribute the widget stamped.
  underline: {
    position: 'absolute',
    insetInline: 0,
    bottom: 0,
    height: 2,
    borderRadius: 2,
    backgroundColor: tokens.foreground,
  },
  content: {
    minWidth: 0,
    fontSize: 14,
    outline: 'none',
  },
})

type Seat = {
  /** the formal StyleX extension seat */
  xstyle?: stylex.StyleXStyles
  /** legacy interop hatch */
  className?: string
  style?: React.CSSProperties
}

function Tabs({
  className,
  style,
  xstyle,
  value,
  defaultValue,
  onValueChange,
  orientation = 'horizontal',
  variant = 'line',
  children,
}: Seat & {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  orientation?: 'horizontal' | 'vertical'
  /** which room this tablist sits in; see TabsVariant */
  variant?: TabsVariant
  children: React.ReactNode
}) {
  const held = React.useMemo(
    () => ({ value: value ?? defaultValue, variant }),
    [value, defaultValue, variant],
  )
  return (
    <MTabs
      data-slot="tabs"
      data-look={variant}
      variant="none"
      orientation={orientation}
      value={value}
      defaultValue={defaultValue}
      // deactivation is off, so the widget's null never fires in practice;
      // the product contract stays "a tab is always selected"
      onChange={(next) => {
        if (next !== null) onValueChange?.(next)
      }}
      {...seatOf(stylex.props(xstyle), className, style)}
    >
      <TabsCtx value={held}>{children}</TabsCtx>
    </MTabs>
  )
}

function TabsList({
  className,
  style,
  xstyle,
  children,
  ...rest
}: Seat & {
  children: React.ReactNode
  'aria-label'?: string
} & AheadHandlers) {
  const { value, variant } = React.use(TabsCtx)
  const list = React.useRef<HTMLDivElement>(null)
  useSlidingMark(list, variant === 'line' ? { mark: '[data-slot="tabs-line"]' } : {})
  useFaceFromTop(list, value)
  // A row with more views than it has room for shows the one that is read, and
  // some of the ones beside it: it may be opened at any of them by an address.
  const begun = React.useRef(false)
  React.useLayoutEffect(() => {
    const host = list.current
    const reading = host?.querySelector<HTMLElement>('[aria-selected="true"]')
    const again = begun.current
    begun.current = true
    if (host == null || reading == null || host.scrollWidth <= host.clientWidth) return
    const still = !again || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    host.scrollTo({
      left: reading.offsetLeft - (host.clientWidth - reading.offsetWidth) / 2,
      behavior: still ? 'instant' : 'smooth',
    })
  }, [value])
  return (
    <MTabs.List
      ref={list}
      data-slot="tabs-list"
      {...rest}
      {...seatOf(
        stylex.props(styles.list, variant === 'segmented' && styles.listSegmented, xstyle),
        className,
        style,
      )}
    >
      {children}
    </MTabs.List>
  )
}

function TabsTrigger({
  className,
  style,
  xstyle,
  labelXstyle,
  value,
  disabled,
  children,
  ...rest
}: Seat & {
  value: string
  disabled?: boolean
  children: React.ReactNode
  'aria-label'?: string
  'data-tab'?: string
  /** Style the widget's label wrapper when a caller needs bounded text. */
  labelXstyle?: stylex.StyleXStyles
}) {
  const { value: held, variant } = React.use(TabsCtx)
  const reading = held === value
  const segmented = variant === 'segmented'
  return (
    <MTabs.Tab
      data-slot="tabs-trigger"
      value={value}
      disabled={disabled}
      classNames={
        labelXstyle === undefined ? undefined : { tabLabel: stylex.props(labelXstyle).className }
      }
      {...rest}
      {...seatOf(
        stylex.props(
          styles.trigger,
          reading && styles.triggerReading,
          segmented && styles.triggerSegmented,
          segmented && reading && styles.triggerSegmentedReading,
          xstyle,
        ),
        className,
        style,
      )}
    >
      {children}
      {reading && !segmented && (
        <span aria-hidden data-slot="tabs-line" {...stylex.props(styles.underline)} />
      )}
    </MTabs.Tab>
  )
}

function TabsContent({
  className,
  style,
  xstyle,
  value,
  children,
}: Seat & { value: string; children: React.ReactNode }) {
  return (
    <MTabs.Panel
      data-slot="tabs-content"
      value={value}
      {...seatOf(stylex.props(styles.content, xstyle), className, style)}
    >
      {children}
    </MTabs.Panel>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
