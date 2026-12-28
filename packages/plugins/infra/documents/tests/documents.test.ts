import { Effect } from 'effect'
import * as mupdf from 'mupdf'
import { describe, expect, it } from 'vitest'
import { sandboxTestLayer } from '@qualy/plugin-sandbox/testkit'
import { Layer } from 'effect'
import { FILE_BYTES, type Opened, type Page, type Piece, type Wanted } from '../src/document.ts'
import { isOdd } from '../src/sandbox/pages.ts'
import { chinese } from '../src/sandbox/numbering.ts'
import { wordsOf } from '../src/sandbox/kind.ts'
import { Documents, documentsLayer, PLUGIN } from '../src/server/service.ts'
import { documentsInProcess } from '../src/testkit.ts'
import {
  box,
  docx,
  paragraph,
  pdf,
  png,
  pptx,
  run,
  said,
  turnedJpeg,
  withoutLetters,
  written,
  xlsx,
} from './make.ts'

// What a file comes to, whatever it is called and whatever is wrong with it.

const open = (file: Uint8Array, wanted?: Wanted): Promise<Opened> =>
  Effect.runPromise(
    Effect.flatMap(Documents, (documents) => documents.open(file, wanted)).pipe(
      Effect.provide(documentsInProcess),
    ),
  )

const pagesOf = async (file: Uint8Array, wanted?: Wanted): Promise<readonly Page[]> => {
  const opened = await open(file, wanted)
  if (opened._tag !== 'pages') throw new Error(`came to ${opened._tag}`)
  return opened.pages
}
const flowOf = async (file: Uint8Array) => {
  const opened = await open(file)
  if (opened._tag !== 'flow') throw new Error(`came to ${opened._tag}`)
  return opened
}

const sizeOf = (picture: string | null) => {
  const image = new mupdf.Image(Buffer.from(picture!, 'base64') as never)
  return [image.getWidth(), image.getHeight()]
}
/** how dark a picture is near one of its edges */
const shade = (picture: string | null, edge: 'top' | 'bottom' | 'right') => {
  const pixmap = new mupdf.Image(Buffer.from(picture!, 'base64') as never).toPixmap()
  const [w, h] = [pixmap.getWidth(), pixmap.getHeight()]
  const [x, y] =
    edge === 'top' ? [w >> 1, 3] : edge === 'bottom' ? [w >> 1, h - 4] : [w - 4, h >> 1]
  return pixmap.getPixels()[y * pixmap.getStride() + x * pixmap.getNumberOfComponents()]!
}

