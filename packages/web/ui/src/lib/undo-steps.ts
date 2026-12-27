// Something as it is being written, and the way back through what was done.
//
// A browser can take back what was typed into one box and nothing else, while
// a row deleted or a table pasted over another is just what somebody wants
// back. So what is written keeps its own steps: everything typed into one
// place is one of them, and so is every other change.

const STEPS_MOST = 100

export interface Steps<T> {
  /** as it stands */
  readonly now: T
  readonly past: readonly T[]
  readonly ahead: readonly T[]
  /** the place the last step was typed into; the next letter in it is the same step */
  readonly typing: string | null
}

/** with nothing done to it yet */
export const begun = <T>(now: T): Steps<T> => ({ now, past: [], ahead: [], typing: null })

export const changedTo = <T>(steps: Steps<T>, next: T, typing: string | null = null): Steps<T> =>
  next === steps.now
    ? steps
    : {
        now: next,
        past:
          typing !== null && typing === steps.typing
            ? steps.past
            : [...steps.past, steps.now].slice(-STEPS_MOST),
        ahead: [],
        typing,
      }

export const undone = <T>(steps: Steps<T>): Steps<T> => {
  const last = steps.past.at(-1)
  return last === undefined
    ? steps
    : {
        now: last,
        past: steps.past.slice(0, -1),
        ahead: [steps.now, ...steps.ahead],
        typing: null,
      }
}

export const redone = <T>(steps: Steps<T>): Steps<T> => {
  const [next, ...ahead] = steps.ahead
  return next === undefined
    ? steps
    : { now: next, past: [...steps.past, steps.now], ahead, typing: null }
}
