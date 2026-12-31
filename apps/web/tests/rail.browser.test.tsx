import { describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { UsersIcon } from 'lucide-react'
import { Rail, RailEntry, RailList } from '@qualy/ui/rail'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// A rail that has more in it than the window has room for: it scrolls without
// a bar, so its ends say that there is more, and what is open is seen.

const NAMES = Array.from({ length: 20 }, (_, at) => `Entry ${String(at + 1)}`)

function Beside({ open, tall }: { open: number; tall: number }) {
  return (
    <UiProvider scheme="light">
      <div style={{ display: 'flex', width: 236, height: tall }}>
        <Rail label="Rail">
          <RailList label="Entries" scrolls>
            {NAMES.map((name, at) => (
              <RailEntry
                key={name}
                id={name}
                icon={<UsersIcon size={16} />}
                label={name}
                chosen={at === open}
              />
            ))}
          </RailList>
        </Rail>
      </div>
    </UiProvider>
  )
}

const list = () => page.getByRole('navigation', { name: 'Entries' }).element() as HTMLElement
const entries = () => [...list().querySelectorAll<HTMLElement>('[data-rail-entry]')]
/** how much is faded at the top and at the foot */
const ends = () => {
  const [above = 0, below = 0] = [
    ...getComputedStyle(list()).maskImage.matchAll(/(\d+(?:\.\d+)?)px/g),
  ].map(([, much]) => Number(much))
  return { above, below }
}
/** it is held at the open entry for the moment it comes in */
const free = () => expect.poll(() => getComputedStyle(list()).scrollSnapType).toBe('none')
/** how far one of them stands from the top and from the foot of its room */
const clear = (at: number) => {
  const [room, one] = [list().getBoundingClientRect(), entries()[at]!.getBoundingClientRect()]
  return Math.min(one.top - room.top, room.bottom - one.bottom)
}

describe('a rail longer than its room', () => {
  it('fades out where there is more of it, and nowhere once all of it is there', async () => {
    const { rerender } = await render(<Beside open={0} tall={400} />)
    await expect.poll(ends).toEqual({ above: 0, below: 44 })
    await free()
    // it comes over the first of them no faster than that goes out of sight
    list().scrollTop = 10
    await expect.poll(ends).toEqual({ above: 10, below: 44 })
    list().scrollTop = 200
    await expect.poll(ends).toEqual({ above: 44, below: 44 })
    list().scrollTop = list().scrollHeight
    await expect.poll(ends).toEqual({ above: 44, below: 0 })
    await rerender(<Beside open={0} tall={1200} />)
    await expect.poll(() => getComputedStyle(list()).maskImage).toBe('none')
  })

  it('has every entry as tall as in a room with place for all', async () => {
    const { rerender } = await render(<Beside open={0} tall={1200} />)
    const tall = () => entries().map((one) => one.getBoundingClientRect().height)
    const whole = tall()
    await rerender(<Beside open={0} tall={300} />)
    expect(tall()).toEqual(whole)
  })

  it('shows the open one, whichever that is, clear of what fades', async () => {
    const { rerender } = await render(<Beside open={14} tall={400} />)
    await expect.poll(() => clear(14)).toBeGreaterThanOrEqual(43)
    await free()
    await rerender(<Beside open={5} tall={400} />)
    await expect.poll(() => clear(5)).toBeGreaterThanOrEqual(43)
    await rerender(<Beside open={5} tall={200} />)
    await expect.poll(() => clear(5)).toBeGreaterThanOrEqual(43)
    // the last has nothing after it that could fade
    await rerender(<Beside open={19} tall={400} />)
    await expect.poll(() => clear(19)).toBeGreaterThanOrEqual(0)
    await expect.poll(() => ends().below).toBe(0)
    // but a reader who looks at the others is left there
    list().scrollTop = 0
    await rerender(<Beside open={19} tall={380} />)
    await expect.poll(() => ends()).toEqual({ above: 0, below: 44 })
    expect(list().scrollTop).toBe(0)
  })
})