describe('a picture', () => {
  it('is one page to look at, no larger than asked for and never blown up', async () => {
    const [large] = await pagesOf(png(3000, 1500), { side: 1600 })
    expect(large).toMatchObject({ number: 1, lines: [], wordless: 'none' })
    expect(sizeOf(large!.picture)).toEqual([1600, 800])
    const [small] = await pagesOf(png(640, 480), { side: 1600 })
    expect(sizeOf(small!.picture)).toEqual([640, 480])
    expect((await pagesOf(png(640, 480)))[0]!.picture).toBeNull()
  })

  it('stands the way the camera was held', async () => {
    const [page] = await pagesOf(turnedJpeg(1200, 800), { side: 1200 })
    expect(sizeOf(page!.picture)).toEqual([800, 1200])
    // the band across the top of the pixels is at the right once it is turned
    expect(shade(page!.picture, 'right')).toBeLessThan(80)
    expect(shade(page!.picture, 'bottom')).toBeGreaterThan(200)
  })

  it('is opened by what it is, and said to be damaged where it is', async () => {
    const file = png(200, 100)
    expect(await open(file.subarray(0, 60))).toEqual({ _tag: 'broken' })
    // small on disk and larger than anybody's camera: not even begun
    expect(await open(png(9000, 9000), { side: 100 })).toEqual({ _tag: 'broken' })
  })

  it('may be of the kind browsers save', async () => {
    // four by two, red on the left: made once with another program
    const webp = Buffer.from(
      'UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoEAAIAAgA0JaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=',
      'base64',
    )
    const opened = await open(webp, { side: 1600 })
    expect(opened).toMatchObject({ _tag: 'pages', pages: [{ width: 4, height: 2 }] })
    // its left half alone, blown up as far as that is of any use
    const [half] = await pagesOf(webp, { side: 1600, within: [0, 0, 500, 1000] })
    expect(sizeOf(half!.picture)).toEqual([8, 8])
  })

  it('is cut where it is asked to be, from the original', async () => {
    const whole = turnedJpeg(1200, 800)
    // the band is at the right, and ends well before the middle
    const [band] = await pagesOf(whole, { side: 400, within: [950, 0, 1000, 500] })
    const [rest] = await pagesOf(whole, { side: 400, within: [300, 400, 700, 600] })
    expect(shade(band!.picture, 'bottom')).toBeLessThan(80)
    expect(shade(rest!.picture, 'bottom')).toBeGreaterThan(200)
    // 40 by 600 of its pixels, and 320 by 240
    expect(sizeOf(band!.picture)).toEqual([27, 400])
    expect(sizeOf(rest!.picture)).toEqual([400, 300])
    // an edge outside of it is the edge of it, and nothing at all is still a picture
    const [over] = await pagesOf(whole, { side: 400, within: [-50, 900, 1200, 1100] })
    expect(sizeOf(over!.picture)).toEqual([400, 60])
    const [nothing] = await pagesOf(whole, { side: 400, within: [500, 500, 500, 500] })
    expect(sizeOf(nothing!.picture)).toHaveLength(2)
  })
})

