import { describe, expect, it } from 'vitest'
import { render } from 'vitest-browser-react'
import { Markdown } from '@qualy/ui/markdown'
import { UiProvider } from '@qualy/ui/provider'
import '../src/app.css'

// Markdown somebody else wrote - a model's reply - drawn as the product's
// own elements, and nothing in it able to reach past the text: raw HTML
// stays characters, a script link loses its address, and an image is never
// requested, because drawing it would send its URL off without a click.

const show = (source: string) =>
  render(
    <UiProvider scheme="light">
      <Markdown>{source}</Markdown>
    </UiProvider>,
  )

describe('Markdown', () => {
  it('draws emphasis, lists, code and tables as elements', async () => {
    const view = await show(
      [
        'Created **one draft**.',
        '',
        '- merged count',
        '- capped at `-6`',
        '',
        '| case | expected |',
        '| --- | --- |',
        '| four absences | -2 |',
      ].join('\n'),
    )
    const root = view.container.querySelector('[data-slot="markdown"]')!
    expect(root.querySelector('strong')?.textContent).toBe('one draft')
    expect(root.querySelectorAll('li')).toHaveLength(2)
    expect(root.querySelector('code')?.textContent).toBe('-6')
    expect(root.querySelector('td')?.textContent).toBe('four absences')
    expect(root.textContent).not.toContain('**')
  })

  it('keeps raw html as text and never requests an image', async () => {
    const view = await show(
      '<img src="https://example.invalid/a.png" onerror="alert(1)">\n\n![receipt](https://example.invalid/leak?q=1)',
    )
    const root = view.container.querySelector('[data-slot="markdown"]')!
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toContain('receipt')
  })

  it('strips a script address from a link', async () => {
    const view = await show('[open](javascript:alert(1)) and [docs](https://example.invalid/d)')
    const links = [...view.container.querySelectorAll('a')]
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['', 'https://example.invalid/d'])
    expect(links[1]?.getAttribute('rel')).toBe('noreferrer noopener')
  })
})
