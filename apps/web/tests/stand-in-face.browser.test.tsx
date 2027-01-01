import { beforeAll, describe, expect, it } from 'vitest'
import '@qualy/ui/fonts.css'
import '../src/app.css'

// The face a page is set in until its own has come. Whatever it sets is as long and
// as high as it will be, so nothing moves when the two change places.

// As large as this, because some systems set every letter on a whole pixel: at a
// size a page is read in, that is as much as what is measured here.
const SIZE = 1000

const set = (text: string, css: string) => {
  const line = document.createElement('span')
  line.style.cssText = `position: absolute; white-space: pre; font-size: ${SIZE}px; ${css}`
  line.textContent = text
  document.body.append(line)
  const { width, height } = line.getBoundingClientRect()
  line.remove()
  return { width, height }
}

describe('the face that stands in', () => {
  beforeAll(async () => {
    await Promise.all(['400', '600'].map((weight) => document.fonts.load(`${weight} 16px Inter`)))
  })

  it('is asked for right after the face of the product', () => {
    expect(getComputedStyle(document.documentElement).fontFamily).toMatch(
      /^"?Inter"?, "Inter stand-in", /,
    )
  })

  it.each([
    { what: 'a record', text: '00000000000000', css: 'font-variant-numeric: tabular-nums' },
    { what: 'a date', text: '2026.12.30 18:00', css: 'font-variant-numeric: tabular-nums' },
    { what: 'a sentence', text: 'Signs out after a while without activity', css: '' },
    { what: 'a title', text: 'Other ways to sign in', css: 'font-weight: 600' },
    {
      what: 'a figure in a title',
      text: '128',
      css: 'font-weight: 600; font-variant-numeric: tabular-nums',
    },
  ])('sets $what as long and as high as that does', ({ text, css }) => {
    const own = set(text, `font-family: Inter; ${css}`)
    const other = set(text, `font-family: 'Inter stand-in'; ${css}`)
    expect(Math.abs(other.width / own.width - 1)).toBeLessThan(0.03)
    expect(Math.abs(other.height - own.height)).toBeLessThanOrEqual(SIZE / 100)
  })
})
