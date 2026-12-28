import * as mupdf from 'mupdf'
import type { Line, Opened, Page, Place, Wanted, Wordless } from '../document.ts'
import { decodedWebp } from './webp.ts'

// Files that have pages: PDFs, and pictures, which are one each.
//
// What is drawn here is what a person looks at and what a model is sent, so
// it is upright, no larger than asked for and never larger than the original.

/** a phone's largest is about fifty; one of this many takes 300 MB while it is open */
const MOST_MEGAPIXELS = 64
const JPEG_QUALITY = 80
/** a page is not blown up beyond what is still paper: a visiting card stays one */
const MOST_ENLARGED = 4

const thousandths = (from: number, of: number) =>
  Math.round(Math.max(-1000, Math.min(2000, (1000 * from) / of)))

const base64 = (jpeg: Uint8Array) => Buffer.from(jpeg).toString('base64')

/** what the library hands out is not collected with the rest: each is given back once it is used */
const using = <T extends { destroy: () => void }, A>(made: T, work: (made: T) => A): A => {
  try {
    return work(made)
  } finally {
    made.destroy()
  }
}

/** a part of something as wide and as high as this, in its own units; all of it where none is named */
const partOf = (width: number, height: number, within: Place | undefined) => {
  const [l, t, r, b] = (within ?? [0, 0, 1000, 1000]).map((edge) =>
    Math.max(0, Math.min(1000, edge)),
  ) as [number, number, number, number]
  return {
    left: (l / 1000) * width,
    top: (t / 1000) * height,
    // a part without any width is a slip, and still has to be a picture
    wide: Math.max(1, ((r - l) / 1000) * width),
    high: Math.max(1, ((b - t) / 1000) * height),
  }
}

/** as much of a page as is asked for, its longer side `side` pixels, blown up `most` times at most */
const drawn = (page: mupdf.Page, { side = 0, within }: Wanted, most: number): string | null => {
  if (side <= 0) return null
  const [x0, y0, x1, y1] = page.getBounds()
  const { left, top, wide, high } = partOf(x1 - x0, y1 - y0, within)
  const scale = Math.min(side / Math.max(wide, high), most)
  const [x, y] = [Math.round((x0 + left) * scale), Math.round((y0 + top) * scale)]
  const edges: [number, number, number, number] = [
    x,
    y,
    x + Math.max(1, Math.round(wide * scale)),
    y + Math.max(1, Math.round(high * scale)),
  ]
  return using(new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, edges, false), (pixmap) => {
    pixmap.clear(255)
    const device = new mupdf.DrawDevice(mupdf.Matrix.identity, pixmap)
    page.run(device, mupdf.Matrix.scale(scale, scale))
    device.close()
    device.destroy()
    return base64(pixmap.asJPEG(JPEG_QUALITY, false))
  })
}

// ---------------------------------------------------------------------------
// pictures
// ---------------------------------------------------------------------------

const onePicture = (width: number, height: number, picture: string | null): Opened => ({
  _tag: 'pages',
  total: 1,
  pages: [
    {
      number: 1,
      width,
      height,
      lines: [],
      wordless: 'none',
      figures: [[0, 0, 1000, 1000]],
      picture,
    },
  ],
})

export const openPicture = (file: Uint8Array, called: string, wanted: Wanted): Opened => {
  // its size stands at its beginning: nothing is unpacked to learn it
  const pixels = using(new mupdf.Image(file as never), (image) => [
    image.getWidth(),
    image.getHeight(),
  ]) as [number, number]
  if (pixels[0] * pixels[1] > MOST_MEGAPIXELS * 1_000_000) return { _tag: 'broken' }
  // as a document it stands the way the camera was held
  return using(mupdf.Document.openDocument(file as never, called), (document) =>
    using(document.loadPage(0), (page) => {
      const [x0, y0, x1, y1] = page.getBounds()
      const [width, height] = [x1 - x0, y1 - y0]
      // a page of it is measured in other units than its pixels
      const whole = Math.max(...pixels) / Math.max(width, height)
      const most = wanted.within ? whole * MOST_ENLARGED : whole
      return onePicture(width, height, drawn(page, wanted, most))
    }),
  )
}

