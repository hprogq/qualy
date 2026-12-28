import { expect, it } from 'vitest'
import { page } from 'vitest/browser'
import { renderToString } from 'react-dom/server'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { AtWidth } from '@qualy/ui/at-width'
import type { DrawnFor } from '@qualy/ui/drawn-width'
import { DrawnWidth, useIsMobile, useMediaQuery } from '@qualy/ui/use-mobile'

function PointerShape() {
  return (
    <output
      data-beside={String(useMediaQuery('(min-width: 64rem)', true))}
      data-fine={String(useMediaQuery('(pointer: fine)', true))}
      data-phone={String(useIsMobile())}
    />
  )
}

it('hydrates the server workbench shape before reading the actual viewport and pointer', async () => {
  await page.viewport(390, 844)
  const host = document.createElement('div')
  document.body.append(host)
  host.innerHTML = renderToString(<PointerShape />)
  const first = host.querySelector('output')!
  expect(first.dataset).toMatchObject({ beside: 'true', fine: 'true', phone: 'false' })
  const errors: unknown[] = []
  const root = hydrateRoot(host, <PointerShape />, {
    onRecoverableError: (error) => errors.push(error),
  })
  try {
    await expect
      .poll(() => first.dataset)
      .toMatchObject({
        beside: 'false',
        phone: 'true',
        fine: String(matchMedia('(pointer: fine)').matches),
      })
    expect(host.querySelector('output')).toBe(first)
    expect(errors).toEqual([])

    await page.viewport(1440, 900)
    await expect.poll(() => first.dataset).toMatchObject({ beside: 'true', phone: 'false' })
  } finally {
    root.unmount()
    host.remove()
    await page.viewport(1280, 800)
  }
})

function Shapes({ width }: { width: DrawnFor | undefined }) {
  return (
    <DrawnWidth value={width}>
      <AtWidth below={768}>
        <p>hand</p>
      </AtWidth>
      <AtWidth from={768}>
        <p>desk</p>
      </AtWidth>
      <PointerShape />
    </DrawnWidth>
  )
}

it.each([
  ['drawn for this window', { px: 390, said: true }, ['hand']],
  ['drawn by a browser name that fits it', { px: 390, said: false }, ['hand', 'desk']],
  ['drawn for another window', { px: 1440, said: true }, ['desk']],
  ['drawn for nobody in particular', undefined, ['hand', 'desk']],
] as const)('draws the shapes it has to, and one of them stays: %s', async (_, width, shapes) => {
  await page.viewport(390, 844)
  const host = document.createElement('div')
  document.body.append(host)
  host.innerHTML = renderToString(<Shapes width={width} />)
  const drawn = () => [...host.querySelectorAll('p')].map((one) => one.textContent)
  expect(drawn()).toEqual(shapes)
  // whatever the html carries, the stylesheet never shows two
  if (shapes.length === 2)
    expect([...host.querySelectorAll('p')].filter((one) => one.checkVisibility())).toHaveLength(1)
  const phone = host.querySelector('output')!.dataset.phone
  expect(phone).toBe(String(width !== undefined && width.px < 768))
  const errors: unknown[] = []
  const root = hydrateRoot(host, <Shapes width={width} />, {
    onRecoverableError: (error) => errors.push(error),
  })
  try {
    await expect.poll(drawn).toEqual(['hand'])
    expect(errors).toEqual([])
  } finally {
    root.unmount()
    host.remove()
    await page.viewport(1280, 800)
  }
})

it('is the same part where it exists anyway, and comes and goes at the other widths', async () => {
  const list = (everywhere: boolean) => (
    <AtWidth from={768} everywhere={everywhere}>
      <input aria-label="list" />
    </AtWidth>
  )
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const field = () => host.querySelector<HTMLInputElement>('input')
  const draw = (everywhere: boolean) => flushSync(() => root.render(list(everywhere)))
  try {
    await page.viewport(1280, 800)
    draw(false)
    const first = field()!
    first.value = 'half a word'
    draw(true)
    draw(false)
    expect(field()).toBe(first)
    expect(field()!.value).toBe('half a word')
    await page.viewport(390, 844)
    await expect.poll(field).toBeNull()
    draw(true)
    expect(field()!.checkVisibility()).toBe(true)
  } finally {
    root.unmount()
    host.remove()
    await page.viewport(1280, 800)
  }
})
