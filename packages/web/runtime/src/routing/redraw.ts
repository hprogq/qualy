'use client'
import { useCallback } from 'react'
import { useRevalidator } from 'react-router'

// Having what is open drawn again by the server.
//
// Going to the address one is already at is not that. What a phone's back key
// leaves - a drawer, a window over the page - keeps its place in the history
// under the address of the page it lies over, and the router cannot tell such a
// step from a page asked for anew: every drawer that opened, and every one that
// closed, waited for the whole document to be drawn again behind it. So whoever
// wants that says so, here, and nothing else is taken for it
// (routing/revalidation.ts).

let asking = 0

/** whether somebody asked for what is open to be drawn again, and it is not yet */
export const redrawAsked = (): boolean => asking > 0

/** a step in the history that is meant to have the page drawn again, though it leads nowhere else */
export const asRedraw = async (step: () => void | Promise<void>): Promise<void> => {
  asking += 1
  try {
    await step()
  } finally {
    asking -= 1
  }
}

export function useRedraw() {
  const { revalidate, state } = useRevalidator()
  const redraw = useCallback(() => asRedraw(revalidate), [revalidate])
  return { redraw, drawing: state !== 'idle' }
}
