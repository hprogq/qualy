import { useEffect, useRef, type RefObject } from 'react'

// What the lines on a ground do for whoever is at the page: the edges of the
// sheets a page may stand on (components/sheaf), the circles that go out from the
// ring of a round.
//
// A pointer is a light held over them: the lines near it are drawn stronger, and
// they shift against it, the further back the further, as things do that lie at
// different depths. It is the stylesheet that lays them; this says where the
// pointer is, for as long as it takes to come to rest there, and then nothing runs.
// A press goes out through the lines from one to the next, and while something is
// waited for it does so again and again.
//
// A finger is no light, and whoever asks for less motion is shown none of it.
//
// Said on the scene the lines are in, for its stylesheet (theme/light.stylex.ts):
//   --light-x, --light-y           where in it the light is
//   --light-near                   how much of the light there is, from 0 to 1
//   --light-across, --light-down   how far things go against it, from -1 to 1
// or handed to whoever draws them another way (`shine`). A line says which it is,
// counted from the innermost, in `data-light-line`.

const REDUCE = '(prefers-reduced-motion: reduce)'
const POINTER = '(hover: hover) and (pointer: fine)'

/** how much of the way that is left is gone in a second: following the pointer, coming on, going out */
const FOLLOWS = 14
const COMES = 7
const GOES = 9
/** a lag of this little is not seen */
const THERE = 0.001

/** the way of a press from one line to the next, how long it lasts at each, and how often a wait repeats it */
const NEXT_MS = 170
const LASTS_MS = 620
const AGAIN_MS = 1400

/** where the light is in the scene, how much of it there is, and how far things go against it */
export interface Light {
  readonly x: number
  readonly y: number
  readonly near: number
  readonly across: number
  readonly down: number
}

/** what a press does to a line it gets to */
const PRESSED = {
  borderColor: ['color-mix(in srgb, var(--q-foreground) 26%, transparent)'],
} as const

const say = (scene: HTMLElement | SVGElement, { x, y, near, across, down }: Light): void => {
  scene.style.setProperty('--light-x', `${x.toFixed(1)}px`)
  scene.style.setProperty('--light-y', `${y.toFixed(1)}px`)
  scene.style.setProperty('--light-near', near.toFixed(3))
  scene.style.setProperty('--light-across', across.toFixed(4))
  scene.style.setProperty('--light-down', down.toFixed(4))
}

const towards = (now: number, goal: number, pace: number, seconds: number) =>
  now + (goal - now) * (1 - Math.exp(-pace * seconds))

/** goes out through the lines of a scene once, each `next` after the one inside it */
export const sendOut = (
  scene: HTMLElement | SVGElement,
  {
    next = NEXT_MS,
    after = 0,
    pressed = () => PRESSED,
  }: {
    readonly next?: number
    readonly after?: number
    /** what becomes of a line as it gets there, by its number, for lines that are no borders */
    readonly pressed?: (line: number) => PropertyIndexedKeyframes
  } = {},
): void => {
  if (window.matchMedia(REDUCE).matches) return
  for (const line of scene.querySelectorAll<HTMLElement | SVGElement>('[data-light-line]')) {
    const number = Number(line.dataset['lightLine'])
    line.animate(
      { ...pressed(number), offset: 0.4 },
      { duration: LASTS_MS, delay: after + (number - 1) * next, easing: 'ease-in-out' },
    )
  }
}

/** a press on one of these is meant for it, and not for the ground */
const KEYS = 'a, button, input, textarea, select, label, [role="button"], [contenteditable]'

