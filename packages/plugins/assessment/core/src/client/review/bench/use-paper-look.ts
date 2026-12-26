import { useState } from 'react'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import type { PaperLook } from './Middle.tsx'
import { type PaperZoom, paperZoom } from './paper-zoom.ts'

// How the papers are looked at, for as long as the document is open: a claim
// may be another page than the one before it, drawn anew, and what the reader
// set on that one holds on this one as well.

interface Kept {
  readonly zoom: PaperZoom
  look: PaperLook
}

const kept = new WeakMap<QueryClient, Kept>()

export const usePaperLook = () => {
  const cache = useQueryClient()
  let mine = kept.get(cache)
  if (mine === undefined) {
    mine = { zoom: paperZoom(), look: { wide: false } }
    kept.set(cache, mine)
  }
  const own = mine
  const [look, show] = useState(own.look)
  return {
    zoom: own.zoom,
    look,
    setLook: (next: PaperLook) => {
      own.look = next
      show(next)
    },
  }
}
