import { describe, expect, it } from 'vitest'
import { readableDocumentZone } from '../src/document/document-zone.ts'

describe('the zone a document is drawn on', () => {
  it('takes a zone the host can read, under its canonical name', () => {
    expect(readableDocumentZone('Asia/Shanghai')).toBe('Asia/Shanghai')
    expect(readableDocumentZone('UTC')).toBe('UTC')
  })

  it('refuses anything else, so the server falls back to UTC', () => {
    for (const zone of [undefined, '', 'Mars/Olympus', 'Asia/Shanghai; x=1', 'a'.repeat(80)])
      expect(readableDocumentZone(zone)).toBeUndefined()
  })
})
