import { describe, expect, it } from 'vitest'
import { cellText, makeWorkbook, openWorkbook, readTable, sheetNameOf } from '../src/index.ts'

describe('writing a workbook', () => {
  it('keeps every cell what it was said to be', async () => {
    const book = makeWorkbook()
    const sheet = book.sheet('Claims', [
      { header: 'Number', kind: 'text', width: 14 },
      { header: 'Points', kind: 'amount', width: 10 },
      { header: 'Place', kind: 'number', width: 10 },
      { header: 'Held', kind: 'date', width: 12 },
      { header: 'Filed', kind: 'moment', width: 18 },
      { header: 'Passed', kind: 'share', width: 10 },
    ])
    sheet.row(['0012340', '2.50', 3, '2026-02-28', '2026-03-01 09:05', 0.954])
    sheet.row(['=1+1', null, null, 'soon', null, null])
    sheet.close()
    const read = await openWorkbook(await book.finish())
    const first = read.getWorksheet('Claims')!
    expect(first.getCell('A2').value).toBe('0012340')
    expect(first.getCell('B2').value).toBe(2.5)
    expect(first.getCell('B2').numFmt).toBe('0.00')
    expect(first.getCell('C2').value).toBe(3)
    expect(cellText(first.getCell('D2'), 2)).toBe('2026-02-28')
    expect((first.getCell('E2').value as Date).toISOString()).toBe('2026-03-01T09:05:00.000Z')
    // a part of one stays one to be reckoned with, and is read in per cent
    expect(first.getCell('F2').value).toBe(0.954)
    expect(first.getCell('F2').numFmt).toBe('0.0%')
    // words that look like a formula are words, and a day nobody can read is what was written
    expect(first.getCell('A3').value).toBe('=1+1')
    expect(first.getCell('D3').value).toBe('soon')
    expect(readTable(read, 'Claims', { headerRow: 1 }).rows).toHaveLength(2)
  })

  it('writes one sheet after another, thousands of rows long', async () => {
    const book = makeWorkbook()
    for (const name of ['One', 'Two']) {
      const sheet = book.sheet(name, [{ header: 'At', kind: 'number', width: 8 }])
      for (let at = 1; at <= 1500; at += 1) {
        sheet.row([at])
        if (at % 500 === 0) await book.pause()
      }
      sheet.close()
    }
    const read = await openWorkbook(await book.finish())
    expect(read.worksheets.map(({ name, rowCount }) => [name, rowCount])).toEqual([
      ['One', 1501],
      ['Two', 1501],
    ])
  })

  it('names a sheet as the format takes it, and none twice', () => {
    const taken = new Set<string>()
    const name = (said: string) => {
      const given = sheetNameOf(said, taken)
      taken.add(given.toLowerCase())
      return given
    }
    expect(name('Arts / sport [2026]')).toBe('Arts   sport  2026')
    expect(name('Class 1')).toBe('Class 1')
    expect(name('class 1')).toBe('class 1 (2)')
    expect(name('Class 1')).toBe('Class 1 (3)')
    expect(name('文'.repeat(40))).toBe('文'.repeat(31))
    expect(name('文'.repeat(40))).toBe(`${'文'.repeat(27)} (2)`)
    expect(name(' ')).toBe('Sheet')
  })
})
