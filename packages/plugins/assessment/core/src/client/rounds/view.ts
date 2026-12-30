import { useSyncExternalStore } from 'react'
import { FEW } from './round.ts'

// How the page of rounds was last looked at: one round in front of the others,
// or all of them as a table. And how it was laid out then, for what stands in
// its place while it is on its way to be the shape of what comes.
//
// Kept by the browser and said with every request, as the width of its window
// and the appearance it was told to use are, so that the page comes the way
// its reader left it from the first frame (docs/adr/0012-rsc-data-mode.md).
// A few words out of a short list, about nobody.

export type RoundsView = 'front' | 'list'

export interface Drawn {
  readonly view: RoundsView
  /** the others that stood beside it: so few in the corner, none at all, or a side of the page */
  readonly beside: number | 'side'
  /** whether its reader may make another round, which has a key at the head */
  readonly creates: boolean
}

const COOKIE = 'qualy-rounds'

const written = ({ view, beside, creates }: Drawn): string =>
  [view, ...(beside === 0 ? [] : [String(beside)]), ...(creates ? ['new'] : [])].join('.')

const read = (words: string): Drawn => {
  const said = words.split('.')
  return {
    view: said.includes('list') ? 'list' : 'front',
    beside: said.includes('side')
      ? 'side'
      : (Array.from({ length: FEW }, (_, at) => at + 1).find((few) => said.includes(String(few))) ??
        0),
    creates: said.includes('new'),
  }
}

const saidIn = (cookies: string | undefined): string =>
  (cookies ?? '')
    .split(/;\s*/)
    .find((one) => one.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1) ?? ''

/** what a request says, or a page's own cookies; the first of everything where that is nothing */
export const drawnSaid = (cookies: string | undefined): Drawn => read(saidIn(cookies))

// what was chosen and seen on this page counts on it even where a browser keeps nothing
let last: string | undefined
const heard = new Set<() => void>()
const now = (): string => last ?? saidIn(document.cookie)

const keep = (next: Drawn): void => {
  const words = written(next)
  if (words === now()) return
  last = words
  document.cookie = `${COOKIE}=${words}; Path=/; Max-Age=31536000; SameSite=Lax`
  for (const tell of heard) tell()
}

export const chooseView = (view: RoundsView): void => keep({ ...read(now()), view })

/** how the page is laid out by what there is to show, for the next time it is waited for */
export const keepLayout = (layout: Pick<Drawn, 'beside' | 'creates'>): void =>
  keep({ ...read(now()), ...layout })

const subscribe = (tell: () => void) => {
  heard.add(tell)
  return () => {
    heard.delete(tell)
  }
}

/** `drawn` is how a server drew the page, which its first frame in the browser is as well */
export const useDrawn = (drawn: Drawn): Drawn =>
  read(useSyncExternalStore(subscribe, now, () => written(drawn)))
