import fs from 'node:fs'
import path from 'node:path'
import { expect, it } from 'vitest'
import { repoRoot } from '../lib/manifest.ts'

// A workflow that names a test file runs that file and nothing else, and no
// suite here notices when the file is renamed: the step fails on the next push,
// long after the change that broke it.

const workflows = path.join(repoRoot, '.github/workflows')

it('runs only test files that are there', () => {
  const missing = fs
    .readdirSync(workflows)
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      [
        ...fs
          .readFileSync(path.join(workflows, file), 'utf8')
          .matchAll(/(?:apps|packages|tools)\/[\w./-]+\.test\.tsx?/g),
      ].map(([named]) => ({ file, named })),
    )
    .filter(({ named }) => !fs.existsSync(path.join(repoRoot, named)))
    .map(({ file, named }) => `${file} runs ${named}`)
  expect(missing).toEqual([])
})
