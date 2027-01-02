import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { repoRoot } from '../lib/manifest.ts'

// A browser keeps one account of what the rules with `:has()` may change. One
// that changes whatever is under, or after, what it asks makes that account
// say "anything", for every element a rule with `:has()` was ever asked of -
// and the whole window has its styles computed again with each element that
// comes or goes. A box may ask about itself, and what stands in it reads the
// answer from a custom property (layout-default's shell-says.styles.ts).

const tracked = (...patterns: string[]) =>
  execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...patterns], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((file) => file !== '' && fs.existsSync(path.join(repoRoot, file)))

const read = (file: string) => fs.readFileSync(path.join(repoRoot, file), 'utf8')

it('asks nothing of an ancestor or a sibling with :has()', () => {
  const reaching = tracked('packages/**/*.ts', 'packages/**/*.tsx', 'apps/web/src/**/*.ts*')
    .filter((file) => /\bwhen\.\w+\(\s*(['"`])[^'"`]*:has\(/.test(read(file)))
    .toSorted()
  expect(reaching).toEqual([])
})

it('has no rule of its own that reaches from a :has() to another element', () => {
  const reaching = tracked('packages/**/*.css', 'apps/web/src/**/*.css').flatMap((file) =>
    [
      ...read(file)
        .replaceAll(/\/\*[\s\S]*?\*\//g, '')
        .matchAll(/([^{};]*:has\([^{};]*)\{/g),
    ]
      .flatMap(([, selectors = '']) => selectors.split(/,(?![^(]*\))/))
      .filter((selector) =>
        /:has\((?:[^()]|\([^()]*\))*\)+\s*[\s>+~]\s*[^\s,]/.test(selector.trim()),
      )
      .map((selector) => `${file}: ${selector.trim()}`),
  )
  expect(reaching).toEqual([])
})
