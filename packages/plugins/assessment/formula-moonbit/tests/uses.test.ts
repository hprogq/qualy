import { describe, expect, it } from 'vitest'
import { normalizeInputSchema } from '@qualy/value-schema'
import { argumentOf, renamedIn, usesIn } from '../src/compiler/uses.ts'

// Where a source reads what it is given, told from the text alone.

const parameters = normalizeInputSchema({
  type: 'object',
  additionalProperties: false,
  properties: {
    level: { type: 'string', enum: ['one'] },
    match: { type: 'integer', minimum: 0, maximum: 9 },
    rank: { type: 'integer', minimum: 1, maximum: 9 },
    year: { type: 'integer', minimum: 1, maximum: 9999 },
  },
  required: ['level', 'match', 'rank', 'year'],
})

/** the words of the source at every place it is said to read one */
const read = (source: string) => {
  const lines = source.split(/\r\n|\n/)
  return Object.fromEntries(
    Object.entries(usesIn({ source, parameters })).map(([name, places]) => [
      name,
      places.map(({ line, column, endColumn }) => {
        const words = lines[line - 1]!.slice(column - 1, endColumn - 1)
        return `${String(line)}: ${words}`
      }),
    ]),
  )
}

describe('where a formula reads what it is given', () => {
  it('is where a field is taken, under the name the language has for it', () => {
    expect(read('let a = given.rank\nlet b = it.match_ + given . rank')).toEqual({
      rank: ['1: given.rank', '2: given . rank'],
      match: ['2: it.match_'],
    })
  })

  it('is not in comments, in texts, or where a method is called by such a name', () => {
    expect(
      read('// given.rank\nlet a = "given.rank" + \'.\'\nday.year() + given.year\n#| given.level'),
    ).toEqual({ year: ['3: given.year'] })
  })

  it('is inside a text that something is put into', () => {
    expect(read('refuse("第 \\{given.rank} 名，\\{given.level} given.year")')).toEqual({
      rank: ['1: given.rank'],
      level: ['1: given.level'],
    })
  })

  it('is where it is picked out of the whole', () => {
    expect(read('let { rank, level: what, .. } = given\n{ rank, level }')).toEqual({
      rank: ['1: rank'],
      level: ['1: level'],
    })
  })

  it('counts lines and columns as the page does, whatever ends a line', () => {
    expect(
      usesIn({ source: '/// 各级别 🏅\r\nlet x = "🏅" + given.rank', parameters })['rank'],
    ).toEqual([{ line: 2, column: 16, endLine: 2, endColumn: 26 }])
  })
})

describe('what a formula calls all it is given', () => {
  it('is its author’s to choose', () => {
    expect(argumentOf('fn score(given : Input) -> Decimal { dec("1") }')).toBe('given')
    expect(argumentOf('// fn score(old : Input)\nfn score( award: Input ) -> Decimal {')).toBe(
      'award',
    )
    // until there is one it is what a formula is begun with
    expect(argumentOf('fn worth(level : Level) -> Decimal {')).toBe('given')
  })
})

describe('a parameter that is called otherwise', () => {
  const renamed = (source: string, was = 'rank', name = 'place') =>
    renamedIn({ source, parameters }, was, name)

  it('is followed wherever it is read, by whatever name the whole goes', () => {
    expect(renamed('award.rank + given . rank * it.rank_limit // given.rank')).toBe(
      'award.place + given . place * it.rank_limit // given.rank',
    )
    expect(renamed('refuse("第 \\{given.rank} 名")')).toBe('refuse("第 \\{given.place} 名")')
    expect(renamed('given.rank', 'rank', 'match')).toBe('given.match_')
    expect(renamed('given.match_', 'match', 'rank')).toBe('given.rank')
  })

  it('goes on being called what it was where it was picked out', () => {
    expect(renamed('let { rank, level, .. } = given\nrank + 1')).toBe(
      'let { place: rank, level, .. } = given\nrank + 1',
    )
    expect(renamed('let { rank: at, .. } = given')).toBe('let { place: at, .. } = given')
  })

  it('is left alone where the same name may be somebody else’s', () => {
    const own = 'struct Prize { rank : Int }\ngiven.rank'
    expect(renamed(own)).toBe(own)
    expect(renamed('@prizes.rank + given.rank')).toBe('@prizes.rank + given.place')
  })
})
