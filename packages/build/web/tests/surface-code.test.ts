import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { SURFACE_CODE } from '@qualy/release-contract/private'
import { qualySurfaceCode, surfaceCodeOf } from '../src/surface-code.ts'

// Which files the code of each surface comes in: its own first, all that one
// imports with it, and none that every page has already.

const chunk = (fileName: string, imports: string[], over: object = {}) => ({
  type: 'chunk' as const,
  fileName,
  imports,
  ...over,
})
const bundle = {
  'e.js': chunk('e.js', ['react.js'], { isEntry: true }),
  'react.js': chunk('react.js', []),
  'claims.js': chunk('claims.js', ['table.js', 'react.js'], {
    viteMetadata: { importedCss: new Set(['claims.css']) },
  }),
  'roster.js': chunk('roster.js', ['table.js']),
  'table.js': chunk('table.js', ['cells.js', 'react.js']),
  'cells.js': chunk('cells.js', []),
  // opened from a page and fetched then
  'window.js': chunk('window.js', ['cells.js']),
  '.qualy-browser-surfaces.json': {
    type: 'asset' as const,
    fileName: '.qualy-browser-surfaces.json',
    source: JSON.stringify({
      'page:rounds/claims': { chunk: 'claims.js' },
      'page:rounds/roster': { chunk: 'roster.js' },
      'slot:rounds/notice:rounds/none': {},
    }),
  },
}

describe('the code of a surface', () => {
  it('is its own file, what that one imports and the styles that come with it', () => {
    const { files, surfaces } = surfaceCodeOf(bundle)
    const of = (label: string) => surfaces[label]?.map((at) => files[at])
    expect(of('page:rounds/claims')).toEqual(['claims.js', 'table.js', 'cells.js', 'claims.css'])
    expect(of('page:rounds/roster')).toEqual(['roster.js', 'table.js', 'cells.js'])
    // one that is in no file of this build has none
    expect(of('slot:rounds/notice:rounds/none')).toBeUndefined()
    expect(new Set(files).size).toBe(files.length)
  })

  it('is written beside the half of the build that a server runs', () => {
    const into = fs.mkdtempSync(path.join(os.tmpdir(), 'qualy-surface-code-'))
    try {
      const { writeBundle } = qualySurfaceCode({ into })
      ;(writeBundle as (options: unknown, bundle: unknown) => void)({}, bundle)
      const written: unknown = JSON.parse(fs.readFileSync(path.join(into, SURFACE_CODE), 'utf8'))
      expect(written).toEqual(surfaceCodeOf(bundle))
    } finally {
      fs.rmSync(into, { recursive: true, force: true })
    }
  })

  it('cannot be told of a build that does not say which surfaces it has', () => {
    expect(() => surfaceCodeOf({ 'e.js': bundle['e.js'] })).toThrow(/surface map/)
  })
})
