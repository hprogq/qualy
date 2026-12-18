import fs from 'node:fs'
import path from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

const repoRoot = path.resolve(import.meta.dirname, '../..')

/**
 * Splits a suite into shards of about equal time, not equal file count.
 *
 * Vitest's own split orders files by a hash of their path and cuts the list
 * into equal counts. The files here are nothing like equal: one review suite
 * holds a hundred browser cases, another two. Measured on 2026-12-19, the
 * count split left one of three Node shards with 485s of the suite's 1083s,
 * and the shards run as parallel CI jobs, so the heaviest one is the run.
 *
 * A file weighs what CI last measured it at, from test-weights.json (see
 * test-weights.ts for how that is refreshed). Source size alone was tried
 * first and was not enough: the files that start compilers, sandboxes or
 * whole servers spend their time in processes the source does not describe,
 * and four of them landed together in one shard at 282s against 175s. A file
 * the table does not know yet, a new one, is estimated from its size at the
 * suite's own seconds per byte, so a stale table degrades instead of failing.
 *
 * Heaviest first, each file goes to the lightest shard so far, ties to the
 * lowest index. Every shard computes the same partition from the same file
 * list and the same table, so together they run each file exactly once.
 */
export class WeightedShards extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const measured = readWeights()
    const sized = files.map((spec) => {
      const file = path.relative(repoRoot, spec.moduleId).split(path.sep).join('/')
      return { spec, file, size: fs.statSync(spec.moduleId).size, seconds: measured[file] }
    })
    // this suite's own rate, from the files of it the table knows
    const known = sized.filter((one) => one.seconds !== undefined && one.size > 0)
    const perByte =
      known.length === 0
        ? 1
        : known.reduce((sum, one) => sum + one.seconds!, 0) /
          known.reduce((sum, one) => sum + one.size, 0)
    const overhead = this.ctx.config.browser.enabled ? BROWSER_FILE_SECONDS : NODE_FILE_SECONDS
    const weighed = sized
      .map((one) => ({ ...one, weight: overhead + (one.seconds ?? one.size * perByte) }))
      .sort((a, b) =>
        b.weight !== a.weight
          ? b.weight - a.weight
          : a.file < b.file
            ? -1
            : a.file > b.file
              ? 1
              : 0,
      )
    const loads = Array.from({ length: count }, () => 0)
    const mine: TestSpecification[] = []
    for (const { spec, weight } of weighed) {
      const lightest = loads.indexOf(Math.min(...loads))
      loads[lightest]! += weight
      if (lightest === index - 1) mine.push(spec)
    }
    return mine
  }
}

/**
 * What a file costs before its first case, which the table does not hold: a
 * report times a file's cases, not the worker setting it up and importing it.
 * Without it a shard of many small files looked as light as one of a few
 * large ones and was not: on 2026-12-19 a split by case time alone gave one
 * Node shard 294 files and the other two 97 each. Derived from CI's own
 * summary line on the unsharded runs, where the cases were 71% of the Node
 * suite's 1342 worker-seconds over 486 files and 81% of the browser suite's
 * 1464 over 153: the rest, spread evenly, is about 0.8s and 1.8s a file.
 */
const NODE_FILE_SECONDS = 0.8
const BROWSER_FILE_SECONDS = 1.8

const readWeights = (): Record<string, number> => {
  const table = path.join(import.meta.dirname, 'test-weights.json')
  return fs.existsSync(table)
    ? (JSON.parse(fs.readFileSync(table, 'utf8')) as Record<string, number>)
    : {}
}
