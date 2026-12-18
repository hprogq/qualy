import { spawnSync } from 'node:child_process'
import { EFFECT_TSGO, TSRS_VERSION } from './type-engine.ts'

// Type-aware lint: oxlint's type-aware rules, with the Effect ones, on the same
// tsrs build the typecheck uses (`tsrs --lint`, its port of tsgolint). Extra
// arguments pass through, so a path or `--fix` works as it would on oxlint.
const result = spawnSync(
  EFFECT_TSGO,
  [
    `--tsrs-lint=${TSRS_VERSION}`,
    'oxlint',
    '--type-aware',
    '--report-unused-disable-directives-severity=error',
    ...process.argv.slice(2),
  ],
  { stdio: 'inherit' },
)
if (result.error) throw result.error
process.exitCode = result.status ?? 1
