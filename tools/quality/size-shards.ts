import fs from 'node:fs'
import { BaseSequencer, type TestSpecification } from 'vitest/node'

/**
 * Splits a suite into shards of about equal weight, not equal file count.
 *
 * Vitest's own split orders files by a hash of their path and cuts the list
 * into equal counts. The files here are nothing like equal: one review suite
 * holds a hundred browser cases, another two. Measured on 2026-12-19, the
 * count split left one of three Node shards with 485s of the suite's 1083s,
 * and the shards run as parallel CI jobs, so the heaviest one is the run.
 *
 * Source size stands in for duration: every case is code, and the cases are
 * what costs. Largest first, each file goes to the lightest shard so far,
 * ties to the lowest index. That put the same Node suite at 329/410/345s
 * against an ideal 361s, and needs no timing table that someone has to keep
 * current. Every shard computes the same partition from the same file list,
 * so together they run each file exactly once.
 */
export class SizeShards extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!
    const weighed = files
      .map((spec) => ({ spec, size: fs.statSync(spec.moduleId).size }))
      .sort((a, b) =>
        b.size !== a.size
          ? b.size - a.size
          : a.spec.moduleId < b.spec.moduleId
            ? -1
            : a.spec.moduleId > b.spec.moduleId
              ? 1
              : 0,
      )
    const loads = Array.from({ length: count }, () => 0)
    const mine: TestSpecification[] = []
    for (const { spec, size } of weighed) {
      const lightest = loads.indexOf(Math.min(...loads))
      loads[lightest]! += size
      if (lightest === index - 1) mine.push(spec)
    }
    return mine
  }
}
