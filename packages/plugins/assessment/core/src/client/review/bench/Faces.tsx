import {
  type KeyboardEvent,
  memo,
  type ReactNode,
  startTransition,
  useEffect,
  useRef,
  useState,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { layout } from '@qualy/ui/theme/layout.stylex'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useSlidingMark } from '@qualy/ui/use-sliding-mark'
import { useSwipe } from './use-swipe.ts'

// What stands in one place in turn: chosen by its name, or brought along with
// a swipe. Each keeps the place it was read to.

const line = `inset 0 -2px 0 var(--face-line, ${tokens.foreground})`
const ring = `inset 0 0 0 2px ${tokens.focusRing}`

const styles = stylex.create({
  names: {
    position: 'relative',
    isolation: 'isolate',
    display: 'flex',
    boxSizing: 'border-box',
    height: 46,
    flexShrink: 0,
    gap: 22,
    paddingInline: 24,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: tokens.divider,
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollbarWidth: 'none',
  },
  namesInHand: {
    height: 47,
    paddingInline: layout.pageGutter,
    borderBlockEndColor: tokens.border,
  },
  // the line under the chosen one is drawn on its way instead
  moving: { '--face-line': 'transparent' },
  name: {
    position: 'relative',
    display: 'flex',
    flexShrink: 0,
    alignItems: 'center',
    gap: 6,
    padding: 0,
    whiteSpace: 'nowrap',
    color: tokens.surfaceMutedForeground,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': ring },
    cursor: 'pointer',
  },
  nameInHand: { fontSize: 15 },
  on: {
    fontWeight: 600,
    color: tokens.foreground,
    boxShadow: { default: line, ':focus-visible': ring },
  },
  many: { fontSize: 13, fontWeight: 400, color: tokens.mutedForeground },
  dot: {
    width: 6,
    height: 6,
    flexShrink: 0,
    marginInlineStart: -1,
    borderRadius: 3,
    backgroundColor: tokens.warning,
  },
  dotInHand: { position: 'absolute', insetInlineEnd: -9, insetBlockStart: 12 },
  line: {
    position: 'absolute',
    zIndex: -1,
    insetBlockEnd: 0,
    insetInlineStart: 0,
    height: 2,
    backgroundColor: tokens.foreground,
    pointerEvents: 'none',
  },
  away: { display: 'none' },
  // ---- the faces ----
  strip: {
    display: 'flex',
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    overflowX: 'auto',
    overflowY: 'hidden',
    scrollSnapType: 'x mandatory',
    // past the last of them nothing else is moved, the page of before least of all
    overscrollBehaviorX: 'contain',
    scrollbarWidth: 'none',
  },
  page: {
    display: 'flex',
    boxSizing: 'border-box',
    width: '100%',
    minWidth: 0,
    minHeight: 0,
    flexShrink: 0,
    flexDirection: 'column',
    scrollSnapAlign: 'start',
    scrollSnapStop: 'always',
  },
  holds: {
    '--bench-side-ground': tokens.background,
    minHeight: 0,
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: '0%',
    paddingInline: 24,
    overflowX: 'hidden',
    overflowY: 'auto',
    // what stands over it stays where it is
    overscrollBehaviorY: 'none',
    scrollbarWidth: 'thin',
    scrollbarColor: `${tokens.border} transparent`,
    outline: 'none',
    boxShadow: { default: 'none', ':focus-visible': ring },
  },
  holdsInHand: {
    '--bench-side-ground': tokens.surface,
    paddingInline: layout.pageGutter,
    fontSize: 15,
    lineHeight: '23px',
  },
  bare: { paddingInline: 0 },
})

export interface Face<F extends string> {
  readonly face: F
  readonly name: string
  readonly many?: string
  /** something in it has to be seen: what it is */
  readonly dot?: string | undefined
  readonly holds: ReactNode
  /** stands over what it holds, and stays there as that is scrolled */
  readonly over?: ReactNode
  /** what it holds goes from edge to edge */
  readonly bare?: boolean
}

/** what is out of sight is not drawn anew for whatever changes meanwhile */
const Kept = memo(
  ({ children }: { live: boolean; children: ReactNode }) => children,
  (_, next) => !next.live,
)

export function Faces<F extends string>({
  faces,
  face,
  onFace,
  label,
  hand = false,
  notice,
}: {
  faces: readonly Face<F>[]
  face: F
  onFace: (face: F) => void
  label?: string
  /** on a phone, by the measures of one */
  hand?: boolean
  /** stands between the names and all of them */
  notice?: ReactNode
}) {
  const names = useRef<HTMLDivElement | null>(null)
  const swipe = useSwipe({ faces: faces.map((one) => one.face), face, onFace, list: names })
  useSlidingMark(names, { led: swipe.moving })
  // the ones beside it follow once the one that is read is there
  const [near, setNear] = useState(false)
  useEffect(() => startTransition(() => setNear(true)), [])
  const step = (event: KeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (by === 0) return
    event.preventDefault()
    const at = faces.findIndex((one) => one.face === face)
    const next = faces[(at + by + faces.length) % faces.length]!
    onFace(next.face)
    names.current?.querySelector<HTMLElement>(`[data-face="${next.face}"]`)?.focus()
  }
  return (
    <>
      <div
        ref={names}
        role="tablist"
        aria-label={label}
        onKeyDown={step}
        {...stylex.props(styles.names, hand && styles.namesInHand, swipe.moving && styles.moving)}
      >
        {faces.map((one) => (
          <button
            key={one.face}
            type="button"
            role="tab"
            aria-selected={one.face === face}
            tabIndex={one.face === face ? 0 : -1}
            data-face={one.face}
            onClick={() => onFace(one.face)}
            {...stylex.props(
              styles.name,
              hand && styles.nameInHand,
              one.face === face && styles.on,
            )}
          >
            {one.name}
            {one.many !== undefined && <span {...stylex.props(styles.many)}>{one.many}</span>}
            {one.dot !== undefined && !(hand && one.face === face) && (
              <span
                role="img"
                aria-label={one.dot}
                {...stylex.props(styles.dot, hand && styles.dotInHand)}
              />
            )}
          </button>
        ))}
        <span
          ref={swipe.line}
          aria-hidden
          {...stylex.props(styles.line, !swipe.moving && styles.away)}
        />
      </div>
      {notice}
      <div
        ref={swipe.strip}
        data-faces=""
        data-moving={swipe.moving || undefined}
        {...(hand && { 'data-arrives': '' })}
        {...stylex.props(styles.strip)}
      >
        {faces.map((one) => {
          const here = one.face === face
          const away = !here && !swipe.moving
          return (
            <div
              key={one.face}
              inert={away}
              aria-hidden={away || undefined}
              {...stylex.props(styles.page)}
            >
              {(here || near || swipe.moving) && (
                <Kept live={!away}>
                  {one.over}
                  <div
                    role="tabpanel"
                    aria-label={one.name}
                    // with nothing in it to be reached, it is still gone through by the keys
                    tabIndex={0}
                    {...(here && { 'data-testid': 'bench-face' })}
                    {...stylex.props(
                      styles.holds,
                      hand && styles.holdsInHand,
                      one.bare === true && styles.bare,
                    )}
                  >
                    {one.holds}
                  </div>
                </Kept>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
