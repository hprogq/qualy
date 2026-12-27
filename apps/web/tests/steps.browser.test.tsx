import { afterEach, describe, expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'
import { Steps } from '@qualy/ui/steps'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// A strip of steps across a sheet, on a phone.

const mount = (ui: React.ReactNode) => render(<UiProvider scheme="light">{ui}</UiProvider>)
const box = (element: Element) => element.getBoundingClientRect()
const found = async (locator: ReturnType<typeof page.getByTestId>) => {
  await expect.element(locator).toBeInTheDocument()
  return locator.element()
}

afterEach(async () => {
  await page.viewport(1280, 800)
})

describe('a strip of steps', () => {
  it('reaches the last dot to the end of the strip, leaving no room after it', async () => {
    await page.viewport(360, 740)
    await mount(
      <div data-testid="strip" style={{ width: 320 }}>
        <Steps steps={['Basics', 'Phases']} current={0} />
      </div>,
    )
    const strip = box(await found(page.getByTestId('strip')))
    const last = box(await found(page.getByText('2')))
    expect(strip.right - last.right).toBeLessThan(2)
  })
})