/** the one kind of picture browsers save that the library does not know */
export const openWebp = async (file: Uint8Array, wanted: Wanted): Promise<Opened> => {
  const image = await decodedWebp(file, MOST_MEGAPIXELS * 1_000_000)
  if (image === null) return { _tag: 'broken' }
  const { width, height, data } = image
  if (!wanted.side) return onePicture(width, height, null)
  const { left, top, wide, high } = partOf(width, height, wanted.within)
  const scale = Math.min(wanted.within ? MOST_ENLARGED : 1, wanted.side / Math.max(wide, high))
  const [w, h] = [Math.max(1, Math.round(wide * scale)), Math.max(1, Math.round(high * scale))]
  return using(
    new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, width, height], false),
    (whole) => {
      const pixels = whole.getPixels()
      const stride = whole.getStride()
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const from = (y * width + x) * 4
          const to = y * stride + x * 3
          const over = data[from + 3]! / 255
          // what is see-through lies on paper
          for (let c = 0; c < 3; c++) pixels[to + c] = data[from + c]! * over + 255 * (1 - over)
        }
      }
      return using(new mupdf.Image(whole), (picture) =>
        using(new mupdf.Pixmap(mupdf.ColorSpace.DeviceRGB, [0, 0, w, h], false), (small) => {
          small.clear(255)
          const device = new mupdf.DrawDevice(mupdf.Matrix.identity, small)
          device.fillImage(
            picture,
            [width * scale, 0, 0, height * scale, -left * scale, -top * scale],
            1,
          )
          device.close()
          device.destroy()
          return onePicture(width, height, base64(small.asJPEG(JPEG_QUALITY, false)))
        }),
      )
    },
  )
}

// ---------------------------------------------------------------------------
// pdf
// ---------------------------------------------------------------------------

export const openPdf = (file: Uint8Array, wanted: Wanted): Opened =>
  using(mupdf.Document.openDocument(file as never, 'application/pdf'), (document) => {
    if (document.needsPassword() && !document.authenticatePassword(wanted.password ?? '')) {
      return { _tag: 'locked' }
    }
    const total = document.countPages()
    const from = wanted.from ?? 1
    const pages: Page[] = []
    for (let n = from; n < from + (wanted.count ?? total) && n <= total; n++) {
      pages.push(using(document.loadPage(n - 1), (page) => pdfPage(page, n, wanted)))
    }
    return { _tag: 'pages', total, pages }
  })

/** too few letters to call it a page of words: a number at its foot, a stamp's date */
const FEW_LETTERS = 20

const pdfPage = (page: mupdf.Page, number: number, wanted: Wanted): Page => {
  const [x0, y0, x1, y1] = page.getBounds()
  const [width, height] = [x1 - x0, y1 - y0]
  const place = (l: number, t: number, r: number, b: number): Place => [
    thousandths(l - x0, width),
    thousandths(t - y0, height),
    thousandths(r - x0, width),
    thousandths(b - y0, height),
  ]
  const seen = lookedAt(page, place)
  const lines = using(page.toStructuredText('preserve-whitespace'), (text) =>
    linesOf(JSON.parse(text.asJSON()) as Structured, place),
  )
  const letters = lines.map(({ text }) => text.replace(/\s/gu, '')).join('')
  const covered = seen.figures.some(([l, t, r, b]) => (r - l) * (b - t) > 700_000)
  const wordless: Wordless | null =
    letters.length < FEW_LETTERS
      ? // a page with next to nothing on it has said what it has to say
        covered || seen.shapes > 3 * Math.max(letters.length, 10) || letters.length === 0
        ? 'none'
        : null
      : isOdd(letters)
        ? 'odd'
        : seen.unseen > 0 && covered
          ? 'hidden'
          : null
  return {
    number,
    width,
    height,
    lines,
    wordless,
    // a rule or a dot is no picture
    figures: seen.figures.filter(([l, t, r, b]) => (r - l) * (b - t) > 3_000),
    picture: drawn(page, wanted, MOST_ENLARGED),
  }
}

/** what is on a page besides letters, found by going through how it is drawn */
const lookedAt = (
  page: mupdf.Page,
  place: (l: number, t: number, r: number, b: number) => Place,
) => {
  const figures: Place[] = []
  let shapes = 0
  let unseen = 0
  const figure = ([a, b, c, d, e, f]: mupdf.Matrix) => {
    const [xs, ys] = [
      [e, e + a, e + c, e + a + c],
      [f, f + b, f + d, f + b + d],
    ]
    figures.push(place(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)))
  }
  const device = new mupdf.Device({
    fillPath: () => (shapes += 1),
    strokePath: () => (shapes += 1),
    ignoreText: () => (unseen += 1),
    fillImage: (_image: mupdf.Image, matrix: mupdf.Matrix) => figure(matrix),
    fillImageMask: (_image: mupdf.Image, matrix: mupdf.Matrix) => figure(matrix),
  } as never)
  page.run(device, mupdf.Matrix.identity)
  device.close()
  device.destroy()
  return { figures, shapes, unseen }
}

/**
 * Whether what stands behind the letters is no language at all.
 *
 * A font without a table of its letters yields characters that are none, or
 * characters of scripts nobody mixes. Neither says which language it should
 * have been, and neither depends on knowing.
 */
