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

import { breakpoints } from '../../theme/breakpoints.stylex.ts'
import { tokens } from '../../theme/tokens.stylex.ts'
import { folio as at } from './widths.stylex.ts'

// A page with its contents beside it.
//
// Every page of a round is one of these: the contents on the left - the
// questions, the units, the phases, the settings - and on the right one sheet
// of paper about whichever is chosen. The chosen line of the contents has no
// edge towards the sheet, so the two read as one thing: what is said on the
// right is about this line.
//
// It fills the room it is given and never scrolls itself; the contents and
// the body of the sheet each scroll in their own place, so the head of the
// sheet, its tabs and the bar at its foot stay where they are. On a phone it
// is a page like any other: the sheet is the page, without edges, and the
// window scrolls.

const styles = stylex.create({
  root: {
    // the room both shapes are chosen by; a sheet inside asks it as well
    containerType: 'inline-size',
    containerName: 'folio',
    // what the sheet keeps clear of beside contents that are folded away:
    // the room says when, the window how much
    '--folio-gutter': { default: '16px', [breakpoints.phone]: '0px' },
    display: 'flex',
    minWidth: 0,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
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
    backgroundColor: { default: 'transparent', [at.narrow]: tokens.background },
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
    flexShrink: { default: 1, [breakpoints.phone]: 0 },
    flexBasis: { default: '0%', [breakpoints.phone]: 'auto' },
    flexDirection: 'column',
    marginBlockStart: { default: 16, [breakpoints.phone]: 0 },
    marginInlineEnd: { default: 16, [breakpoints.phone]: 0 },
    // beside no contents of its own the sheet keeps the gutter they left
    marginInlineStart: { default: 0, [at.narrow]: 'var(--folio-gutter)' },
    overflow: { default: 'hidden', [breakpoints.phone]: 'visible' },
    borderStartStartRadius: { default: tokens.radiusLg, [breakpoints.phone]: 0 },
    borderStartEndRadius: { default: tokens.radiusLg, [breakpoints.phone]: 0 },
    backgroundColor: { default: tokens.surface, [breakpoints.phone]: 'transparent' },
    boxShadow: { default: tokens.elevation1, [breakpoints.phone]: 'none' },
  },
  sheetAlone: { marginInlineStart: 'var(--folio-gutter)' },
})

interface FolioState {
  /** whether the contents stand over the page, where they do not stand beside it */
  readonly over: boolean
  readonly setOver: (next: boolean) => void
  readonly contentsId: string
}

const FolioCtx = createContext<FolioState>({
  over: false,
  setOver: () => {},
  contentsId: '',
})

/** the folio's own state, for the parts that open and close its contents */
export const useFolio = (): FolioState => useContext(FolioCtx)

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
  /** its lines carry figures and marks beside their names */
  wide?: boolean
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
  const state = useMemo(() => ({ over, setOver, contentsId }), [over, contentsId])
  return (
    <FolioCtx value={state}>
      <div data-slot="folio" {...stylex.props(styles.root, xstyle)}>
        <div {...stylex.props(styles.frame)}>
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
                wide && styles.contentsWide,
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
  children,
  xstyle,
}: {
  /** what the sheet is about, where its heading does not already say so */
  label?: string
  /** the page has nothing to choose from, and no contents beside the sheet */
  alone?: boolean
  children: ReactNode
  xstyle?: StyleXStyles
}) {
  return (
    <section
      data-slot="folio-sheet"
      {...(label === undefined ? {} : { 'aria-label': label })}
      {...stylex.props(styles.sheet, alone && styles.sheetAlone, xstyle)}
    >
      {children}
    </section>
  )
}
