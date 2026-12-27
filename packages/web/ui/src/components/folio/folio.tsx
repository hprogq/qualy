'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import type { StyleXStyles } from '@stylexjs/stylex'

import { useSheetPlace } from '../../hooks/use-hand-scroll.ts'
import { usePageEdge } from '../../hooks/use-page-edge.ts'
import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { folio as at } from './widths.stylex.ts'

// A page with its contents beside it, on the paper the shell laid for it.
//
// Every page of a round is one of these: the contents on the left - the
// questions, the units, the phases, the settings - set back a little, and on
// the right a second sheet about whichever is chosen. The chosen line of the contents has no
// edge towards the sheet, so the two read as one thing: what is said on the
// right is about this line.
//
// It fills the room it is given and never scrolls itself; the contents and
// the body of the sheet each scroll in their own place, so the head of the
// sheet, its tabs and the bar at its foot stay where they are. On a phone the
// sheet is the page, without edges, and scrolls as one: its head goes up with
// what is under it, and only the bar at its foot stays (body.tsx).

/** the sheet's edge, opaque: the chosen line of the contents takes it away and draws it again round itself */
const EDGE = `color-mix(in srgb, ${tokens.foreground} 11%, ${tokens.background})`

const styles = stylex.create({
  root: {
    // the room both shapes are chosen by; a sheet inside asks it as well
    containerType: 'inline-size',
    containerName: 'folio',
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
  },
  frame: {
    position: 'relative',
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: { default: 'row', [breakpoints.phone]: 'column' },
  },
  // the ground the contents stand on, which the sheet is laid over
  frameBeside: {
    backgroundColor: { default: tokens.surfaceInset, [breakpoints.phone]: 'transparent' },
  },
  // The contents. Folded away in a narrow room, where the name of what is
  // open becomes the key that brings them back over the page.
  // over the sheet, whose edge is drawn round it and so on the contents' last
  // pixel: that is where the chosen line takes it away.
  contents: {
    position: 'relative',
    zIndex: 2,
    display: { default: 'flex', [at.narrow]: 'none' },
    width: 264,
    flexShrink: 0,
    minHeight: 0,
    flexDirection: 'column',
  },
  // names, figures and marks on one line want more room than names alone
  contentsWide: { width: 296 },
  contentsDated: { width: 328 },
  // brought back, and only where they were folded away: the room may grow
  // while they stand over the page, and then they stand beside it again
  contentsOver: {
    display: 'flex',
    position: { default: 'relative', [at.narrow]: 'absolute' },
    zIndex: { default: 2, [at.narrow]: 6 },
    insetBlock: 0,
    insetInlineStart: 0,
    width: { default: 264, [at.narrow]: 292 },
    maxWidth: { default: 'none', [at.narrow]: '82%' },
    outline: 'none',
    backgroundColor: { default: 'transparent', [at.narrow]: tokens.surfaceInset },
    boxShadow: { default: 'none', [at.narrow]: tokens.elevation3 },
  },
  veil: {
    display: { default: 'none', [at.narrow]: 'block' },
    position: 'absolute',
    zIndex: 5,
    inset: 0,
    width: '100%',
    cursor: 'default',
    backgroundColor: tokens.scrim,
  },
  // The paper. Its edge is a ring rather than a border, so the chosen line of
  // the contents can lie over it and take it away along its own height.
  sheet: {
    position: 'relative',
    zIndex: 1,
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflow: 'hidden',
    // over contents that stand beside it; its other edges are the paper's own
    borderStartStartRadius: { default: tokens.radiusLg, [breakpoints.phone]: 0 },
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: { default: `0 0 0 1px ${EDGE}`, [breakpoints.phone]: 'none' },
  },
  // with nothing beside it the sheet is the paper itself
  sheetAlone: { borderStartStartRadius: 0, boxShadow: 'none', backgroundColor: 'transparent' },
  // ---- the sheet in the hand ----
  // What scrolls, and nothing else: neither the bars of the shell nor that of
  // the sheet. Beside a desk's contents it is not there, and the parts of the
  // sheet are the sheet's own.
  scroll: {
    display: { default: 'contents', [breakpoints.phone]: 'flex' },
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    flexDirection: 'column',
    overflowX: 'hidden',
    // the outline of a page is no longer than the window
    overflowY: { default: 'auto', ':is([data-slot="outline"] *)': 'hidden' },
    overscrollBehaviorY: 'contain',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
  },
  // Under a bar of the shell that has no edge of its own there is one once
  // something has gone up under it (`--q-scrolled-edge`). A line of its own:
  // painted on what scrolls as a ground that stays, it cost that its bounce.
  edge: {
    display: { default: 'none', [breakpoints.phone]: 'block' },
    position: 'absolute',
    zIndex: 5,
    insetBlockStart: 0,
    insetInline: 0,
    height: 1,
    pointerEvents: 'none',
    backgroundColor: 'var(--q-scrolled-edge, transparent)',
    opacity: 0,
    transitionProperty: 'opacity',
    transitionDuration: '150ms',
  },
  edgeShown: { opacity: 1 },
  // As wide as the sheet, whether or not a scrollbar takes some of it: that
  // lies in the page's own margin, and nothing moves as it comes and goes.
  page: {
    display: { default: 'contents', [breakpoints.phone]: 'flex' },
    width: '100cqi',
    flexGrow: 1,
    flexShrink: 0,
    flexBasis: 'auto',
    flexDirection: 'column',
  },
  // where the bar at the foot of the sheet stands then
  seat: { display: { default: 'none', [breakpoints.phone]: 'block' }, flexShrink: 0 },
})

