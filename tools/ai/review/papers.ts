import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { type Browser, chromium } from 'playwright'
import { pagePath, paperOf } from './set.ts'

// The files of the claims, drawn from their pages: as a screen shows them, as
// somebody photographed them, badly, or turned.

const PHOTO =
  'transform: perspective(2600px) rotateZ(-1.8deg) rotateY(3deg) scale(0.95); filter: brightness(0.94) contrast(0.96) blur(0.4px)'

interface Look {
  readonly css: string
  readonly ground: string
  /** clockwise, as it came out of the camera */
  readonly turned?: 90 | 180
}
const LOOKS: Readonly<Record<string, Look>> = {
  plain: { css: '', ground: '#fff' },
  photo: { css: PHOTO, ground: '#8f8674' },
  poor: {
    css: 'transform: perspective(2200px) rotateZ(4deg) rotateY(-7deg) scale(0.88); filter: blur(4.2px) brightness(0.55) contrast(0.7) sepia(0.3)',
    ground: '#2f2b26',
  },
  side: { css: PHOTO, ground: '#8f8674', turned: 90 },
  over: { css: PHOTO, ground: '#8f8674', turned: 180 },
}
export const isLook = (look: string): boolean => LOOKS[look] !== undefined

/** as sharp as the pictures people hand in */
const SCALE = 1.4
/** how large the page is before anything is done to its look; read in the browser */
const SIZE = `(({ offsetWidth, offsetHeight }) => ({ width: offsetWidth, height: offsetHeight }))(
  document.querySelector('.page'))`

const drawn = async (browser: Browser, html: string, { css, ground, turned }: Look) => {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 1000 },
    deviceScaleFactor: SCALE,
  })
  try {
    await page.setContent(
      `<body style="margin: 0; background: ${ground}"><div style="display: inline-block; ${css}">${html}</div></body>`,
    )
    const size = await page.evaluate<{ width: number; height: number }>(SIZE)
    await page.setViewportSize(size)
    const jpeg = await page.screenshot({ type: 'jpeg', quality: 86 })
    if (turned === undefined) return jpeg
    const lies = turned === 90
    const [width, height] = lies ? [size.height, size.width] : [size.width, size.height]
    await page.setViewportSize({ width, height })
    await page.setContent(
      `<body style="margin: 0; overflow: hidden"><img src="data:image/jpeg;base64,${jpeg.toString('base64')}" style="position: absolute; top: ${(height - size.height) / 2}px; left: ${(width - size.width) / 2}px; width: ${size.width}px; transform: rotate(${turned}deg)"></body>`,
    )
    return await page.screenshot({ type: 'jpeg', quality: 86 })
  } finally {
    await page.close()
  }
}

/** draws whichever of them are not there yet, and says where each is */
export const papersIn = async (
  folder: string,
  files: readonly string[],
): Promise<ReadonlyMap<string, string>> => {
  fs.mkdirSync(folder, { recursive: true })
  const jobs = files.map((file) => {
    const { page, look } = paperOf(file)
    const html = fs.readFileSync(pagePath(page), 'utf8')
    const how = LOOKS[look]!
    // another page or another look is another picture
    const key = createHash('sha256')
      .update(JSON.stringify([html, how, SCALE]))
      .digest('hex')
      .slice(0, 12)
    return { file, html, how, at: path.join(folder, `${file}-${key}.jpg`) }
  })
  const missing = jobs.filter(({ at }) => !fs.existsSync(at))
  if (missing.length > 0) {
    const browser = await chromium.launch()
    try {
      await Promise.all(
        missing.map(async ({ html, how, at }) =>
          fs.writeFileSync(at, await drawn(browser, html, how)),
        ),
      )
    } finally {
      await browser.close()
    }
  }
  return new Map(jobs.map(({ file, at }) => [file, at]))
}
