import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FEATURES } from '../features.ts'

describe('what there is an example of', () => {
  it('is told to whoever presents it, word for word', () => {
    const guide = fs.readFileSync('docs/qualy-demo-guide.md', 'utf8').replaceAll(/ +/g, ' ')
    for (const { what, where } of FEATURES) expect(guide).toContain(`| ${what} | ${where} |`)
  })

  it('is something for every account to show', () => {
    for (const who of ['student', 'class-lead', 'counsellor', 'lead', 'admin', 'retired'])
      expect(FEATURES.filter((one) => one.who === who).length, who).toBeGreaterThan(0)
  })
})
