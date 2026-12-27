import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { touchStyles } from '../touch-styles.ts'

// What a finger does to a rule written for a pointer (touch-styles.ts), through
// the compiler that puts the stylesheet of the product together.

const { transform } = createRequire(import.meta.resolve('@stylexjs/unplugin/vite'))(
  'lightningcss',
) as {
  transform: (options: {
    filename: string
    code: Uint8Array
    minify: boolean
    visitor?: unknown
  }) => { code: Uint8Array }
}

const compiled = (css: string) =>
  new TextDecoder().decode(
    transform({
      filename: 'touch.css',
      code: new TextEncoder().encode(css),
      minify: true,
      visitor: touchStyles,
    }).code,
  )

describe('a rule for what a pointer rests on', () => {
  it('is one for a pointer, and one for a finger for as long as it presses', () => {
    expect(compiled('.line:hover{background-color:var(--hover)}')).toBe(
      '@media (hover:hover){.line:hover{background-color:var(--hover)}}' +
        '@media (hover:none){.line:active{background-color:var(--hover)}}',
    )
    // whatever it is held to besides, and wherever in it that is said
    expect(compiled('@media (width<48em){.a:hover:not(:disabled){color:red}}')).toBe(
      '@media (width<48em){@media (hover:hover){.a:hover:not(:disabled){color:red}}' +
        '@media (hover:none){.a:active:not(:disabled){color:red}}}',
    )
    expect(compiled('.b:where(.row:hover *){color:red}')).toBe(
      '@media (hover:hover){.b:where(.row:hover *){color:red}}' +
        '@media (hover:none){.b:where(.row:active *){color:red}}',
    )
  })

  it('stays as it is where it shows something, which a tap is the one way to bring out', () => {
    for (const rule of [
      '.key:where(.row:hover *){opacity:1}',
      '.key:where(.row:hover *){visibility:visible}',
      '.key:where(.row:hover *){display:flex}',
    ])
      expect(compiled(rule)).toBe(rule)
  })

  it('leaves every other rule alone, in the order it was in', () => {
    const others = '@layer a{.a{color:red}.a:active{color:#00f}.a:focus-visible{color:green}}'
    expect(compiled(others)).toBe(others)
  })
})
