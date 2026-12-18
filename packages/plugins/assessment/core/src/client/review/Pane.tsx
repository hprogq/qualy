import { useEffect, useRef, useState, type ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import type { Message } from '@qualy/i18n-contract'
import { ScrollArea } from '@qualy/ui/scroll-area'
import { workbenchColumn } from './workbench.stylex.ts'
import * as m from '#messages'

/**
 * The three parts of a workbench, in reading order: what has been said about
 * the filing, the filing itself, and the terms it is judged under. Beside
 * each other they are columns; stacked they are sections of one page, and
 * the strip under the header anchors to them by these names.
 */
export type WorkbenchPart = 'flow' | 'filing' | 'about'

export const WORKBENCH_PARTS: readonly WorkbenchPart[] = ['flow', 'filing', 'about']

export const PART_LABEL: Record<WorkbenchPart, Message> = {
  flow: m.review_prior,
  filing: m.review_payloadTitle,
  about: m.review_aboutSection,
}

const belowLg = '@media (max-width: 1023.98px)'
const aboveLg = '@media (min-width: 1024px)'

const styles = stylex.create({
  // The root stays `relative` either way - an absolutely positioned
  // descendant must belong to its pane, or it stretches the shell's scroll
  // area from wherever it happens to sit. Below lg the pane is one whole
  // page of the pager; beside, its own column.
  pane: {
    position: 'relative',
    display: 'flex',
    minWidth: 0,
    flexDirection: 'column',
    minHeight: 0,
    height: {
      default: null,
      [belowLg]: '100%',
    },
    width: {
      default: null,
      [belowLg]: '100%',
    },
    flexShrink: {
      default: null,
      [belowLg]: 0,
    },
    scrollSnapAlign: {
      default: null,
      [belowLg]: 'start',
    },
  },
  // The pager opens on the filing, the judged material: said in the
  // stylesheet, so a page a server drew opens there too. Where a browser
  // does not take it yet the pager is put there as the page runs.
  // Each part in its own track of the bench's grid, said outright: the
  // column handles are cells of that grid too, and a part left to find its
  // own cell walked past the ones the handles hold, onto a second row.
  inFlowTrack: {
    gridColumn: { default: null, [aboveLg]: 1 },
    gridRow: { default: null, [aboveLg]: 1 },
  },
  inFilingTrack: {
    gridColumn: { default: null, [aboveLg]: 2 },
    gridRow: { default: null, [aboveLg]: 1 },
  },
  inAboutTrack: {
    gridColumn: { default: null, [aboveLg]: 3 },
    gridRow: { default: null, [aboveLg]: 1 },
  },
  opensHere: {
    scrollInitialTarget: { default: null, [belowLg]: 'nearest' },
  },
  scroller: {
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
  },
  column: {
    display: 'flex',
    flexDirection: 'column',
  },
})

/**
 * Whether what a pane holds runs past the room it scrolls in, kept current
 * as parts fold and the window changes. The last part's hairline answers to
 * it: under room it closes the column, at the column's floor it only doubles
 * the decision bar's line.
 */
function useRunsPast() {
  const viewport = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [past, setPast] = useState(false)
  useEffect(() => {
    const port = viewport.current
    const inner = content.current
    if (port === null || inner === null || typeof ResizeObserver === 'undefined') return
    const measure = () => setPast(port.scrollHeight > port.clientHeight + 1)
    const watcher = new ResizeObserver(measure)
    watcher.observe(port)
    watcher.observe(inner)
    measure()
    return () => watcher.disconnect()
  }, [])
  return { viewport, content, past }
}

const TRACK = {
  flow: styles.inFlowTrack,
  filing: styles.inFilingTrack,
  about: styles.inAboutTrack,
} as const

/**
 * One workbench pane. It scrolls inside itself at every width - beside the
 * other columns and as one page of the pager alike - behind an overlay
 * scrollbar (the native track sat as a grey band between the columns), so
 * leaving a face and returning finds a reading where it was left.
 */
export function Pane({
  as: As,
  part,
  label,
  xstyle,
  innerXstyle,
  header,
  footer,
  children,
}: {
  /**
   * Never `main`: the workbench stands inside the shell's own main, and a
   * second one inside it leaves a screen reader two places called the
   * page's content.
   */
  as: 'section' | 'aside'
  /** which part of the workbench this is, for the strip that anchors to it */
  part: WorkbenchPart
  /** the part's name, for a reader moving between the parts by landmark */
  label?: string
  /** the pane frame: width, borders */
  xstyle?: stylex.StyleXStyles
  /** the content column: padding and gap */
  innerXstyle?: stylex.StyleXStyles
  /** pinned to the pane's top, outside the scroll: the column's own name */
  header?: ReactNode
  /** pinned to the pane's floor, outside the scroll */
  footer?: ReactNode
  children: ReactNode
}) {
  const runs = useRunsPast()
  return (
    <As
      data-workbench-part={part}
      aria-label={label}
      {...stylex.props(styles.pane, TRACK[part], part === 'filing' && styles.opensHere, xstyle)}
    >
      {header}
      <ScrollArea viewportRef={runs.viewport} className={stylex.props(styles.scroller).className}>
        <div
          ref={runs.content}
          data-overflows={runs.past || undefined}
          {...stylex.props(workbenchColumn, styles.column, innerXstyle)}
        >
          {children}
        </div>
      </ScrollArea>
      {footer}
    </As>
  )
}
