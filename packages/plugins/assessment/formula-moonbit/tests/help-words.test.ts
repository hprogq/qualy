import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HELP } from '../src/client/help-words.ts'

/** what `moonbit/formula` says in its comments of everything a formula can use */
const said = (): ReadonlySet<string> => {
  const directory = new URL('../moonbit/formula/', import.meta.url)
  const texts = fs
    .readdirSync(directory)
    .filter((name) => name.endsWith('.mbt'))
    .map((name) => fs.readFileSync(new URL(name, directory), 'utf8'))
  return new Set(
    texts.flatMap((text) =>
      [...text.matchAll(/((?:^\/\/\/(?!\|).*\n)+)(?:pub|struct)/gm)].map(([, comment]) =>
        comment!
          .replace(/^\/\/\/ ?/gm, '')
          .trim()
          .replace(/\s+/g, ' '),
      ),
    ),
  )
}

describe('the words of the library', () => {
  it('are known one by one, and no others', () => {
    expect(new Set(Object.keys(HELP))).toEqual(said())
  })

  it('can be said in both languages', () => {
    for (const words of Object.values(HELP)) {
      expect(words({}, { locale: 'zh-CN' })).not.toBe(words({}, { locale: 'en-US' }))
    }
  })
})
