import { type ReactNode, useState } from 'react'
import * as stylex from '@stylexjs/stylex'
import { LayoutPanelLeftIcon, ListIcon, PlusIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { Tooltip, TooltipContent, TooltipTrigger } from '@qualy/ui/tooltip'
import { usePageTitle } from '@qualy/web-runtime'
import { fetchTable, withTable } from './the-table.ts'
import { chooseView, type RoundsView } from './view.ts'
import * as m from '#messages'

// The head of the page: what it is called, the two ways to look at it, and
// what may be done with all of it.

const styles = stylex.create({
  head: {
    position: 'relative',
    zIndex: 2,
    display: 'flex',
    boxSizing: 'border-box',
    minHeight: 54,
    flexShrink: 0,
    alignItems: 'center',
    gap: 8,
    paddingBlockStart: 18,
    paddingInline: 28,
  },
  title: {
    flexShrink: 0,
    margin: 0,
    fontSize: 22,
    lineHeight: '36px',
    fontWeight: 600,
    letterSpacing: '-0.015em',
  },
  tools: { display: 'flex', marginInlineStart: 'auto', alignItems: 'center', gap: 8 },
  ways: {
    display: 'flex',
    marginInlineStart: 6,
    padding: 2,
    borderRadius: 10,
    backgroundColor: tokens.surfaceMuted,
  },
  way: {
    display: 'grid',
    width: 34,
    height: 28,
    placeItems: 'center',
    padding: 0,
    borderWidth: 0,
    borderRadius: 8,
    color: { default: tokens.mutedForeground, ':hover': tokens.foreground },
    backgroundColor: 'transparent',
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
    transitionProperty: 'color',
    transitionDuration: '120ms',
    cursor: 'pointer',
  },
  chosen: {
    color: tokens.foreground,
    backgroundColor: tokens.surfaceElevated,
    boxShadow: { default: tokens.elevation1, ':focus-visible': `0 0 0 2px ${tokens.focusRing}` },
  },
  glyph: { width: 16, height: 16 },
})

/** one round before the others, or a table of them all */
export function ViewSwitch({
  view,
  onView,
}: {
  view: RoundsView
  /** what the address says of the other has to go with it */
  onView: (view: RoundsView) => void
}) {
  const ways = [
    ['front', m.rounds_viewFront(), LayoutPanelLeftIcon],
    ['list', m.rounds_viewList(), ListIcon],
  ] as const
  // a press is answered at once, whatever the other view still has to fetch, and
  // counts for as long as the view it was made in stands
  const [press, setPress] = useState({ on: view, way: view })
  if (press.on !== view) setPress({ on: view, way: view })
  const asked = press.on === view ? press.way : view
  return (
    <div role="group" aria-label={m.rounds_view()} {...stylex.props(styles.ways)}>
      {ways.map(([way, name, Glyph]) => (
        <Tooltip key={way}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label={name}
              aria-pressed={asked === way}
              data-view={way}
              // a moment before it is asked for
              onPointerEnter={() => void fetchTable()}
              onFocus={() => void fetchTable()}
              onClick={() => {
                setPress({ on: view, way })
                const change = () => {
                  chooseView(way)
                  onView(way)
                }
                if (way === 'list') withTable(change)
                else change()
              }}
              {...stylex.props(styles.way, asked === way && styles.chosen)}
            >
              <Glyph aria-hidden {...stylex.props(styles.glyph)} />
            </button>
          </TooltipTrigger>
          <TooltipContent>{name}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

export function RoundsHead({ ways, children }: { ways?: ReactNode; children?: ReactNode }) {
  const title = usePageTitle(m.batch_title())
  return (
    <header {...stylex.props(styles.head)}>
      <h1 ref={title} {...stylex.props(styles.title)}>
        {m.batch_title()}
      </h1>
      {ways}
      <div {...stylex.props(styles.tools)}>{children}</div>
    </header>
  )
}

/** the key for another round, before the page is there to make one */
export function NewKeyOutline() {
  return (
    <Button variant="outline" data-slot="new-outline">
      <PlusIcon aria-hidden />
      {m.batch_new()}
    </Button>
  )
}
