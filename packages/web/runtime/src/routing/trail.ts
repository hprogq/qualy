// The addresses the reader came by in this document, in the order of the browser's
// own history: what the key of the browser goes back to. The browser does not tell a
// page that everywhere yet (`navigation.entries()`), and a page that has a way back of
// its own must not add a step where the reader wants to take one back.

interface Step {
  readonly key: string
  readonly href: string
}

const trail: Step[] = []
let at = -1

/** said of every address as it comes on screen, with how it came there */
export const walked = (how: 'POP' | 'PUSH' | 'REPLACE', key: string, href: string): void => {
  const here = { key, href }
  if (trail[at]?.key === key) {
    trail[at] = here
    return
  }
  if (how === 'REPLACE' && at >= 0) {
    trail[at] = here
    return
  }
  if (how === 'PUSH') {
    // whatever was ahead of it is gone from the browser's history as well
    trail.splice(at + 1, trail.length, here)
    at = trail.length - 1
    return
  }
  const known = trail.findIndex((step) => step.key === key)
  if (known >= 0) {
    at = known
    trail[at] = here
    return
  }
  // from before this document: nobody knows what is on either side of it
  trail.splice(0, trail.length, here)
  at = 0
}

/** the address one step back, where it is known */
export const stepBefore = (): string | undefined => trail[at - 1]?.href