export const isOdd = (letters: string): boolean => {
  const all = [...letters]
  const none = all.filter((letter) => /[\p{Co}\p{Cn}\p{Cc}\ufffd]/u.test(letter)).length
  if (none > all.length * 0.1) return true
  const scripts = new Map<string, number>()
  for (const letter of all) {
    const script = SCRIPTS.find(([, test]) => test.test(letter))?.[0]
    if (script) scripts.set(script, (scripts.get(script) ?? 0) + 1)
  }
  const counts = [...scripts.values()].toSorted((a, b) => b - a)
  const known = counts.reduce((sum, count) => sum + count, 0)
  // two languages on a page is common, and three families of letters is a lot
  return known > 0 && counts.slice(3).reduce((sum, count) => sum + count, 0) > known * 0.1
}

/** families of letters that go together in one language */
const SCRIPTS: readonly (readonly [string, RegExp])[] = [
  ['east-asian', /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Bopomofo}]/u],
  ['latin', /\p{sc=Latin}/u],
  ['hangul', /\p{sc=Hangul}/u],
  ['cyrillic', /\p{sc=Cyrillic}/u],
  ['greek', /\p{sc=Greek}/u],
  ['arabic', /\p{sc=Arabic}/u],
  ['hebrew', /\p{sc=Hebrew}/u],
  ['thai', /\p{sc=Thai}/u],
  ['devanagari', /\p{sc=Devanagari}/u],
  ['tibetan', /\p{sc=Tibetan}/u],
  ['mongolian', /\p{sc=Mongolian}/u],
  ['yi', /\p{sc=Yi}/u],
  ['other', /\p{L}/u],
]

interface Structured {
  readonly blocks: readonly {
    readonly type: string
    readonly lines?: readonly {
      readonly text: string
      readonly bbox: {
        readonly x: number
        readonly y: number
        readonly w: number
        readonly h: number
      }
    }[]
  }[]
}

interface Part {
  readonly text: string
  readonly place: Place
  readonly block: number
}

/** as far apart as two words of a sentence never are */
const CELL_GAP = 18
/** a cell holds a few words; two stretches longer than this side by side are columns */
const CELL_LETTERS = 24

/**
 * The lines of a page in the order in which they are read, with what stands
 * side by side in a table put together into one row.
 */
const linesOf = (
  { blocks }: Structured,
  place: (l: number, t: number, r: number, b: number) => Place,
): readonly Line[] => {
  const parts = blocks.flatMap(({ lines = [] }, block) =>
    lines.flatMap(({ text, bbox: { x, y, w, h } }): Part[] =>
      text.trim() === '' ? [] : [{ text: text.trim(), place: place(x, y, x + w, y + h), block }],
    ),
  )
  const rows: Part[][] = []
  const inColumns = columned(parts)
  for (const part of parts) {
    const middle = (part.place[1] + part.place[3]) / 2
    const row = inColumns
      ? undefined
      : rows.findLast((some) => {
          const [, top, , bottom] = some[0]!.place
          return Math.abs((top + bottom) / 2 - middle) < Math.max(3, (bottom - top) * 0.35)
        })
    if (row) row.push(part)
    else rows.push([part])
  }
  if (!inColumns) rows.sort((a, b) => a[0]!.place[1] - b[0]!.place[1])
  return rows.map((row) => {
    const across = row.toSorted((a, b) => a.place[0] - b.place[0])
    const edges = across.map((part) => part.place)
    const whole: Place = [
      Math.min(...edges.map(([l]) => l)),
      Math.min(...edges.map(([, t]) => t)),
      Math.max(...edges.map(([, , r]) => r)),
      Math.max(...edges.map(([, , , b]) => b)),
    ]
    const cells: string[] = []
    let last = -Infinity
    for (const { text, place: at } of across) {
      if (at[0] - last > CELL_GAP) cells.push(text)
      else cells[cells.length - 1] += text
      last = at[2]
    }
    return {
      text: cells.join(' '),
      place: whole,
      ...(cells.length > 1 ? { cells } : {}),
    }
  })
}

/** whether a page is set in columns: long stretches side by side, more often than not */
const columned = (parts: readonly Part[]): boolean => {
  let beside = 0
  let long = 0
  for (const [n, a] of parts.entries()) {
    for (const b of parts.slice(n + 1)) {
      const together = Math.min(a.place[3], b.place[3]) - Math.max(a.place[1], b.place[1])
      const apart = Math.max(a.place[0], b.place[0]) - Math.min(a.place[2], b.place[2])
      if (together <= 0 || apart < CELL_GAP) continue
      beside += 1
      if (a.text.length > CELL_LETTERS && b.text.length > CELL_LETTERS) long += 1
    }
  }
  return long > 4 && long > beside * 0.5
}
