// Code that did not come, and whether anybody wanted it (docs/architecture/web-release.md).
//
// Much of a page's code is fetched before there is a use for it: what opens over it,
// what says that something was done, the pages the reader may go to next. Nobody is
// waiting for that, and a file that did not come is fetched again when it is opened.
// Only when something cannot be drawn, or done, for want of its code can the page not
// go on, and only then is the reader told so. Told at the first file that did not come,
// they were stopped in what they were reading whenever a phone lost its network for a
// moment, over parts of the page they had not opened.
//
// Whoever asked for the code is given the error it failed with, and so is whoever comes
// to grief over it: a boundary that catches a render, a promise nobody was watching.
// The error is what the two are told apart by.

const missing = new WeakSet<object>()
const told = new Set<(error: unknown) => void>()

/** some code did not come, or failed as it was run, and this is what its asker is given */
export const codeIsMissing = (error: unknown): void => {
  if (typeof error === 'object' && error !== null) missing.add(error)
}

/** something could not be drawn or done: true where that was for want of its code */
export const cameToGrief = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null || !missing.has(error)) return false
  for (const tell of told) tell(error)
  return true
}

/** hears of code that did not come and was wanted; returns the way to stop */
export const whenCodeIsWanted = (tell: (error: unknown) => void): (() => void) => {
  told.add(tell)
  return () => told.delete(tell)
}
