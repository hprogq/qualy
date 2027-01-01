import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { Plugin, type PluginDescriptor } from '@qualy/plugin-kit'
import { HelpDeclarations, readHelp } from '@qualy/plugin-ui-registry/help'
import { UiSurfaceDeclarations } from '@qualy/plugin-ui-registry/plugin'
import { PermissionDeclarations } from '@qualy/rbac-contract/plugin'
import { isText, render, type Text } from '@qualy/text'
import type { HelpText } from '@qualy/ui-contract'

// What the product says of its own use (docs/architecture/help.md).
//
// Nobody reads it while they work on a page, so nothing would show that it
// speaks of one that is gone. Its words are the messages of the screen, which
// the compiler holds to; what is left is held here: that the pages it is told
// on and leads to are there, that what it asks for can be granted, and that no
// page is left that nobody can ask about.

const root = path.resolve(import.meta.dirname, '../..')
const LOCALES = ['zh-CN', 'en-US'] as const

const plugins: PluginDescriptor[] = []
for (const group of ['base', 'infra', 'assessment']) {
  const within = path.join(root, 'packages/plugins', group)
  for (const name of fs.readdirSync(within)) {
    const entry = path.join(within, name, 'src/index.ts')
    if (!fs.existsSync(entry)) continue
    const { default: descriptor } = (await import(pathToFileURL(entry).href)) as {
      default?: PluginDescriptor
    }
    if (descriptor?._tag === 'Plugin') plugins.push(descriptor)
  }
}
const topics = plugins.flatMap((descriptor) => Plugin.contributionsOf(descriptor, HelpDeclarations))
const pages = plugins
  .flatMap((descriptor) => Plugin.contributionsOf(descriptor, UiSurfaceDeclarations))
  .flatMap(({ pages = [] }) => pages)
const ids = new Set<string>(pages.map(({ page }) => page.id))
const permissions = new Set(
  plugins
    .flatMap((descriptor) => Plugin.contributionsOf(descriptor, PermissionDeclarations))
    .flatMap((declared) => declared.permissions.map(({ code }) => code)),
)

const slots = plugins
  .flatMap((descriptor) => Plugin.contributionsOf(descriptor, UiSurfaceDeclarations))
  .flatMap(({ slots = [] }) => slots)
/** what somebody is told, by where it is told */
const texts = [
  ...topics.map(({ id, body }) => ({ id: id as string, body })),
  ...slots.flatMap(({ key, id, help }) => (help ? [{ id: `${key} ${id}`, body: help }] : [])),
]
/** a text with the parts that not everybody is told */
const whole = ({ parts, words }: HelpText): { parts: string[]; words: Text[]; takes: string[] } => {
  const all = { parts: [...parts], words: [] as Text[], takes: [] as string[] }
  for (const word of words) {
    if (typeof word === 'string') all.parts.push(word)
    else if (isText(word)) all.words.push(word)
    else {
      const part = whole(word.text)
      all.parts.push(...part.parts)
      all.words.push(...part.words)
      all.takes.push(...word.permissions, ...part.takes)
    }
  }
  return all
}

/** seen before anybody has signed in, or nothing but the way to another */
const UNTOLD = new Set([
  'auth/institutions',
  'auth/login',
  'auth/reset-password',
  'auth/email-confirmation',
  'agreements/ask',
])

describe('the help of the product', () => {
  it('is told on pages there are, and leads to pages there are', () => {
    expect(topics.length).toBeGreaterThan(30)
    for (const { id, pages, permissions: takes = [], askedBy = [] } of topics) {
      for (const page of pages) expect(ids, id).toContain(page)
      for (const code of [...takes, ...askedBy]) expect(permissions, id).toContain(code)
    }
    for (const { id, body } of texts) {
      const { parts, takes } = whole(body)
      for (const [, page] of parts.join(' ').matchAll(/page:([\w-]+\/[\w-]+)/gu))
        expect(ids, id).toContain(page)
      for (const code of takes) expect(permissions, id).toContain(code)
    }
  })

  it('can be read in every language, with the words of the screen in it', () => {
    for (const { id, body } of texts)
      for (const locale of LOCALES) {
        const said = readHelp(body, locale, permissions)
        expect(said, id).not.toMatch(/undefined|\$\{|\{\w+\}|\[object/u)
        const { parts, words } = whole(body)
        for (const word of words) expect(said).toContain(render(word, { locale }))
        // the text is written for who answers: what a person sees of it is the title
        expect(parts.join(''), id).not.toMatch(/\p{Script=Han}/u)
      }
  })

  it('says what a component is for that stands on the page of another plugin', () => {
    const rendered = new Set<string>(pages.flatMap(({ slots = [] }) => slots))
    const filled = new Set(slots.map(({ key }) => key))
    // a page names slots there are, and what is told of a component is told on some page
    for (const key of rendered) expect(filled, key).toContain(key)
    for (const { key, id, help } of slots) if (help) expect(rendered, id).toContain(key)
  })

  it('has something to say of every page', () => {
    const told = new Set<string>(topics.flatMap((topic) => topic.pages))
    expect([...ids].filter((id) => !told.has(id) && !UNTOLD.has(id))).toEqual([])
  })

  it('is asked about in few words, and says each thing once', () => {
    const titles = topics.map(({ title }) => render(title, { locale: 'zh-CN' }))
    expect(new Set(titles).size).toBe(titles.length)
    for (const { ask, id } of topics)
      if (ask) expect(render(ask, { locale: 'zh-CN' }).length, id).toBeLessThanOrEqual(24)
  })
})
