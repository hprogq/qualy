// Whether the front page is saying where the round is right now.
//
// On a phone the page opens with the stage in force and what is left of it, and
// the head of the window would say the same a finger's width above it. So the
// head keeps to the name of the round there, and takes the stage over as the
// page's own goes by. Null while no front page has said either.

let says: boolean | null = null
const heard = new Set<() => void>()

export const frontSays = () => says
export const frontSaysChanged = (tell: () => void) => {
  heard.add(tell)
  return () => {
    heard.delete(tell)
  }
}
export const sayAtFront = (next: boolean | null) => {
  if (says === next) return
  says = next
  for (const tell of heard) tell()
}