interface FolioState {
  /** what is open, for a sheet that has no name of its own */
  readonly opened?: string | undefined
  /** whether the contents stand over the page, where they do not stand beside it */
  readonly over: boolean
  readonly setOver: (next: boolean) => void
  readonly contentsId: string
  /** brings the contents from below on a phone, where the page has them there */
  readonly choose?: (() => void) | undefined
}

const FolioCtx = createContext<FolioState>({
  over: false,
  setOver: () => {},
  contentsId: '',
})

/** the folio's own state, for the parts that open and close its contents */
export const useFolio = (): FolioState => useContext(FolioCtx)

/** what brings the contents from below, for whatever stands on the sheet to call (`FolioPage`) */
export const ChooseCtx = createContext<(() => void) | undefined>(undefined)

/**
 * The frame: the contents, and the sheet for whatever is chosen in them.
 *
 * `opened` is what is open on the sheet, as a word that changes when it does:
 * contents that were brought over the page go away once something is chosen.
 */
export function Folio({
  contents,
  wide = false,
  opened,
  label,
  xstyle,
  children,
}: {
  /** the list on the left; a page with nothing to choose from has none */
  contents?: ReactNode
  /** its lines carry figures and marks beside their names; `dated`: a day, too */
  wide?: boolean | 'dated'
  opened?: string
  /** what the contents are a list of, for a reader who cannot see them */
  label?: string
  /** how wide the whole of it may get, on a page a wide window would pull apart */
  xstyle?: StyleXStyles
  children: ReactNode
}) {
  const [over, setOver] = useState(false)
  const contentsId = useId()
  const list = useRef<HTMLElement | null>(null)
  const frame = useRef<HTMLDivElement | null>(null)
  usePageEdge(frame)
  useEffect(() => setOver(false), [opened])
  const close = useCallback(() => setOver(false), [])
  useEffect(() => {
    if (!over) return
    const from = document.activeElement
    const lines = list.current
    lines?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      close()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      // back to the key that brought them, unless something else was reached
      const here = document.activeElement
      if (here === document.body || lines?.contains(here) === true) {
        if (from instanceof HTMLElement) from.focus({ preventScroll: true })
      }
    }
  }, [over, close])
  const choose = useContext(ChooseCtx)
  const state = useMemo(
    () => ({ opened, over, setOver, contentsId, choose }),
    [opened, over, contentsId, choose],
  )
  return (
    <FolioCtx value={state}>
      <div data-slot="folio" {...stylex.props(styles.root, xstyle)}>
        <div
          ref={frame}
          {...stylex.props(styles.frame, contents !== undefined && styles.frameBeside)}
        >
          {over && (
            <button
              type="button"
              tabIndex={-1}
              aria-hidden
              data-slot="folio-veil"
              onClick={close}
              {...stylex.props(styles.veil)}
            />
          )}
          {contents !== undefined && (
            <section
              ref={list}
              id={contentsId}
              tabIndex={-1}
              aria-label={label}
              data-slot="folio-contents"
              data-over={over || undefined}
              {...stylex.props(
                styles.contents,
                wide !== false && styles.contentsWide,
                wide === 'dated' && styles.contentsDated,
                over && styles.contentsOver,
              )}
            >
              {contents}
            </section>
          )}
          {children}
        </div>
      </div>
    </FolioCtx>
  )
}

/** the sheet of paper what is chosen stands on */
export function FolioSheet({
  label,
  alone = false,
  level,
  children,
  xstyle,
}: {
  /** what the sheet is about, where its heading does not already say so */
  label?: string
  /** the page has nothing to choose from, and no contents beside the sheet */
  alone?: boolean
  /** its first line in the hand (`FolioLevel`), which stays while the sheet scrolls under it */
  level?: ReactNode
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  const { opened = '' } = useContext(FolioCtx)
  const scroll = useRef<HTMLDivElement | null>(null)
  const placed = useSheetPlace(scroll, label ?? opened)
  const [under, setUnder] = useState(false)
  return (
    <section
      data-slot="folio-sheet"
      {...(label === undefined ? {} : { 'aria-label': label })}
      {...stylex.props(styles.sheet, alone && styles.sheetAlone, xstyle)}
    >
      {level}
      <div
        ref={scroll}
        data-slot="folio-scroll"
        onScroll={({ currentTarget }) => {
          placed()
          setUnder(currentTarget.scrollTop > 0)
        }}
        {...stylex.props(styles.scroll)}
      >
        <div {...stylex.props(styles.page)}>{children}</div>
      </div>
      <div aria-hidden {...stylex.props(styles.edge, under && styles.edgeShown)} />
      <div data-slot="folio-seat" {...stylex.props(styles.seat)} />
    </section>
  )
}
