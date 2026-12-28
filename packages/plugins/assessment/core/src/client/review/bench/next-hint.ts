import { scrollMotion } from '../pointer.ts'

/** the one that was gone to last, so that the next press goes on from there */
let last: HTMLElement | null = null

/** brings the next field that has to be looked at into sight, and begins again after the last */
export const nextHint = (): void => {
  const odd = [...document.querySelectorAll<HTMLElement>('[data-odd]')].filter(
    (row) => row.offsetParent !== null,
  )
  const row = odd[(last === null ? -1 : odd.indexOf(last)) + 1] ?? odd[0]
  if (row === undefined) return
  last = row
  row.scrollIntoView({ block: 'center', behavior: scrollMotion() })
  row.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
}
