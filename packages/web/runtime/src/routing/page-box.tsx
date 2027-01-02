'use client'
import type { ReactNode } from 'react'
import * as stylex from '@stylexjs/stylex'
import { FreshPage } from '@qualy/ui/fresh-page'
import { SteadyRoute } from './steady-route.tsx'

// What stands in the frames of a shell, by which page it is.
//
// Another page takes its place at once: there is nothing to see on the way, and
// nothing to wait for. The browser can cross from one to the other by pictures
// of the two, and did here for a while. It holds what is on screen still for as
// long, whatever moves by itself with it, hears no press in the meantime, and has
// the page after that wait until it is done: of ten presses in a row four were
// answered in time (docs/adr/0012-rsc-data-mode.md).
//
// The box is the page's column of its shell, held to the room of a screen that
// says it fills it (`ScreenFill`) and as long as any other.

const styles = stylex.create({
  page: {
    display: 'flex',
    minWidth: 0,
    minHeight: { default: 'auto', ':has([data-screen-fill])': 0 },
    flexDirection: 'column',
    flexGrow: 1,
    flexShrink: { default: 0, ':has([data-screen-fill])': 1 },
  },
})

export function PageBox({ children }: { children: ReactNode }) {
  return (
    <div data-slot="page" {...stylex.props(styles.page)}>
      <SteadyRoute>
        <FreshPage>{children}</FreshPage>
      </SteadyRoute>
    </div>
  )
}
