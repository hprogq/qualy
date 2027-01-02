// Proof images for the demonstration. Those without a date are rendered once
// and committed; those with one are drawn again for every run.
//
//   node tools/demo/render-assets.ts            the committed ones
//   node tools/demo/render-assets.ts --dated    the others, into data/demo-pictures
//
// What each picture shows is in tools/demo/pictures.ts.

import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { writeAsset } from './asset-output.ts'
import { DATED, PICTURES } from './pictures.ts'
import { REGULATION_FILES, regulationPage } from './regulations.ts'

/** the same pages, opening for whoever has the password; written by what the product reads files with */
const locked = async (pages: Uint8Array, password: string) => {
  const from = createRequire(path.resolve('packages/plugins/infra/documents/package.json'))
  const mupdf = (await import(pathToFileURL(from.resolve('mupdf')).href)) as {
    readonly PDFDocument: new (bytes: Uint8Array) => {
      saveToBuffer: (options: string) => { asUint8Array: () => Uint8Array }
    }
  }
  return new mupdf.PDFDocument(pages)
    .saveToBuffer(`encrypt=aes-256,user-password=${password},owner-password=${password}-owner`)
    .asUint8Array()
    .slice()
}

const dated = process.argv.includes('--dated')
const OUT = dated ? (process.env.QUALY_DEMO_PICTURES ?? 'data/demo-pictures') : 'tools/demo/assets'

// `node tools/demo/render-assets.ts notice-1 signature-1` renders only those,
// leaving the committed bytes of every other picture as they are
const only = process.argv.slice(2).filter((argument) => argument !== '--dated')
const unknown = only.filter((name) => !(name in PICTURES))
if (unknown.length > 0) throw new Error(`no such picture: ${unknown.join(', ')}`)

fs.mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 960, height: 680 } })
const tab = await context.newPage()
let rendered = 0
for (const [name, html] of Object.entries(PICTURES)) {
  if (DATED.includes(name) !== dated || (only.length > 0 && !only.includes(name))) continue
  rendered += 1
  await tab.setContent(html, { waitUntil: 'load' })
  const bytes = await tab.screenshot({ type: 'jpeg', quality: 72 })
  writeAsset(path.join(OUT, `${name}.jpg`), bytes)
}
// the regulations are brought in as files of their own, and say when as well
if (dated && only.length === 0) {
  for (const [name, { text, scanned, password }] of Object.entries(REGULATION_FILES)) {
    await tab.setContent(regulationPage(text), { waitUntil: 'load' })
    if (scanned === true) {
      // as a phone or a copier makes one: a picture of the page, and no words
      await tab.setViewportSize({ width: 794, height: 1123 })
      await tab.addStyleTag({ content: 'body { padding: 26mm 24mm; background: #f7f5ef; }' })
      const picture = (await tab.screenshot({ type: 'jpeg', quality: 70 })).toString('base64')
      await tab.setContent(
        `<style>@page { size: A4; margin: 0 } body { margin: 0 } img { width: 210mm; display: block }</style><img src="data:image/jpeg;base64,${picture}">`,
        { waitUntil: 'load' },
      )
    }
    const printed = await tab.pdf({ preferCSSPageSize: true })
    writeAsset(
      path.join(OUT, name),
      password === undefined ? printed : await locked(printed, password),
    )
    rendered += 1
  }
}
await browser.close()
console.log(`rendered ${rendered} images into ${OUT}`)
