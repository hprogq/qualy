import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as stylex from '@stylexjs/stylex'
import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '@qualy/ui/button'
import { breakpoints } from '@qualy/ui/theme/breakpoints.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import type { ReviewBasisPage } from '../../../surfaces.ts'
import * as m from '#messages'

// One thing the claim is judged by with the tab to itself, and the way back
// to all of them, which stand where they were left.

const styles = stylex.create({
  page: { paddingBlockEnd: 20 },
  // the name and a search stay while the rest goes by under them
  top: {
    position: 'sticky',
    insetBlockStart: 0,
    zIndex: 2,
    marginInline: { default: -24, [breakpoints.phone]: 0 },
    paddingInline: { default: 24, [breakpoints.phone]: 0 },
    paddingBlockEnd: 10,
    backgroundColor: 'var(--bench-side-ground)',
  },
  line: { display: 'flex', minHeight: 48, alignItems: 'center', gap: 4 },
  back: {
    width: { default: 28, [breakpoints.phone]: 40 },
    height: { default: 28, [breakpoints.phone]: 40 },
    flexShrink: 0,
    marginInlineStart: { default: -7, [breakpoints.phone]: -10 },
  },
  arrow: { width: 16, height: 16 },
  name: {
    minWidth: 0,
    margin: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: { default: 14, [breakpoints.phone]: 16 },
    lineHeight: '22px',
    fontWeight: 600,
  },
  note: {
    flexShrink: 0,
    marginInlineStart: 5,
    fontSize: 13,
    color: tokens.mutedForeground,
    fontVariantNumeric: 'tabular-nums',
  },
  tools: {
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    marginInlineStart: 'auto',
  },
})

/** what the tab goes by in, whichever of the two benches it stands on */
const scrollerOf = (host: Element | null) => host?.closest<HTMLElement>('[role="tabpanel"]') ?? null

export function BasisPage({
  host,
  onHere,
  name,
  note,
  tools,
  head,
  children,
  onBack,
}: ReviewBasisPage & {
  /** where it is drawn, instead of all that was there */
  readonly host: HTMLElement | null
  /** told as it takes the tab, and as it leaves it */
  readonly onHere: (here: boolean) => void
}) {
  // read as it opens, while what it takes the place of still stands there
  const [from] = useState(() => ({
    top: scrollerOf(host)?.scrollTop ?? 0,
    focused: typeof document === 'undefined' ? null : document.activeElement,
  }))
  const back = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    onHere(true)
    const scroller = scrollerOf(host)
    if (scroller !== null) scroller.scrollTop = 0
    back.current?.focus({ preventScroll: true })
    return () => {
      onHere(false)
      // what stood there is there again only with the next layout
      requestAnimationFrame(() => {
        if (scroller !== null) scroller.scrollTop = from.top
        if (from.focused instanceof HTMLElement && from.focused.isConnected)
          from.focused.focus({ preventScroll: true })
      })
    }
  }, [host, from, onHere])
  if (host === null) return null
  return createPortal(
    <section
      aria-label={name}
      data-testid="bench-basis-page"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.stopPropagation()
        onBack()
      }}
      {...stylex.props(styles.page)}
    >
      <div {...stylex.props(styles.top)}>
        <div {...stylex.props(styles.line)}>
          <Button
            ref={back}
            variant="ghost"
            size="icon-sm"
            aria-label={m.bench_backToBasis()}
            title={m.bench_backToBasis()}
            onClick={onBack}
            className={stylex.props(styles.back).className}
          >
            <ArrowLeftIcon aria-hidden {...stylex.props(styles.arrow)} />
          </Button>
          <h3 title={name} {...stylex.props(styles.name)}>
            {name}
          </h3>
          {note !== undefined && <span {...stylex.props(styles.note)}>{note}</span>}
          {tools !== undefined && <div {...stylex.props(styles.tools)}>{tools}</div>}
        </div>
        {head}
      </div>
      {children}
    </section>,
    host,
  )
}
