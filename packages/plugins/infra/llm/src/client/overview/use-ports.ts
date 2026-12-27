import { type RefObject, useLayoutEffect, useState } from 'react'

// Where the wires begin and end. Both columns begin at one height, so every
// place is told from the top of the first ability.

/** as sizes.stylex.ts has them */
export const TALL = 84
export const GAP = 10
/** a provider before it is measured; only how far down its port may stand depends on it */
const PROVIDER = 260
/** no nearer to a corner of its card than this */
const CORNER = 32

export interface Ports {
  /** the middle of each ability */
  readonly from: readonly number[]
  /** where each provider begins, and how tall it is */
  readonly to: readonly { readonly top: number; readonly height: number }[]
}

const same = (a: Ports, b: Ports) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Measured once they stand, and whenever they come to stand otherwise. Until
 * then they are taken to be as tall as they are made to be: what a server
 * draws is right wherever no text runs over, and nothing moves.
 */
export const usePorts = (
  host: RefObject<HTMLElement | null>,
  many: { readonly abilities: number; readonly providers: number },
): Ports => {
  const [ports, setPorts] = useState<Ports>(() => ({
    from: Array.from({ length: many.abilities }, (_, at) => at * (TALL + GAP) + TALL / 2),
    to: Array.from({ length: many.providers }, (_, at) => ({
      top: at * (PROVIDER + 12),
      height: PROVIDER,
    })),
  }))
  useLayoutEffect(() => {
    const row = host.current?.closest<HTMLElement>('[data-plug]')
    if (row == null) return
    const measure = () => {
      const [abilities, providers] = ['ability', 'provider'].map((kind) =>
        [...row.querySelectorAll<HTMLElement>(`[data-${kind}]`)].map((card) =>
          card.getBoundingClientRect(),
        ),
      )
      const begins = abilities![0]?.top ?? 0
      const found: Ports = {
        from: abilities!.map(({ top, height }) => top - begins + height / 2),
        to: providers!.map(({ top, height }) => ({ top: top - begins, height })),
      }
      setPorts((now) => (same(now, found) ? now : found))
    }
    measure()
    const watch = new ResizeObserver(measure)
    for (const card of row.querySelectorAll('[data-ability], [data-provider]')) watch.observe(card)
    return () => watch.disconnect()
  }, [host, many.abilities, many.providers])
  return ports
}

/** where the port of a provider stands on its card: level with the abilities it answers for */
export const seatOf = ({ top, height }: Ports['to'][number], from: readonly number[]): number =>
  from.length === 0
    ? CORNER
    : Math.round(
        Math.min(
          Math.max(from.reduce((sum, one) => sum + one, 0) / from.length - top, CORNER),
          Math.max(CORNER, height - CORNER),
        ),
      )