describe('a pdf', () => {
  it('brings its words with where they stand, and a row of a table in one', async () => {
    const [page] = await pagesOf(
      pdf([
        {
          draw: [
            written('Rules for the reading room', 60, 740),
            written('Seat', 60, 700),
            written('Hours', 300, 700),
            written('1', 60, 680),
            written('8 to 12', 300, 680),
          ].join('\n'),
        },
      ]),
    )
    expect(page).toMatchObject({
      width: 600,
      height: 800,
      wordless: null,
      figures: [],
      picture: null,
    })
    expect(page!.lines.map(({ text, cells }) => cells ?? text)).toEqual([
      'Rules for the reading room',
      ['Seat', 'Hours'],
      ['1', '8 to 12'],
    ])
    const [left, top, right, bottom] = page!.lines[0]!.place
    expect(left).toBe(100)
    expect(right).toBeGreaterThan(300)
    // 740 from the foot of 800 is near the top
    expect(top).toBeGreaterThan(50)
    expect(bottom).toBeLessThan(90)
  })

  it('reads a ruled table by its lines, however many lines the words of a cell take', async () => {
    const across = (x0: number, x1: number, y: number) => `${x0} ${y} m ${x1} ${y} l S`
    const down = (x: number, y0: number, y1: number) => `${x} ${y0} m ${x} ${y1} l S`
    const draw = [
      written('Points for the year', 60, 760),
      // a frame drawn as thin boxes, as text programs do, and its insides as lines
      '60 720 440 0.5 re f 60 600 440 0.5 re f 60 600 0.5 120 re f 500 600 0.5 120 re f',
      across(60, 500, 690),
      // the first cell goes on over two rows
      across(200, 500, 645),
      down(200, 600, 720),
      down(420, 600, 720),
      written('Level', 70, 700),
      written('What for', 210, 700),
      written('Points', 430, 700),
      written('National', 70, 640),
      written('A first place in a match held', 210, 672),
      written('by the whole society', 210, 656),
      written('10', 430, 664),
      written('Any other place', 210, 620),
      written('5', 430, 620),
      written('Nothing else counts.', 60, 570),
    ].join('\n')
    const [page] = await pagesOf(pdf([{ draw }]))
    expect(page!.lines.map(({ text, cells }) => cells ?? text)).toEqual([
      'Points for the year',
      ['Level', 'What for', 'Points'],
      ['National', 'A first place in a match held\nby the whole society', '10'],
      ['National', 'Any other place', '5'],
      'Nothing else counts.',
    ])
    // a frame around words is no table
    const framed = [
      '50 500 500 280 re S',
      written('Only words', 60, 740),
      written('in a frame', 60, 720),
    ]
    const [other] = await pagesOf(pdf([{ draw: framed.join('\n') }]))
    expect(other!.lines.map(({ text, cells }) => cells ?? text)).toEqual([
      'Only words',
      'in a frame',
    ])
  })

  it('says how its lines are set', async () => {
    const draw = [
      'BT /F 20 Tf 60 740 Td (Reading room) Tj ET',
      written('Everybody is quiet.', 60, 700),
    ].join('\n')
    const [page] = await pagesOf(pdf([{ draw }]))
    expect(page!.lines.map(({ look }) => look)).toEqual([
      { size: 20, face: 'Helvetica' },
      { size: 12, face: 'Helvetica' },
    ])
  })

  it('shows a part of a page as large as it is asked for', async () => {
    const file = pdf([{ draw: written('Lin Yi', 100, 700) }])
    const [page] = await pagesOf(file, { side: 1000 })
    const [l, t, r, b] = page!.lines[0]!.place
    const [part] = await pagesOf(file, { side: 1000, within: [l - 10, t - 10, r + 10, b + 10] })
    const [wide, high] = sizeOf(part!.picture) as [number, number]
    // letters on it, and much larger than on the page as a whole
    expect(wide).toBeGreaterThan(100)
    expect(wide / high).toBeGreaterThan(1)
    expect(part!.lines).toEqual(page!.lines)
  })

  it('reads columns one after the other, and not across', async () => {
    const line = (column: string, n: number) => `${column} column has a line that is number ${n}`
    const rows = Array.from({ length: 8 }, (_, n) => [
      written(line('left', n), 40, 700 - n * 20),
      written(line('right', n), 330, 700 - n * 20),
    ])
    const draw = [...rows.map(([l]) => l), ...rows.map(([, r]) => r)].join('\n')
    const [page] = await pagesOf(pdf([{ draw }]))
    expect(page!.lines.map(({ text }) => text)).toEqual([
      ...rows.map((_, n) => line('left', n)),
      ...rows.map((_, n) => line('right', n)),
    ])
  })

  it('reads the boxes of a slide one after the other, each under its own words', async () => {
    const box = (left: number, words: readonly string[]) =>
      words.map((text, n) => written(text, left, 600 - n * 20))
    const draw = [
      written('What changes this year for everybody', 40, 740),
      written('Hours', 40, 640),
      written('Meals', 330, 640),
      ...box(40, [
        'Hours are counted by the lead',
        'who was there on the day, and',
        'by nobody else',
      ]),
      ...box(330, ['Meals are paid for whoever is', 'away from home for more than', 'eight hours']),
    ].join('\n')
    const [page] = await pagesOf(pdf([{ draw }]))
    expect(page!.lines.map(({ text, column }) => [column, text.split(' ')[0]])).toEqual([
      [1, 'What'],
      [1, 'Hours'],
      [1, 'Hours'],
      [1, 'who'],
      [1, 'by'],
      [2, 'Meals'],
      [2, 'Meals'],
      [2, 'away'],
      [2, 'eight'],
    ])
    // cells of a table end where their words do, and are read across
    const table = [
      ['Level of the award', 'Points'],
      ['National, first place', '10'],
      ['Regional', '6'],
    ].flatMap(([one = '', other = ''], n) => [
      written(one, 40, 700 - n * 20),
      written(other, 330, 700 - n * 20),
    ])
    const [rows] = await pagesOf(pdf([{ draw: table.join('\n') }]))
    expect(rows!.lines.map(({ cells }) => cells?.length)).toEqual([2, 2, 2])
  })

  it('is told apart from what only looks like words', async () => {
    const words = written('These words can be read by anybody who opens the page', 60, 700)
    const across = 'q 600 0 0 800 0 0 cm /I Do Q'
    const outlined = Array.from({ length: 80 }, (_, n) => `${60 + n * 5} 700 3 9 re f`).join('\n')
    const pages = await pagesOf(
      pdf([
        { draw: words },
        { draw: across, image: png(60, 80) },
        { draw: outlined },
        {
          draw: `${across}\nBT 3 Tr /F 12 Tf 60 700 Td (words some reader laid under a scan) Tj ET`,
          image: png(60, 80),
        },
        { draw: `${words}\nq 200 0 0 200 60 300 cm /I Do Q`, image: png(60, 80) },
        { draw: '' },
      ]),
    )
    expect(pages.map(({ wordless }) => wordless)).toEqual([
      null,
      'none',
      'none',
      'hidden',
      null,
      'none',
    ])
    // the picture on a page of words is somewhere on it, and the rest of the page is not
    expect(pages[4]!.figures).toEqual([[100, 375, 433, 625]])
    expect(pages[0]!.figures).toEqual([])
  })

  it('is handed over a few pages at a time', async () => {
    const file = pdf(
      Array.from({ length: 14 }, (_, n) => ({ draw: written(`page ${n + 1}`, 60, 700) })),
    )
    const first = await open(file)
    expect(first).toMatchObject({ _tag: 'pages', total: 14 })
    expect(first._tag === 'pages' && first.pages.map(({ number }) => number)).toHaveLength(10)
    expect((await pagesOf(file, { from: 11, count: 10 })).map(({ number }) => number)).toEqual([
      11, 12, 13, 14,
    ])
    expect(await pagesOf(file, { from: 15 })).toEqual([])
  })

  it('asks for its password, and for none where only copying was forbidden', async () => {
    const page = [{ draw: written('behind a password', 60, 700) }]
    const locked = pdf(page, 'encrypt=aes-256,user-password=abc,owner-password=own')
    expect(await open(locked)).toEqual({ _tag: 'locked' })
    expect(await open(locked, { password: 'abd' })).toEqual({ _tag: 'locked' })
    expect((await pagesOf(locked, { password: 'abc' }))[0]!.lines[0]!.text).toBe(
      'behind a password',
    )
    const uncopied = pdf(page, 'encrypt=aes-256,owner-password=own,permissions=4')
    expect((await pagesOf(uncopied))[0]!.lines).toHaveLength(1)
  })

  it('knows letters that stand for nothing', () => {
    expect(isOdd('为引导读者有序入馆，规范借阅 (2025) Rules')).toBe(false)
    expect(isOdd('Правила читального зала, rules, 規則、ルール')).toBe(false)
    expect(isOdd('\ufffd\ufffd工大\ufffd生\ufffd\ufffd')).toBe(true)
    expect(isOdd('\ue001\ue002\ue003abc')).toBe(true)
    // letters of families nobody mixes
    expect(isOdd('ᎠᎡᏣꀀꁀกขคАБВабвابتαβγ가나다אבג')).toBe(true)
  })

  it('without the table of its letters is not taken at its word', async () => {
    // a font of this kind says its letters in no other way
    const document = new mupdf.PDFDocument()
    const font = document.addFont(new mupdf.Font('Times-Roman'))
    const glyphs = [...'nothing in here can be read by a program'].map((letter) =>
      new mupdf.Font('Times-Roman').encodeCharacter(letter).toString(16).padStart(4, '0'),
    )
    document.insertPage(
      -1,
      document.addPage(
        [0, 0, 600, 800],
        0,
        { Font: { F: font } } as never,
        `BT /F 12 Tf 60 700 Td <${glyphs.join('')}> Tj ET`,
      ),
    )
    const file = document.saveToBuffer('compress').asUint8Array().slice()
    expect((await pagesOf(file))[0]!.wordless).toBeNull()
    expect((await pagesOf(withoutLetters(file)))[0]!.wordless).toBe('odd')
  })
})

