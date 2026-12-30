import { useEffect, useRef, type RefObject } from 'react'

// What the sheets do for whoever is at the page.
//
// A pointer is a light held over them: the lines near it are drawn stronger, and
// the sheets shift against it, the further back the further, as things do that lie
// at different depths. It is the stylesheet that lays them; this says where the
// pointer is, for as long as it takes to come to rest there, and then nothing runs.
// A press goes out through the lines from sheet to sheet, and while something is
// waited for it does so again and again.
//
// A finger is no light, and whoever asks for less motion is shown none of it.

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

const towards = (now: number, goal: number, pace: number, seconds: number) =>
  now + (goal - now) * (1 - Math.exp(-pace * seconds))

const ripple = (scene: HTMLElement) => {
  for (const line of scene.querySelectorAll<HTMLElement>('[data-sheaf-line]'))
    line.animate(
      { borderColor: ['color-mix(in srgb, var(--q-foreground) 26%, transparent)'], offset: 0.4 },
      {
        duration: LASTS_MS,
        delay: (Number(line.dataset['sheafLine']) - 1) * NEXT_MS,
        easing: 'ease-in-out',
      },
    )
}

export function useLight(
  scene: RefObject<HTMLElement | null>,
  { waiting, still }: { readonly waiting: boolean; readonly still: boolean },
): void {
  /** puts the light out for as long as something is waited for */
  const out = useRef<(waits: boolean) => void>(undefined)
  useEffect(() => {
    const at = scene.current
    const page = at?.parentElement
    if (still || at === null || !page || window.matchMedia(REDUCE).matches) return
    const over = new AbortController()
    const { signal } = over
    page.addEventListener('pointerdown', () => ripple(at), { signal, passive: true })
    if (!window.matchMedia(POINTER).matches) return () => over.abort()

    // where the light is and where it is wanted: across the page in lengths, and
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
      const say = (name: string, value: string) => at.style.setProperty(name, value)
      say('--sheaf-hand-x', `${now.x.toFixed(1)}px`)
      say('--sheaf-hand-y', `${now.y.toFixed(1)}px`)
      say('--sheaf-near', now.near.toFixed(3))
      say('--sheaf-x', (-now.across * now.near).toFixed(4))
      // they lie flatter than the window is high
      say('--sheaf-y', (-now.down * now.near * 0.62).toFixed(4))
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
        goal.x = event.pageX
        goal.y = event.pageY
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

  // The sheets go back to where they lie by themselves: that is how the page that is
  // waited for begins.
  useEffect(() => {
    const at = scene.current
    if (!waiting || at === null || window.matchMedia(REDUCE).matches) return
    out.current?.(true)
    const again = setInterval(() => ripple(at), AGAIN_MS)
    return () => {
      clearInterval(again)
      out.current?.(false)
    }
  }, [scene, waiting])
}
