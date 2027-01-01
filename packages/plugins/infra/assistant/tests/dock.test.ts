import { describe, expect, it } from 'vitest'
import { DEFAULT_DOCK, dockOf, dockValue } from '../src/client/dock.ts'

describe('where the reader left the panel', () => {
  it('reads the panel from its cookie among others', () => {
    expect(dockOf('a=1; qualy-assistant=open.480; b=2')).toEqual({ open: true, width: 480 })
    expect(dockOf('qualy-assistant=closed.400')).toEqual({ open: false, width: 400 })
  })

  it('carries the conversation left open in it', () => {
    const conversation = '0193a9e2-7c4b-7d10-8f3e-1a2b3c4d5e6f'
    const dock = { open: true, width: 420, conversation }
    expect(dockValue(dock)).toBe(`open.420.${conversation}`)
    expect(dockOf(`qualy-assistant=${dockValue(dock)}`)).toEqual(dock)
    const left = { ...dock, form: 'half', side: 'left' } as const
    expect(dockValue(left)).toBe(`open.420.half.left.${conversation}`)
    expect(dockOf(`qualy-assistant=${dockValue(left)}`)).toEqual(left)
    expect(dockOf('qualy-assistant=open.420.not-an-id')).toEqual(DEFAULT_DOCK)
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
