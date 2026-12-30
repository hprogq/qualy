import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import * as stylex from '@stylexjs/stylex'
import { sheafEntered } from '@qualy/ui/sheaf/shape'
import { tokens } from '@qualy/ui/theme/tokens.stylex'
import { useEnters } from '@qualy/ui/use-enters'
import { type Light, sendOut, useLight } from '@qualy/ui/use-light'

// Circles going out from the ring in the middle of the page, each paler than
// the one inside it, and gone before the words under it begin.
//
// They go out from the ring as the page comes. From then on they are what the
// sheets of the sign-in page are (use-light.ts): the pointer is a light over
// them, and a press on the ground goes out through them.
//
// They are one drawing, whatever moves in it. The outermost is wider than most
// windows, and a browser that has to keep each of them as a picture of its own
// has nothing left of its graphics memory to draw a window over the page with.

/** how far out each of them is, and how much of the ink is left there */
const DESK = [
  [194, 0.1],
  [250, 0.085],
  [318, 0.072],
  [398, 0.06],
  [492, 0.05],
  [600, 0.042],
  [724, 0.036],
  [866, 0.03],
] as const
const HAND = [
  [140, 0.1],
  [182, 0.085],
  [232, 0.07],
  [292, 0.058],
] as const

/** where they are gone, above and below their middle, and how long that takes */
const DESK_ENDS = { below: [6, 222] } as const
const HAND_ENDS = { above: [-112, -158], below: [-8, 138] } as const

/** from one of them to the next, as they go out and as a press does */
const NEXT_MS = 55
const PRESS_NEXT_MS = 90
const REACH = 250
/** what is left of the light at each step away from where it is: it has no edge */
const FALLS = [1, 0.69, 0.44, 0.25, 0.11, 0.03, 0] as const

const styles = stylex.create({
  ripples: {
    position: 'absolute',
    insetBlockStart: '50%',
    insetInlineStart: '50%',
    translate: '-50% -50%',
    pointerEvents: 'none',
    fill: 'none',
    stroke: tokens.foreground,
  },
  ink: { stopColor: tokens.foreground },
  // what they lie on: laid over them where they end
  sheet: { stopColor: tokens.surface },
  ground: { stopColor: tokens.background },
})

/** as strong as a press makes them; weaker the further it has got */
const pressed = (at: number) => 0.26 - at * 0.02

/** what is pressed for them to go out: all of the paper, and in a hand what the ring stands in */
const paperOf = (scene: Element) => scene.closest<HTMLElement>('[data-slot="paper"]')
const roundOf = (scene: Element) => scene.closest<HTMLElement>('article')

const press = (scene: HTMLElement | SVGElement, after = 0) => {
  for (const [at, line] of [...scene.querySelectorAll<SVGElement>('[data-light-line]')].entries())
    line.style.setProperty('--pressed', String(pressed(at)))
  sendOut(scene, {
    next: PRESS_NEXT_MS,
    after,
    pressed: { strokeOpacity: ['var(--pressed)'] },
  })
}

/** the further out the further they go against the pointer, and those near it are drawn stronger */
const shine = (scene: HTMLElement | SVGElement, { x, y, near, across, down }: Light) => {
  const lit = scene.querySelector<SVGGElement>('[data-lit]')
  const light = scene.querySelector('radialGradient')
  if (lit === null || light === null) return
  const middle = scene.getBoundingClientRect().width / 2
  lit.style.display = near === 0 ? 'none' : ''
  lit.setAttribute('stroke-opacity', (near * 0.44).toFixed(3))
  light.setAttribute(
    'gradientTransform',
    `translate(${(x - middle).toFixed(1)} ${(y - middle).toFixed(1)})`,
  )
  for (const circle of scene.querySelectorAll<SVGCircleElement>('circle')) {
    const far = 6 + Number(circle.dataset['at']) * 7
    circle.setAttribute('cx', (across * far).toFixed(2))
    circle.setAttribute('cy', (down * far).toFixed(2))
  }
}

