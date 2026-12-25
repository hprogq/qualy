import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { page } from 'vitest/browser'
import { UiProvider } from '@qualy/ui/provider'
import { Ring, type RingTone } from '@qualy/ui/ring'
import '../src/app.css'

// How far along something is, as a ring of pieces: however many there are,
// the ring keeps its size and its pieces stay apart.

const TONES: readonly RingTone[] = ['settled', 'ink', 'due', 'past', 'ahead']
const drawn = () => [...document.querySelectorAll<SVGCircleElement>('[data-slot="ring"] circle')]
const parts = (circle: SVGCircleElement) =>
  circle.getAttribute('stroke-dasharray')!.split(' ').map(Number) as [number, number]

const show = (scheme: 'light' | 'dark', ...rings: readonly React.ReactNode[]) =>
  render(<UiProvider scheme={scheme}>{rings}</UiProvider>)

describe('the ring', () => {
  it.each([1, 3, 10, 24])('divides itself into %i pieces that never touch', async (many) => {
    await show(
      'light',
      <Ring key="r" size={20} pieces={Array.from({ length: many }, () => 'ink')} />,
    )
    const pieces = drawn()
    expect(pieces).toHaveLength(many)
    const [length, around] = parts(pieces[0]!)
    // a single step is a whole ring; of more, each leaves a gap no wider than itself
    if (many === 1) expect(length).toBeCloseTo(around, 1)
    else {
      expect(length).toBeLessThan(around / many)
      expect(around / many - length).toBeLessThanOrEqual(length)
    }
    const box = document.querySelector('[data-slot="ring"]')!.getBoundingClientRect()
    expect([box.width, box.height]).toEqual([20, 20])
  })

  it.each(['light', 'dark'] as const)(
    'gives each tone a colour of its own in the %s',
    async (scheme) => {
      await show(scheme, <Ring key="r" size={60} pieces={TONES} />)
      const colours = drawn().map((one) => getComputedStyle(one).stroke)
      expect(new Set(colours).size).toBe(TONES.length)
      expect(colours).not.toContain('none')
    },
  )

  it('is told to whoever cannot see it, or left to the words beside it', async () => {
    await show(
      'light',
      <Ring key="said" size={60} pieces={['ink', 'ahead']} words="1/2" label="one of two" />,
      <Ring key="quiet" size={20} pieces={['settled']} mark="check" />,
    )
    await expect.element(page.getByRole('img', { name: 'one of two' })).toBeVisible()
    expect(document.querySelectorAll('[data-slot="ring"][aria-hidden="true"]')).toHaveLength(1)
  })

  it('is dashes for what has not begun', async () => {
    await show('light', <Ring key="r" size={20} pieces={[]} faint />)
    expect(drawn().length).toBeGreaterThan(5)
    expect(drawn().every((one) => one.dataset['tone'] === 'faint')).toBe(true)
  })
})
