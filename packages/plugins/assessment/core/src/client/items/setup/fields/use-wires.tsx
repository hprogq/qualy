import {
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react'
import * as stylex from '@stylexjs/stylex'
import { marks } from '@qualy/ui/theme/marks.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { setupPage } from '../shape.stylex.ts'

// A thin line from what is handed over to where it arrives in the next list.
// It says nothing the rows do not say in words: it only shows which row is
// meant, and stands back until one of the two is looked at.

const REDUCE = '@media (prefers-reduced-motion: reduce)'
const drawn = stylex.keyframes({ from: { strokeDashoffset: 1 } })
const appear = stylex.keyframes({ from: { opacity: 0 } })

const styles = stylex.create({
  wires: {
    display: { default: 'block', [setupPage.single]: 'none' },
    position: 'absolute',
    zIndex: 3,
    insetInlineStart: 0,
    insetBlockStart: 0,
    overflow: 'visible',
    pointerEvents: 'none',
  },
  wire: { transitionProperty: 'opacity', transitionDuration: '180ms' },
  leaving: { opacity: 0 },
  back: { opacity: 0.3 },
  line: {
    fill: 'none',
    stroke: `color-mix(in oklab, ${marks.settled} 52%, var(--q-surface))`,
    strokeWidth: 1.5,
    strokeDasharray: 1,
    animationName: { default: drawn, [REDUCE]: 'none' },
    animationDuration: '420ms',
    animationTimingFunction: 'cubic-bezier(0.4, 0, 0.2, 1)',
    animationFillMode: 'both',
    transitionProperty: 'stroke',
    transitionDuration: '150ms',
  },
  lineHot: { stroke: marks.settled, strokeWidth: 2 },
  end: {
    fill: `color-mix(in oklab, ${marks.settled} 52%, var(--q-surface))`,
    animationName: { default: appear, [REDUCE]: 'none' },
    animationDuration: '200ms',
    animationDelay: '300ms',
    animationFillMode: 'backwards',
    transitionProperty: 'fill',
    transitionDuration: '150ms',
  },
  endHot: { fill: marks.settled },
  // several that are drawn at once are drawn one after another
  after: (ms: number) => ({ animationDelay: `${String(ms)}ms` }),
  // on the first screen of a document they are there with the rows they are about
  stands: { animationName: 'none' },
})

export interface Wire {
  readonly key: string
  /** the ports it goes from and to, by their names (`data-port`) */
  readonly from: string
  readonly to: string
  /** what it is about: looked at anywhere, all that is about it stands out */
  readonly of: string
  readonly leaving: boolean
  readonly fresh: boolean
}

const round = (value: number) => Math.round(value * 10) / 10
/** straight out of its own list, and over to the next in a curve */
const path = (x1: number, y1: number, edge: number, x2: number, y2: number): string => {
  const bend = (x2 - edge) * 0.52
  return Math.abs(y1 - y2) < 0.6
    ? `M${String(round(x1))} ${String(round(y1))}H${String(round(x2))}`
    : `M${String(round(x1))} ${String(round(y1))}H${String(round(edge))}C${String(round(edge + bend))} ${String(round(y1))} ${String(round(x2 - bend))} ${String(round(y2))} ${String(round(x2))} ${String(round(y2))}`
}

export const useWires = (
  board: RefObject<HTMLElement | null>,
  wires: readonly Wire[],
  hot: string | null,
): { readonly drawing: ReactNode; readonly follow: (ms?: number) => void } => {
  const svg = useRef<SVGSVGElement>(null)
  const enters = useEnters()
  const latest = useRef(wires)
  latest.current = wires
  const draw = useCallback(() => {
    const [canvas, room] = [svg.current, board.current]
    if (canvas === null || room === null) return
    const origin = room.getBoundingClientRect()
    canvas.setAttribute('width', String(origin.width))
    canvas.setAttribute('height', String(origin.height))
    const boxes = new Map<Element, DOMRect>()
    const boxOf = (element: Element) => {
      const had = boxes.get(element)
      if (had !== undefined) return had
      const box = element.getBoundingClientRect()
      boxes.set(element, box)
      return box
    }
    const ports = new Map<
      string,
      { x: number; y: number; left: number; right: number; seen: boolean }
    >()
    for (const port of room.querySelectorAll<HTMLElement>('[data-port]')) {
      const pane = port.closest('[data-pane]')
      if (pane === null) continue
      const roll = port.closest('[data-roll]')
      const [box, sheet] = [port.getBoundingClientRect(), boxOf(pane)]
      const rows = roll === null ? sheet : boxOf(roll)
      const middle = box.top + box.height / 2
      ports.set(port.dataset['port']!, {
        x: box.right - origin.left + 5,
        y: middle - origin.top,
        left: sheet.left - origin.left,
        right: sheet.right - origin.left,
        // a row that has gone out of its list takes its line along
        seen: middle > rows.top + 4 && middle < rows.bottom - 4,
      })
    }
    for (const { key, from, to } of latest.current) {
      const wire = canvas.querySelector<SVGGElement>(`[data-wire="${CSS.escape(key)}"]`)
      if (wire === null) continue
      const [a, b] = [ports.get(from), ports.get(to)]
      const seen = a?.seen === true && b?.seen === true
      wire.style.visibility = seen ? '' : 'hidden'
      if (!seen) continue
      wire.children[0]!.setAttribute('d', path(a.x, a.y, a.right, b.left, b.y))
      wire.children[1]!.setAttribute('cx', String(round(b.left)))
      wire.children[1]!.setAttribute('cy', String(round(b.y)))
    }
  }, [board])

  const until = useRef(0)
  const running = useRef(0)
  const follow = useCallback(
    (ms = 700) => {
      until.current = Math.max(until.current, performance.now() + ms)
      if (running.current !== 0) return
      const turn = () => {
        draw()
        running.current = performance.now() < until.current ? requestAnimationFrame(turn) : 0
      }
      turn()
    },
    [draw],
  )
  useLayoutEffect(() => follow())
  useEffect(() => {
    const room = board.current
    if (room === null) return
    const again = () => follow(200)
    const watch = new ResizeObserver(again)
    watch.observe(room)
    void document.fonts?.ready.then(() => follow(300))
    room.addEventListener('scroll', again, true)
    return () => {
      watch.disconnect()
      room.removeEventListener('scroll', again, true)
      cancelAnimationFrame(running.current)
      running.current = 0
    }
  }, [board, follow])

  /** those that came with the page, and those that were added to it, each from the first of them on */
  const [first, fresh] = [wires.filter((wire) => !wire.fresh), wires.filter((wire) => wire.fresh)]
  return {
    follow,
    drawing: (
      <svg ref={svg} aria-hidden {...stylex.props(styles.wires)}>
        {wires.map((wire) => {
          const { key, of, leaving } = wire
          const mine = hot === of
          const delay = wire.fresh
            ? Math.min(fresh.indexOf(wire) * 26, 800)
            : Math.min(first.indexOf(wire) * 26, 420)
          const stands = !wire.fresh && !enters && styles.stands
          return (
            <g
              key={key}
              data-wire={key}
              {...stylex.props(
                styles.wire,
                leaving && styles.leaving,
                hot !== null && !mine && styles.back,
              )}
            >
              <path
                pathLength={1}
                {...stylex.props(styles.line, mine && styles.lineHot, styles.after(delay), stands)}
              />
              <circle
                r={3.5}
                {...stylex.props(
                  styles.end,
                  mine && styles.endHot,
                  styles.after(delay + 300),
                  stands,
                )}
              />
            </g>
          )
        })}
      </svg>
    ),
  }
}