/** out of the ring, or out of where the one before it lies; dark still, and paler the further it has gone */
const goOut = (scene: SVGElement, waits: number): Animation[] =>
  [...scene.querySelectorAll<SVGCircleElement>('[data-light-line]')].map((line, at) => {
    const [far, ink] = [line.r.baseVal.value, Number(line.getAttribute('stroke-opacity'))]
    const from = Math.max(140, far - 70 - at * 14)
    return line.animate(
      [
        { r: `${String(from)}px`, strokeOpacity: 0 },
        { strokeOpacity: 0.22, offset: 0.3 },
        { r: `${String(far)}px`, strokeOpacity: ink },
      ],
      {
        duration: 900,
        delay: waits + 90 + at * NEXT_MS,
        easing: 'cubic-bezier(0.22, 0.7, 0.3, 1)',
        fill: 'backwards',
      },
    )
  })

export function Ripples({
  hand = false,
  waits,
}: {
  hand?: boolean
  /** how long the ring is on its way itself, before they go out from it */
  waits: () => number
}) {
  const id = useId()
  const scene = useRef<SVGSVGElement>(null)
  const enters = useEnters()
  const wait = useRef(waits)
  const circles = hand ? HAND : DESK
  const ends = hand ? HAND_ENDS : DESK_ENDS
  const most = circles.at(-1)![0] + 1
  useLight(scene, { pageOf: hand ? roundOf : paperOf, shine, press })
  useLayoutEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const at = scene.current
    if (!enters || still || at === null) return
    let gone = false
    let out: readonly Animation[] = []
    // the ring in the middle of them is laid first (FrontDial.tsx), and nothing is painted before either
    queueMicrotask(() => {
      if (!gone) out = goOut(at, wait.current())
    })
    return () => {
      gone = true
      for (const one of out) one.cancel()
    }
  }, [enters])
  // a document that came out of the sheet somebody signed in on is still by its
  // first frame, and is opened by that sheet; they go out once it has
  useEffect(() => {
    if (!enters && sheafEntered() !== null && scene.current !== null) press(scene.current, 260)
  }, [enters])
  const tone = hand ? styles.ground : styles.sheet
  return (
    <svg
      ref={scene}
      aria-hidden
      data-slot="ripples"
      width={most * 2}
      height={most * 2}
      viewBox={`${String(-most)} ${String(-most)} ${String(most * 2)} ${String(most * 2)}`}
      {...stylex.props(styles.ripples)}
    >
      <defs>
        {!hand && (
          <radialGradient id={`${id}-light`} gradientUnits="userSpaceOnUse" cx={0} cy={0} r={REACH}>
            {FALLS.map((left, at) => (
              <stop
                key={left}
                offset={at / (FALLS.length - 1)}
                stopOpacity={left}
                {...stylex.props(styles.ink)}
              />
            ))}
          </radialGradient>
        )}
        {Object.entries(ends).map(([way, [from, to]]) => (
          <linearGradient
            key={way}
            id={`${id}-${way}`}
            gradientUnits="userSpaceOnUse"
            x1={0}
            x2={0}
            y1={from}
            y2={to}
          >
            <stop offset={0} stopOpacity={0} {...stylex.props(tone)} />
            <stop offset={1} {...stylex.props(tone)} />
          </linearGradient>
        ))}
      </defs>
      {circles.map(([far, ink], at) => (
        <circle key={far} data-at={at} data-light-line={at + 1} r={far} strokeOpacity={ink} />
      ))}
      {!hand && (
        <g data-lit="" stroke={`url(#${id}-light)`} style={{ display: 'none' }}>
          {circles.map(([far], at) => (
            <circle key={far} data-at={at} r={far} />
          ))}
        </g>
      )}
      {Object.entries(ends).map(([way, [from]]) => (
        <rect
          key={way}
          x={-most}
          width={most * 2}
          y={way === 'below' ? from : -most}
          height={way === 'below' ? most - from : most + from}
          stroke="none"
          fill={`url(#${id}-${way})`}
        />
      ))}
    </svg>
  )
}
