// Whether the screen currently open fills the room between the shell's bars.
//
// Most screens do: a workbench scrolls each of its panes in its own place, and
// a sheet of paper what is on it. A page scroll around such a screen is a second
// scrollbar that moves the whole tool and the foot into view for nothing. So the
// screen says so, and the shell gives it exactly the height left between its
// bars, stops scrolling itself, and leaves its foot out. Any other is a page
// that grows with what it holds, and the shell scrolls it.
//
// The screen says so in its html, with one element where it decides its own
// shape:
//
//   <ScreenFill />
//
// and the shell's stylesheet answers it (`:has([data-screen-fill])`), so a
// page a server drew is laid out the way it will stay from its first frame,
// before any script has run, at whatever width the window is. A skeleton says
// it too - said only once the data arrives, the whole screen would move
// sideways by a scrollbar's room at that moment.

export function ScreenFill({
  cover = false,
}: {
  /** Take the whole window: the shell's bars and its rail stand down, there
   *  but not drawn, until the screen is left. A task gone through from end to
   *  end asks for this around a workspace, at every width; a tool with a head
   *  and a foot of its own asks for it on a phone (`phone`), where two bars of
   *  the shell's would leave it a third of the window less. Either has its own
   *  way back. */
  cover?: boolean | 'phone'
}) {
  return (
    <span
      hidden
      data-screen-fill=""
      data-screen-cover={cover === true ? '' : undefined}
      data-screen-cover-phone={cover === 'phone' ? '' : undefined}
    />
  )
}
