// Rewrites tools/quality/test-weights.json from Vitest JSON reports.
//
//   node tools/quality/test-weights.ts <report.json>...
//
// The reports are the ones CI uploads from every test shard (the
// `test-timings-*` artifacts): `gh run download <run> -p 'test-timings-*'`
// puts them in one folder each. A file's weight is the time its report gives
// it, start to end, in seconds. Files no report names are dropped from the
// table, which is how a deleted test leaves it; a file new since the last
// refresh is estimated from its size until the next one (weighted-shards.ts).
import fs from 'node:fs'
import path from 'node:path'

const output = path.resolve(import.meta.dirname, 'test-weights.json')

interface Report {
  testResults: { name: string; startTime: number; endTime: number }[]
}

const reports = process.argv.slice(2)
if (reports.length === 0) {
  console.error('test-weights: name at least one Vitest JSON report')
  process.exit(2)
}

const seconds: Record<string, number> = {}
for (const report of reports) {
  const { testResults } = JSON.parse(fs.readFileSync(report, 'utf8')) as Report
  for (const file of testResults) {
    // a report names files under the checkout it ran in, a runner's path in
    // CI; every test file lives under one of these three
    const relative = /\/((?:apps|packages|tools)\/.+)$/.exec(
      file.name.split(path.sep).join('/'),
    )?.[1]
    if (relative === undefined) {
      console.error(`test-weights: ${file.name} is not under apps, packages or tools, skipped`)
      continue
    }
    seconds[relative] = Math.round((file.endTime - file.startTime) / 100) / 10
  }
}

const sorted = Object.fromEntries(Object.entries(seconds).sort(([a], [b]) => (a < b ? -1 : 1)))
fs.writeFileSync(output, `${JSON.stringify(sorted, null, 2)}\n`)
console.log(`test-weights: ${Object.keys(sorted).length} files from ${reports.length} report(s)`)