describe('a text document', () => {
  const words = (pieces: readonly Piece[]) => pieces.map(({ text, rows }) => rows ?? text)

  it('says the numbers its program only counts', async () => {
    const { pieces, remarks } = await flowOf(
      docx(
        [
          paragraph(run('General 1'), { style: 'Contents' }),
          paragraph(run('General'), { style: 'Head' }),
          paragraph(run('Everybody is quiet.'), { level: 1 }),
          paragraph(run('Nobody eats:'), { level: 1 }),
          paragraph(run('bread;'), { level: 2 }),
          paragraph(run('soup.'), { level: 2 }),
          paragraph(run('Fines'), { style: 'Under' }),
          paragraph(run('A fine is paid at once.'), { level: 1 }),
          paragraph(run('crumbs.'), { level: 2 }),
        ].join(''),
      ),
    )
    expect(words(pieces)).toEqual([
      'Part I General',
      '第一条 Everybody is quiet.',
      '第二条 Nobody eats:',
      '(a) bread;',
      '(b) soup.',
      'Part II Fines',
      '第三条 A fine is paid at once.',
      '(a) crumbs.',
    ])
    expect(pieces.map(({ level }) => level)).toEqual([
      1,
      ...Array(4).fill(undefined),
      1,
      undefined,
      undefined,
    ])
    expect(pieces.map(({ at }) => at)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    expect(remarks).toEqual([])
  })

  it('reads what a reader sees, and says what it left out', async () => {
    const box = (text: string) => `<w:txbxContent>${paragraph(run(text))}</w:txbxContent>`
    const { pieces, remarks } = await flowOf(
      docx(
        [
          paragraph(
            `${run('Members')}<w:ins>${run(' and guests')}</w:ins><w:del><w:r><w:delText> and dogs</w:delText></w:r></w:del>${run(' may enter')}<w:r><w:footnoteReference w:id="2"/></w:r>${run('.')}${run(' (to be decided)', '<w:vanish/>')}`,
          ),
          paragraph(
            `${run('See the note.')}<w:r><mc:AlternateContent><mc:Choice>${box('It counts once.')}</mc:Choice><mc:Fallback>${box('It counts once.')}</mc:Fallback></mc:AlternateContent></w:r>`,
          ),
          paragraph(`${run('A plan:')}<w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r>`),
          paragraph('<w:r><w:drawing><a:blip r:embed="rId6"/></w:drawing></w:r>'),
        ].join(''),
      ),
    )
    expect(words(pieces)).toEqual([
      'Members and guests may enter.',
      'See the note.',
      'It counts once.',
      'A plan:',
      '',
    ])
    expect(pieces[0]!.notes).toEqual(['decided by the office'])
    expect(sizeOf(pieces[4]!.picture!)).toEqual([40, 20])
    expect(remarks.toSorted()).toEqual(['changes-taken-as-accepted', 'hidden-words-left-out'])
  })

  it('fills in what cells share', async () => {
    const cell = (text: string, properties = '') =>
      `<w:tc><w:tcPr>${properties}</w:tcPr>${paragraph(run(text))}</w:tc>`
    const row = (...cells: string[]) => `<w:tr>${cells.join('')}</w:tr>`
    const { pieces } = await flowOf(
      docx(
        `<w:tbl>${row(cell('Room'), cell('Day'), cell('Hours'))}${row(
          cell('Hall', '<w:vMerge w:val="restart"/>'),
          cell('Monday'),
          cell('4'),
        )}${row(cell('', '<w:vMerge/>'), cell('Friday'), cell('2'))}${row(
          cell('Closed in August', '<w:gridSpan w:val="3"/>'),
        )}</w:tbl>`,
      ),
    )
    expect(words(pieces)).toEqual([
      [
        ['Room', 'Day', 'Hours'],
        ['Hall', 'Monday', '4'],
        ['Hall', 'Friday', '2'],
        ['Closed in August', 'Closed in August', 'Closed in August'],
      ],
    ])
  })

  it('says how its paragraphs are set, by their own words before their style', async () => {
    const set = (inner: string, side = 'left') =>
      `<w:p><w:pPr><w:jc w:val="${side}"/></w:pPr>${inner}</w:p>`
    const plain = '<w:sz w:val="24"/>'
    const { pieces } = await flowOf(
      docx(
        [
          set(run('Reading room', '<w:sz w:val="36"/><w:b/>'), 'center'),
          set(
            `${run('Everybody ', plain)}${run('must', `${plain}<w:b/>`)}${run(' be quiet.', plain)}`,
          ),
          paragraph(run('Nothing is said of this one.')),
        ].join(''),
      ),
    )
    expect(pieces.map(({ look }) => look)).toEqual([
      { size: 18, bold: true, centred: true },
      { size: 12 },
      undefined,
    ])
  })

  it('is not read when it is made to do more than be read', async () => {
    const bomb = `<!DOCTYPE w [<!ENTITY a "aaaa">]><w:document xmlns:w="w"><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>`
    expect(await open(docx('', { document: bomb }))).toEqual({ _tag: 'broken' })
    expect(await open(docx('', { document: '<w:other/>' }))).toEqual({ _tag: 'broken' })
  })

  it.each([
    [1, '一'],
    [10, '十'],
    [11, '十一'],
    [20, '二十'],
    [105, '一百零五'],
    [112, '一百一十二'],
    [340, '三百四十'],
  ])('writes %i as %s', (value, said) => expect(chinese(value)).toBe(said))
})

describe('slides', () => {
  it('are read from their titles down, with the numbers they only count', async () => {
    const count = (type: string, level = 0) =>
      `<a:pPr lvl="${level}"><a:buAutoNum type="${type}"/></a:pPr>`
    const { pieces, remarks } = await flowOf(
      pptx([
        {
          boxes: [
            box(
              [
                said('Sign in', { properties: count('ea1ChsPeriod') }),
                said('at the gate', { properties: count('arabicParenR', 1) }),
                said('with a card', { properties: count('arabicParenR', 1) }),
                said('Sit down', { properties: count('ea1ChsPeriod') }),
                said('anywhere', { properties: count('arabicParenR', 1) }),
              ].join(''),
              { top: 900 },
            ),
            // what stands higher is read first, whichever was drawn first
            box(said('Reading room', { run: 'sz="4000" b="1"' }), { top: 5000, role: 'title' }),
            box(said('For everybody'), { top: 300 }),
            box(said('17'), { top: 100, role: 'sldNum' }),
          ].join(''),
          notes: box(said('Say this slowly.'), {}),
        },
        { boxes: box(said('An older version'), {}), hidden: true },
        {
          boxes: [
            `<p:grpSp>${box(said('Inside a group'), { top: 10 })}</p:grpSp>`,
            '<p:pic><p:blipFill><a:blip r:embed="rId9"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="600"/></a:xfrm></p:spPr></p:pic>',
            `<p:graphicFrame><p:xfrm><a:off x="0" y="700"/></p:xfrm><a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody>${said('Day')}</a:txBody></a:tc><a:tc><a:txBody>${said('Hours')}</a:txBody></a:tc></a:tr><a:tr><a:tc gridSpan="2"><a:txBody>${said('Closed')}</a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:p/></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
          ].join(''),
        },
      ]),
    )
    expect(pieces.map(({ part, text, rows }) => [part, rows ?? text])).toEqual([
      [1, 'Reading room'],
      [1, 'For everybody'],
      [1, '一、 Sign in'],
      [1, '1) at the gate'],
      [1, '2) with a card'],
      [1, '二、 Sit down'],
      [1, '1) anywhere'],
      [3, 'Inside a group'],
      [3, ''],
      [
        3,
        [
          ['Day', 'Hours'],
          ['Closed', 'Closed'],
        ],
      ],
    ])
    expect(pieces[0]).toMatchObject({
      level: 1,
      look: { size: 40, bold: true },
      notes: ['Say this slowly.'],
    })
    expect(sizeOf(pieces[8]!.picture!)).toEqual([40, 20])
    expect(remarks).toEqual(['hidden-parts-left-out'])
  })
})

describe('a workbook', () => {
  it('is read as it shows, and not as it is kept', async () => {
    const { pieces, remarks } = await flowOf(
      xlsx(
        [
          {
            name: 'Matches',
            before: '<cols><col min="6" max="6" hidden="1"/></cols>',
            rows: [
              '<row r="1"><c r="A1" t="s"><v>0</v></c></row>',
              '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" t="s"><v>2</v></c><c r="C3" t="inlineStr"><is><t>Share</t></is></c><c r="D3" t="str"><v>Last held</v></c><c r="E3" t="str"><v>Held</v></c></row>',
              '<row r="4"><c r="A4" t="s"><v>3</v></c><c r="B4"><v>0.30000000000000004</v></c><c r="C4" s="2"><v>0.125</v></c><c r="D4" s="1"><v>45992</v></c><c r="E4" t="b"><v>1</v></c><c r="F4"><v>7</v></c></row>',
              '<row r="5" hidden="1"><c r="A5"><v>1</v></c></row>',
              '<row r="6"><c r="B6"><v>4</v></c><c r="D6" s="3"><v>45992.5</v></c></row>',
            ].join(''),
            after: '<mergeCells><mergeCell ref="A1:E1"/><mergeCell ref="A4:A6"/></mergeCells>',
          },
          { name: 'Old', state: 'hidden', rows: '<row r="1"><c r="A1"><v>1</v></c></row>' },
          {
            name: 'Names',
            rows: '<row><c t="s"><v>4</v></c></row><row><c t="str"><v>Lin</v></c></row>',
          },
        ],
        ['Matches of the year', 'Name', 'Points', 'Spring cup'],
      ),
    )
    expect(pieces.map(({ part, level, text, rows }) => [part, level ?? 0, rows ?? text])).toEqual([
      [1, 1, 'Matches'],
      [1, 0, 'Matches of the year'],
      [
        1,
        0,
        [
          ['Name', 'Points', 'Share', 'Last held', 'Held'],
          ['Spring cup', '0.3', '12.5%', '2025-12-01', 'TRUE'],
          ['Spring cup', '4', '', '2025-12-01 12:00', ''],
        ],
      ],
      [2, 1, 'Names'],
      [2, 0, 'half bold'],
      [2, 0, 'Lin'],
    ])
    expect(remarks).toEqual(['hidden-parts-left-out'])
  })
})

describe('plain words', () => {
  const read = async (words: string) =>
    (await flowOf(Buffer.from(words))).pieces.map(({ level, text, rows }) =>
      level === undefined ? (rows ?? text) : [level, text],
    )

  it('are their lines', async () => {
    expect(await read('一、时间\r\n\r\n  周一到周五\n二、地点')).toEqual([
      '一、时间',
      '周一到周五',
      '二、地点',
    ])
    const { pieces } = await flowOf(Buffer.from('a\n\nb'))
    expect(pieces.map(({ part, at }) => [part, at])).toEqual([
      [1, 1],
      [1, 3],
    ])
  })

  it('are read by the signs they have, where they have some', async () => {
    expect(
      await read(
        [
          '# Reading room',
          '',
          'Everybody is **quiet**, and',
          'nobody [eats](https://example.test).',
          '',
          'Hours',
          '-----',
          '| Day | Hours |',
          '|---|:--:|',
          '| Monday | 8 to 12 |',
          '| Friday |',
          '',
          '- helmets',
          '- gloves,',
          '  both of them',
          '```',
          '# not a heading',
          '```',
        ].join('\n'),
      ),
    ).toEqual([
      [1, 'Reading room'],
      'Everybody is quiet, and nobody eats.',
      [2, 'Hours'],
      [
        ['Day', 'Hours'],
        ['Monday', '8 to 12'],
        ['Friday', ''],
      ],
      '- helmets',
      '- gloves, both of them',
      '# not a heading',
    ])
  })

  it('are a table where every line has the same cells', async () => {
    const file = ['Name,Points', '"Cup, spring",3', '"The ""open""",4', ''].join('\n')
    expect(await read(file)).toEqual([
      [
        ['Name', 'Points'],
        ['Cup, spring', '3'],
        ['The "open"', '4'],
      ],
    ])
    // what stands in quotes may have lines of its own, whoever ends them how
    const long = 'Name;Note\r\nLin;"first\r\nsecond; third"\r\n\r\n"Mo";""\r\n'
    expect(await read(long)).toEqual([
      [
        ['Name', 'Note'],
        ['Lin', 'first\nsecond; third'],
        ['Mo', ''],
      ],
    ])
    // a quote nobody closes is one of the words
    expect(await read('a,"b\nc,d\ne,f')).toEqual(['a,"b', 'c,d', 'e,f'])
    // a comma in every sentence makes no table of two lines
    expect(await read('First, sit.\nThen, read.')).toEqual(['First, sit.', 'Then, read.'])
  })
})

describe('any other file', () => {
  it('is said to be what it is', async () => {
    const container = (stream: string) =>
      Buffer.concat([
        Buffer.from('d0cf11e0a1b11ae1', 'hex'),
        Buffer.alloc(504),
        Buffer.from(stream, 'utf16le'),
      ])
    expect(await open(container('EncryptedPackage'))).toEqual({ _tag: 'locked' })
    expect(await open(container('WordDocument'))).toEqual({ _tag: 'unopened', kind: 'doc' })
    expect(await open(Buffer.from('MZ\u0000\u0000program', 'latin1'))).toEqual({
      _tag: 'unopened',
      kind: 'unknown',
    })
    expect(await open(new Uint8Array(FILE_BYTES + 1))).toEqual({ _tag: 'tooLong' })
    // words only the program that shows them can read
    expect(await open(Buffer.from('<!DOCTYPE html><p>a</p>'))).toEqual({
      _tag: 'unopened',
      kind: 'html',
    })
    expect(await open(Buffer.from('{\\rtf1 a}'))).toEqual({ _tag: 'unopened', kind: 'rtf' })
  })

  it('is words in whichever of the usual encodings they are', () => {
    expect(wordsOf(Buffer.from('一、时间'))).toBe('一、时间')
    // the same in the older encoding
    expect(wordsOf(Buffer.from('d2bba1a2cab1bce4', 'hex'))).toBe('一、时间')
    expect(wordsOf(Buffer.from([0xff, 0xfe, 0x61, 0]))).toBe('a')
    expect(wordsOf(Buffer.from([0x61, 0, 0, 0x7f]))).toBeNull()
  })
})

describe('in the sandbox itself', () => {
  it('opens a file and goes on after one that breaks it', async () => {
    const modules = new Map([[PLUGIN, new URL('../src/sandbox/index.ts', import.meta.url).href]])
    const answers = await Effect.runPromise(
      Effect.gen(function* () {
        const documents = yield* Documents
        return yield* Effect.forEach(
          [
            png(2400, 1200),
            png(2400, 1200).subarray(0, 90),
            pdf([{ draw: written('a page of words that is long enough', 60, 700) }]),
          ],
          (file) => documents.open(file, { side: 1600 }),
          { concurrency: 3 },
        )
      }).pipe(Effect.provide(documentsLayer.pipe(Layer.provide(sandboxTestLayer(modules))))),
    )
    expect(answers.map(({ _tag }) => _tag)).toEqual(['pages', 'broken', 'pages'])
    expect(answers[0]!._tag === 'pages' && sizeOf(answers[0]!.pages[0]!.picture)).toEqual([
      1600, 800,
    ])
  })
})