export function useLight(
  scene: RefObject<HTMLElement | SVGElement | null>,
  {
    waiting = false,
    still = false,
    pageOf,
    shine = say,
    press,
  }: {
    readonly waiting?: boolean
    /** a picture of them, which answers nobody */
    readonly still?: boolean
    /** where the pointer is followed and presses are heard, unless it is what the scene is laid in */
    readonly pageOf?: (scene: HTMLElement | SVGElement) => HTMLElement | null
    /** draws the light, where no stylesheet does */
    readonly shine?: (scene: HTMLElement | SVGElement, light: Light) => void
    /** what a press on the ground does, unless it goes out like every other, whatever was pressed */
    readonly press?: (scene: HTMLElement | SVGElement) => void
  },
): void {
  /** puts the light out for as long as something is waited for */
  const out = useRef<(waits: boolean) => void>(undefined)
  const own = useRef({ pageOf, shine, press })
  useEffect(() => {
    const at = scene.current
    if (still || at === null || window.matchMedia(REDUCE).matches) return
    const { pageOf: found, shine: draw, press: goes } = own.current
    const page = found === undefined ? at.parentElement : found(at)
    if (page === null) return
    const over = new AbortController()
    const { signal } = over
    page.addEventListener(
      'pointerdown',
      ({ target }) => {
        if (goes === undefined) sendOut(at)
        else if (!(target instanceof Element && target.closest(KEYS) !== null)) goes(at)
      },
      { signal, passive: true },
    )
    if (!window.matchMedia(POINTER).matches) return () => over.abort()

    // where the light is and where it is wanted: in the scene in lengths, and
    // away from the middle of the window in halves of it
    const now = { x: 0, y: 0, across: 0, down: 0, near: 0 }
    const goal = { ...now }
    let waits = false
    let frame = 0
    let last = 0
    const step = (time: number) => {
      const seconds = Math.min(0.05, last === 0 ? 1 / 60 : (time - last) / 1000)
      last = time
      const pace = goal.near > now.near ? COMES : GOES
      now.near = towards(now.near, goal.near, pace, seconds)
      for (const key of ['x', 'y', 'across', 'down'] as const)
        now[key] = towards(now[key], goal[key], FOLLOWS, seconds)
      const arrived =
        Math.abs(goal.near - now.near) < THERE &&
        Math.abs(goal.across - now.across) < THERE &&
        Math.abs(goal.down - now.down) < THERE
      if (arrived) now.near = goal.near
      draw(at, {
        x: now.x,
        y: now.y,
        near: now.near,
        across: -now.across * now.near,
        // they lie flatter than the window is high
        down: -now.down * now.near * 0.62,
      })
      frame = arrived ? 0 : requestAnimationFrame(step)
      if (arrived) last = 0
    }
    const go = () => {
      if (frame === 0) frame = requestAnimationFrame(step)
    }
    page.addEventListener(
      'pointermove',
      (event) => {
        if (event.pointerType === 'touch') return
        const box = at.getBoundingClientRect()
        goal.x = event.clientX - box.left
        goal.y = event.clientY - box.top
        goal.across = (event.clientX / window.innerWidth - 0.5) * 2
        goal.down = (event.clientY / window.innerHeight - 0.5) * 2
        // it comes on where the pointer is, and does not travel there first
        if (now.near === 0) Object.assign(now, { ...goal, near: 0 })
        goal.near = waits ? 0 : 1
        go()
      },
      { signal, passive: true },
    )
    const leave = () => {
      goal.near = 0
      go()
    }
    page.addEventListener('pointerleave', leave, { signal, passive: true })
    out.current = (yes) => {
      waits = yes
      if (yes) leave()
    }
    return () => {
      over.abort()
      cancelAnimationFrame(frame)
      out.current = undefined
    }
  }, [scene, still])

  // The lines go back to where they lie by themselves: that is how the page that is
  // waited for begins.
  useEffect(() => {
    const at = scene.current
    if (!waiting || at === null || window.matchMedia(REDUCE).matches) return
    out.current?.(true)
    const again = setInterval(() => sendOut(at), AGAIN_MS)
    return () => {
      clearInterval(again)
      out.current?.(false)
    }
  }, [scene, waiting])
}
