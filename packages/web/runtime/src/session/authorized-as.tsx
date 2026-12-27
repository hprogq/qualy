'use client'
import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { useRedraw } from '../routing/redraw.ts'
import { sharedContext } from '../shared-context.ts'

// Whether the frames on screen still say what the reader may do
// (docs/adr/0012-rsc-data-mode.md).
//
// A page of the same round is drawn on its own, inside frames that were
// drawn with an earlier manifest (routing/revalidation.ts). The page is drawn
// for the manifest of now, and brings its stamp along: where that is another
// than the frames', a page was granted or taken away since, and the document
// is drawn again behind the page the reader is already on.

/** what the frames around this were drawn for */
export const FramesStamp = sharedContext<string | undefined>('authorized-as', undefined)

/** what the frames under this were drawn for */
export function AuthorizedAs({
  stamp,
  children,
}: {
  stamp: string | undefined
  children: ReactNode
}) {
  return <FramesStamp value={stamp}>{children}</FramesStamp>
}

/** what a page drawn on its own was drawn for */
export function DrawnFor({ stamp }: { stamp: string }) {
  const frames = useContext(FramesStamp)
  const { redraw } = useRedraw()
  // once for each stamp: were the two never to agree, it is asked no more
  const asked = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (frames === undefined || frames === stamp || asked.current === stamp) return
    asked.current = stamp
    void redraw()
  }, [frames, stamp, redraw])
  return null
}
