'use client'
import { ViewTransition, type ReactNode } from 'react'
import { FreshPage } from '@qualy/ui/fresh-page'

// Going from one page to the next.
//
// The two are on screen together for a moment, one letting go of the place
// the other takes: what is the same in both - the ground, the edges of a
// sheet - does not change at all while it lasts, and what is not crosses
// over. A page that came up out of nothing, once the one before it had been
// taken away, was a white page between every two of them.
//
// The browser does it with pictures of the two, so nothing waits for it: the
// new page is there, and hears a press, from the first frame. A document
// that is opened has nothing to cross over from and is simply there, and
// going nowhere - a filter, a tab, a claim after the last - is not this.
//
// How long it takes, and that a reader who asked for less motion is not shown
// it, is said where the document's own styles are (apps/web/src/app.css,
// `qualy-page`): the pictures belong to no component a style could be put on.

/** what fills the frames, by which page it is: another page crosses over with this one */
export function PageTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition name="qualy-page" share="qualy-page" default="none">
      <FreshPage>{children}</FreshPage>
    </ViewTransition>
  )
}
