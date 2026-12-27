import type * as stylexUnpluginModule from '@stylexjs/unplugin/vite'

// What a finger does to a rule written for a pointer.
//
// A finger hovers over nothing. A touch screen takes a tap for a pointer that
// came to rest, and leaves it there: a line stayed grey from the moment it was
// pressed until something else was, which reads as a line that is still being
// pressed, and gave no sign during the press itself. So what a pointer does by
// resting on something a finger does by pressing it, for as long as it presses.
//
// Written once, where the rules of the whole product are put together, rather
// than beside each of two hundred of them. A control that is only shown while
// its line is hovered over is left alone: a tap on the line is the one way a
// finger has of bringing it out.

type Options = NonNullable<Parameters<(typeof stylexUnpluginModule)['default']['default']>[0]>
type Visitor = NonNullable<NonNullable<Options['lightningcssOptions']>['visitor']>

/** as much of a rule as is looked at here, in the shape the compiler of the stylesheet has it */
interface StyleRule {
  readonly type: 'style'
  readonly value: {
    readonly selectors: unknown
    readonly declarations?: {
      readonly declarations?: readonly { readonly property: string }[]
      readonly importantDeclarations?: readonly { readonly property: string }[]
    }
    readonly loc: { readonly line: number }
  }
}

const SHOWS = new Set(['opacity', 'visibility', 'display'])

/** the line a rule is said to stand on once it was seen to: the rules handed back are gone through as well */
const DONE = 4_294_967_294

const where = (hover: 'hover' | 'none') => ({
  mediaQueries: [
    {
      mediaType: 'all' as const,
      condition: {
        type: 'feature' as const,
        value: {
          type: 'plain' as const,
          name: 'hover' as const,
          value: { type: 'ident' as const, value: hover },
        },
      },
    },
  ],
})

export const touchStyles = {
  Rule: {
    style(rule: StyleRule) {
      const { selectors, declarations, loc } = rule.value
      if (loc.line === DONE || !JSON.stringify(selectors).includes('"kind":"hover"'))
        return undefined
      const said = [
        ...(declarations?.declarations ?? []),
        ...(declarations?.importantDeclarations ?? []),
      ]
      if (said.some(({ property }) => SHOWS.has(property))) return undefined
      const seen = { ...loc, line: DONE }
      // what is not there is given as null, and cannot be handed back as that
      const again = (press: boolean) => {
        const text = JSON.stringify(
          { ...rule, value: { ...rule.value, loc: seen } },
          (_key, value) => (value === null ? undefined : (value as unknown)),
        )
        return JSON.parse(
          press ? text.replaceAll('"kind":"hover"', '"kind":"active"') : text,
        ) as StyleRule
      }
      const media = (hover: 'hover' | 'none', one: StyleRule) => ({
        type: 'media' as const,
        value: { query: where(hover), rules: [one], loc: seen },
      })
      return [media('hover', again(false)), media('none', again(true))]
    },
  },
} as unknown as Visitor
