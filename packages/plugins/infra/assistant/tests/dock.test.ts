import { describe, expect, it } from 'vitest'
import { DEFAULT_DOCK, dockOf } from '../src/client/dock.ts'

describe('where the reader left the panel', () => {
  it('reads the panel from its cookie among others', () => {
    expect(dockOf('a=1; qualy-assistant=open.480; b=2')).toEqual({ open: true, width: 480 })
    expect(dockOf('qualy-assistant=closed.400')).toEqual({ open: false, width: 400 })
  })

  it('holds the width to the panel’s bounds', () => {
    expect(dockOf('qualy-assistant=open.999').width).toBe(640)
    expect(dockOf('qualy-assistant=open.100').width).toBe(360)
  })

  it('falls back to a closed panel for anything else', () => {
    for (const header of [undefined, '', 'qualy-assistant=open', 'qualy-assistant=wide.480'])
      expect(dockOf(header)).toEqual(DEFAULT_DOCK)
  })
})
